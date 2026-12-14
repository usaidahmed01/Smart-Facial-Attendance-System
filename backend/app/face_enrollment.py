from __future__ import annotations

import os
import shutil
import threading
from pathlib import Path

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from insightface.app import FaceAnalysis
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.model_paths import INSIGHTFACE_ROOT, MODEL_DIRECTORY
from app.models import FaceProfile, FaceSample, Program, Section, Semester, Student


router = APIRouter(prefix="/api/face-enrollment", tags=["Face Enrollment"])

BACKEND_ROOT = Path(__file__).resolve().parents[1]
FACE_STORAGE_ROOT = BACKEND_ROOT / "storage" / "faces"

REQUIRED_SAMPLES = 8
MAX_SAMPLES = 12
MAX_UPLOAD_BYTES = 6 * 1024 * 1024

MIN_DETECTION_SCORE = 0.65
MIN_FACE_SIZE = 150
MIN_BLUR_SCORE = 75.0
MIN_BRIGHTNESS = 45.0
MAX_BRIGHTNESS = 220.0
DUPLICATE_WARNING_THRESHOLD = 0.68

_face_analyzer: FaceAnalysis | None = None
_face_analyzer_lock = threading.Lock()


def get_face_analyzer() -> FaceAnalysis:
    """Load the SCRFD + ArcFace model pack once for CPU inference."""

    global _face_analyzer

    if _face_analyzer is not None:
        return _face_analyzer

    with _face_analyzer_lock:
        if _face_analyzer is not None:
            return _face_analyzer

        if not MODEL_DIRECTORY.exists():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Face recognition is not installed on this computer yet. "
                    "Ask your administrator to run the AI model setup and restart SmartFace."
                ),
            )

        try:
            analyzer = FaceAnalysis(
                name="buffalo_m",
                root=str(INSIGHTFACE_ROOT),
                allowed_modules=[
                    "detection",
                    "recognition",
                ],
                providers=["CPUExecutionProvider"],
            )
            analyzer.prepare(ctx_id=-1, det_size=(640, 640))
        except Exception as exc:  # pragma: no cover - hardware/runtime-specific
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Face recognition could not start. Restart SmartFace and "
                    "try again; if it continues, open System Health."
                ),
            ) from exc

        _face_analyzer = analyzer
        return _face_analyzer


def get_student_context(
    database: Session,
    student_id: int,
    *,
    lock: bool = False,
):
    """Return a student together with their academic context.

    With ``lock=True`` the student row is locked (``FOR UPDATE``) until the
    transaction ends, so face captures and resets for the same student are
    applied strictly one after another.
    """

    statement = (
        select(Student, Section, Program, Semester)
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(Student.id == student_id)
    )

    if lock:
        statement = statement.with_for_update(of=Student).execution_options(
            populate_existing=True
        )

    result = database.execute(statement).one_or_none()

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Student was not found.",
        )

    return result


def get_or_create_profile(database: Session, student_id: int) -> FaceProfile:
    """Return the student's face profile, creating it when necessary."""

    profile = database.scalar(
        select(FaceProfile).where(FaceProfile.student_id == student_id)
    )

    if profile is None:
        profile = FaceProfile(
            student_id=student_id,
            status="pending",
            required_samples=REQUIRED_SAMPLES,
            sample_count=0,
        )
        database.add(profile)
        database.flush()

    return profile


def write_image_durably(path: Path, image: np.ndarray) -> None:
    """Encode and write a JPEG, flushing it to disk before returning."""

    encoded_ok, encoded = cv2.imencode(
        ".jpg",
        image,
        [cv2.IMWRITE_JPEG_QUALITY, 95],
    )

    if not encoded_ok:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="The accepted face sample could not be saved.",
        )

    temporary_path = path.with_suffix(".part")
    with open(temporary_path, "wb") as output:
        output.write(encoded.tobytes())
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary_path, path)


def normalize_embedding(raw_embedding: np.ndarray) -> np.ndarray:
    """L2-normalize a face embedding."""

    embedding = np.asarray(raw_embedding, dtype=np.float32)
    magnitude = float(np.linalg.norm(embedding))

    if magnitude <= 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face could not be read clearly. Look straight at the camera and try again.",
        )

    return embedding / magnitude


def crop_face(image: np.ndarray, bbox: np.ndarray) -> np.ndarray:
    """Create a padded square crop containing only the detected face."""

    image_height, image_width = image.shape[:2]
    x1, y1, x2, y2 = [int(value) for value in bbox]

    face_width = max(1, x2 - x1)
    face_height = max(1, y2 - y1)
    padding = int(max(face_width, face_height) * 0.20)

    x1 = max(0, x1 - padding)
    y1 = max(0, y1 - padding)
    x2 = min(image_width, x2 + padding)
    y2 = min(image_height, y2 + padding)

    crop = image[y1:y2, x1:x2]

    if crop.size == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The detected face crop is invalid.",
        )

    return cv2.resize(crop, (320, 320), interpolation=cv2.INTER_AREA)


def calculate_quality(face_crop: np.ndarray) -> tuple[float, float]:
    """Calculate blur and brightness values for a face crop."""

    gray = cv2.cvtColor(face_crop, cv2.COLOR_BGR2GRAY)
    blur_score = float(cv2.Laplacian(gray, cv2.CV_64F).var())
    brightness = float(gray.mean())
    return blur_score, brightness


def find_duplicate_warning(
    database: Session,
    student_id: int,
    embedding: np.ndarray,
) -> dict[str, object] | None:
    """Warn when a sample strongly resembles another registered student."""

    rows = database.execute(
        select(FaceProfile, Student)
        .join(Student, Student.id == FaceProfile.student_id)
        .where(
            FaceProfile.student_id != student_id,
            FaceProfile.centroid_embedding.is_not(None),
        )
    ).all()

    best_student: Student | None = None
    best_similarity = -1.0

    for profile, student in rows:
        stored = np.asarray(profile.centroid_embedding, dtype=np.float32)
        stored_norm = float(np.linalg.norm(stored))

        if stored_norm <= 0:
            continue

        similarity = float(np.dot(embedding, stored / stored_norm))

        if similarity > best_similarity:
            best_similarity = similarity
            best_student = student

    if (
        best_student is not None
        and best_similarity >= DUPLICATE_WARNING_THRESHOLD
    ):
        return {
            "message": (
                "This face is unusually similar to another registered student. "
                "Please verify the identity before continuing."
            ),
            "matched_student": {
                "id": best_student.id,
                "full_name": best_student.full_name,
                "seat_number": best_student.seat_number,
            },
            "similarity": round(best_similarity, 4),
        }

    return None


def serialize_sample(sample: FaceSample) -> dict[str, object]:
    """Convert a face sample to API data."""

    return {
        "id": sample.id,
        "sample_number": sample.sample_number,
        "detection_score": round(sample.detection_score, 4),
        "blur_score": round(sample.blur_score, 2),
        "brightness": round(sample.brightness, 2),
        "face_width": sample.face_width,
        "face_height": sample.face_height,
        "image_url": f"/api/face-enrollment/samples/{sample.id}/image",
        "created_at": sample.created_at.isoformat(),
    }


def build_enrollment_response(database: Session, student_id: int):
    """Build the complete face-enrollment response."""

    student, section, program, semester = get_student_context(
        database,
        student_id,
    )

    profile = database.scalar(
        select(FaceProfile).where(FaceProfile.student_id == student.id)
    )

    samples: list[FaceSample] = []

    if profile is not None:
        samples = list(
            database.scalars(
                select(FaceSample)
                .where(FaceSample.profile_id == profile.id)
                .order_by(FaceSample.sample_number)
            ).all()
        )

    sample_count = len(samples)

    return {
        "student": {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "program_code": program.code,
            "semester_number": semester.number,
            "section_name": section.name,
            "face_status": student.face_status,
        },
        "profile": {
            "status": profile.status if profile else "pending",
            "sample_count": sample_count,
            "required_samples": REQUIRED_SAMPLES,
            "maximum_samples": MAX_SAMPLES,
            "is_ready": sample_count >= REQUIRED_SAMPLES,
            "can_capture_more": sample_count < MAX_SAMPLES,
        },
        "samples": [serialize_sample(sample) for sample in samples],
        "engine": {
            "model_pack": "buffalo_m",
            "provider": "CPUExecutionProvider",
            "model_available": MODEL_DIRECTORY.exists(),
        },
    }


@router.get("/{student_id}")
def get_face_enrollment(
    student_id: int,
    database: Session = Depends(get_db),
):
    """Return face-enrollment progress for one student."""

    return build_enrollment_response(database, student_id)


@router.post(
    "/{student_id}/samples",
    status_code=status.HTTP_201_CREATED,
)
async def capture_face_sample(
    student_id: int,
    file: UploadFile = File(...),
    database: Session = Depends(get_db),
):
    """Validate and save one webcam face sample."""

    student, _section, _program, _semester = get_student_context(
        database,
        student_id,
    )

    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG or WebP camera image.",
        )

    file_bytes = await file.read()

    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The captured camera image is empty.",
        )

    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The captured image is larger than 6 MB.",
        )

    image_array = np.frombuffer(file_bytes, dtype=np.uint8)
    image = cv2.imdecode(image_array, cv2.IMREAD_COLOR)

    if image is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The captured image could not be decoded.",
        )

    analyzer = get_face_analyzer()
    detected_faces = analyzer.get(image)

    if len(detected_faces) == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No face was detected. Look directly at the camera and try again.",
        )

    if len(detected_faces) > 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Multiple faces were detected. Only one student should be visible.",
        )

    face = detected_faces[0]
    detection_score = float(face.det_score)
    bbox = np.asarray(face.bbox, dtype=np.float32)
    x1, y1, x2, y2 = bbox
    face_width = int(max(0, x2 - x1))
    face_height = int(max(0, y2 - y1))

    if detection_score < MIN_DETECTION_SCORE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Face detection confidence is too low. Improve lighting and try again.",
        )

    if face_width < MIN_FACE_SIZE or face_height < MIN_FACE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Move closer to the camera so the face is larger and clearer.",
        )

    image_height, image_width = image.shape[:2]
    edge_margin = 8

    if (
        x1 <= edge_margin
        or y1 <= edge_margin
        or x2 >= image_width - edge_margin
        or y2 >= image_height - edge_margin
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Keep the complete face inside the camera frame.",
        )

    face_crop = crop_face(image, bbox)
    blur_score, brightness = calculate_quality(face_crop)

    if blur_score < MIN_BLUR_SCORE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face image is blurred. Keep still and capture again.",
        )

    if brightness < MIN_BRIGHTNESS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face is too dark. Improve the lighting and capture again.",
        )

    if brightness > MAX_BRIGHTNESS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face is overexposed. Reduce the light and capture again.",
        )

    embedding = normalize_embedding(face.embedding)
    duplicate_warning = find_duplicate_warning(
        database,
        student.id,
        embedding,
    )

    # Lock the student before reading the sample count: two captures sent at
    # the same moment are applied one after another, so sample numbers and
    # the centroid always stay consistent.
    student, _section, _program, _semester = get_student_context(
        database,
        student.id,
        lock=True,
    )

    profile = get_or_create_profile(database, student.id)
    current_samples = list(
        database.scalars(
            select(FaceSample)
            .where(FaceSample.profile_id == profile.id)
            .order_by(FaceSample.sample_number)
        ).all()
    )

    if len(current_samples) >= MAX_SAMPLES:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"The maximum of {MAX_SAMPLES} face samples has already been captured.",
        )

    next_sample_number = (
        database.scalar(
            select(func.max(FaceSample.sample_number)).where(
                FaceSample.profile_id == profile.id
            )
        )
        or 0
    ) + 1

    student_directory = FACE_STORAGE_ROOT / student.seat_number
    student_directory.mkdir(parents=True, exist_ok=True)
    relative_path = Path("storage") / "faces" / student.seat_number / (
        f"sample_{next_sample_number:02d}.jpg"
    )
    absolute_path = BACKEND_ROOT / relative_path

    write_image_durably(absolute_path, face_crop)

    sample = FaceSample(
        profile_id=profile.id,
        sample_number=next_sample_number,
        image_path=str(relative_path).replace("\\", "/"),
        embedding=embedding.tolist(),
        detection_score=detection_score,
        blur_score=blur_score,
        brightness=brightness,
        face_width=face_width,
        face_height=face_height,
    )
    database.add(sample)
    database.flush()

    all_embeddings = [
        np.asarray(existing.embedding, dtype=np.float32)
        for existing in current_samples
    ]
    all_embeddings.append(embedding)

    centroid = np.mean(np.vstack(all_embeddings), axis=0)
    centroid = normalize_embedding(centroid)

    profile.sample_count = len(all_embeddings)
    profile.centroid_embedding = centroid.tolist()

    if profile.sample_count >= REQUIRED_SAMPLES:
        profile.status = "registered"
        student.face_status = "registered"
    else:
        profile.status = "pending"
        student.face_status = "pending"

    try:
        database.commit()
    except BaseException:
        # Atomicity across database + disk: if the database rejects the
        # sample, the image file written above is removed as well.
        database.rollback()
        absolute_path.unlink(missing_ok=True)
        raise

    database.refresh(sample)

    return {
        "message": (
            "Face sample accepted. Enrollment is complete."
            if profile.sample_count >= REQUIRED_SAMPLES
            else "Face sample accepted."
        ),
        "duplicate_warning": duplicate_warning,
        "sample": serialize_sample(sample),
        "enrollment": build_enrollment_response(database, student.id),
    }


@router.get("/samples/{sample_id}/image")
def get_face_sample_image(
    sample_id: int,
    database: Session = Depends(get_db),
):
    """Return one stored face sample image for local admin review."""

    sample = database.get(FaceSample, sample_id)

    if sample is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Face sample was not found.",
        )

    absolute_path = BACKEND_ROOT / sample.image_path

    if not absolute_path.exists():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="The stored face sample file is missing.",
        )

    return FileResponse(
        absolute_path,
        media_type="image/jpeg",
        filename=absolute_path.name,
    )


@router.delete("/{student_id}")
def reset_face_enrollment(
    student_id: int,
    database: Session = Depends(get_db),
):
    """Delete all samples and return the student to pending status."""

    student, _section, _program, _semester = get_student_context(
        database,
        student_id,
        lock=True,
    )

    profile = database.scalar(
        select(FaceProfile).where(FaceProfile.student_id == student.id)
    )

    image_paths: list[Path] = []

    if profile is not None:
        samples = list(
            database.scalars(
                select(FaceSample).where(FaceSample.profile_id == profile.id)
            ).all()
        )

        for sample in samples:
            image_paths.append(BACKEND_ROOT / sample.image_path)
            database.delete(sample)

        database.delete(profile)

    student.face_status = "pending"

    # Commit FIRST, delete files SECOND. If the commit fails, the samples
    # and their images are both still intact. Deleting files before the
    # commit (the previous behaviour) could leave database rows pointing to
    # images that no longer exist.
    database.commit()

    for image_path in image_paths:
        image_path.unlink(missing_ok=True)

    student_directory = FACE_STORAGE_ROOT / student.seat_number

    if student_directory.exists():
        shutil.rmtree(student_directory, ignore_errors=True)

    return {
        "message": "Face enrollment was reset successfully.",
        "enrollment": build_enrollment_response(database, student.id),
    }
