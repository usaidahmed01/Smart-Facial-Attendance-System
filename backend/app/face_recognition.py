"""Live face recognition API for SmartFace."""

from __future__ import annotations

import time

import cv2
import numpy as np
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.face_enrollment import get_face_analyzer, normalize_embedding
from app.models import (
    FaceProfile,
    Program,
    RecognitionSetting,
    Section,
    Semester,
    Student,
)


router = APIRouter(prefix="/api/face-recognition", tags=["Face Recognition"])

MAX_UPLOAD_BYTES = 6 * 1024 * 1024
MIN_DETECTION_SCORE = 0.65
MIN_FACE_SIZE = 120
DEFAULT_RECOGNITION_THRESHOLD = 0.50
DEFAULT_AMBIGUITY_MARGIN = 0.05

# Compatibility aliases for any older imports.
RECOGNITION_THRESHOLD = DEFAULT_RECOGNITION_THRESHOLD
AMBIGUITY_MARGIN = DEFAULT_AMBIGUITY_MARGIN
MAX_RETURNED_CANDIDATES = 3



def get_recognition_settings(
    database: Session,
    *,
    for_update: bool = False,
) -> RecognitionSetting:
    """Return the singleton live-recognition settings row.

    The row is created by the startup seed, so reads never need to commit.
    ``for_update`` locks the row so concurrent calibration changes are
    applied one after another instead of overwriting each other.
    """

    statement = select(RecognitionSetting).where(RecognitionSetting.id == 1)
    if for_update:
        statement = statement.with_for_update()

    settings = database.scalar(statement)

    if settings is None:
        settings = RecognitionSetting(
            id=1,
            recognition_threshold=DEFAULT_RECOGNITION_THRESHOLD,
            ambiguity_margin=DEFAULT_AMBIGUITY_MARGIN,
            is_calibrated=False,
        )
        if for_update:
            # Committed by the caller together with the rest of its changes.
            database.add(settings)

    return settings


def build_result(
    recognition_status: str,
    message: str,
    *,
    processing_ms: float,
    detection_score: float | None = None,
    face_width: int | None = None,
    face_height: int | None = None,
    bbox: list[int] | None = None,
    student: dict[str, object] | None = None,
    similarity: float | None = None,
    second_best_similarity: float | None = None,
    candidates: list[dict[str, object]] | None = None,
    recognition_threshold: float = DEFAULT_RECOGNITION_THRESHOLD,
    ambiguity_margin: float = DEFAULT_AMBIGUITY_MARGIN,
) -> dict[str, object]:
    return {
        "status": recognition_status,
        "message": message,
        "student": student,
        "similarity": round(similarity, 4) if similarity is not None else None,
        "second_best_similarity": (
            round(second_best_similarity, 4)
            if second_best_similarity is not None
            else None
        ),
        "recognition_threshold": round(recognition_threshold, 4),
        "ambiguity_margin": round(ambiguity_margin, 4),
        "processing_ms": round(processing_ms, 1),
        "face": {
            "detection_score": (
                round(detection_score, 4)
                if detection_score is not None
                else None
            ),
            "width": face_width,
            "height": face_height,
            "bbox": bbox,
        },
        "candidates": candidates or [],
    }


def load_registered_templates(database: Session) -> list[dict[str, object]]:
    rows = database.execute(
        select(
            FaceProfile,
            Student,
            Section.name,
            Program.code,
            Semester.number,
        )
        .join(Student, Student.id == FaceProfile.student_id)
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(
            FaceProfile.status == "registered",
            FaceProfile.centroid_embedding.is_not(None),
            Student.status == "active",
            Student.face_status == "registered",
        )
        .order_by(Student.id)
    ).all()

    templates = []
    for profile, student, section_name, program_code, semester_number in rows:
        stored_embedding = np.asarray(profile.centroid_embedding, dtype=np.float32)
        norm = float(np.linalg.norm(stored_embedding))
        if norm <= 0:
            continue
        templates.append(
            {
                "embedding": stored_embedding / norm,
                "student": {
                    "id": student.id,
                    "full_name": student.full_name,
                    "seat_number": student.seat_number,
                    "batch_year": student.batch_year,
                    "program_code": program_code,
                    "semester_number": semester_number,
                    "section_name": section_name,
                    "face_status": student.face_status,
                },
            }
        )
    return templates


def recognize_image(image: np.ndarray, database: Session) -> dict[str, object]:
    """Recognize one decoded OpenCV image and return an API-safe result."""

    settings = get_recognition_settings(database)
    recognition_threshold = float(settings.recognition_threshold)
    ambiguity_margin = float(settings.ambiguity_margin)

    started_at = time.perf_counter()
    analyzer = get_face_analyzer()
    detected_faces = analyzer.get(image)
    processing_ms = (time.perf_counter() - started_at) * 1000

    if len(detected_faces) == 0:
        return build_result(
            "no_face",
            "No face is visible. Look toward the camera and move into the frame.",
            processing_ms=processing_ms,
            recognition_threshold=recognition_threshold,
            ambiguity_margin=ambiguity_margin,
        )

    if len(detected_faces) > 1:
        return build_result(
            "multiple_faces",
            "Multiple faces are visible. Verification works one person at a time.",
            processing_ms=processing_ms,
            recognition_threshold=recognition_threshold,
            ambiguity_margin=ambiguity_margin,
        )

    face = detected_faces[0]
    detection_score = float(face.det_score)
    x1, y1, x2, y2 = np.asarray(face.bbox, dtype=np.float32)
    face_width = int(max(0, x2 - x1))
    face_height = int(max(0, y2 - y1))
    bbox = [int(x1), int(y1), int(x2), int(y2)]

    common = {
        "processing_ms": processing_ms,
        "recognition_threshold": recognition_threshold,
        "ambiguity_margin": ambiguity_margin,
        "detection_score": detection_score,
        "face_width": face_width,
        "face_height": face_height,
        "bbox": bbox,
    }

    if detection_score < MIN_DETECTION_SCORE:
        return build_result(
            "low_quality",
            "Face detection confidence is low. Improve lighting and face the camera directly.",
            **common,
        )

    if face_width < MIN_FACE_SIZE or face_height < MIN_FACE_SIZE:
        return build_result(
            "low_quality",
            "The face is too small for reliable recognition. Move closer to the camera.",
            **common,
        )

    raw_embedding = getattr(face, "embedding", None)
    if raw_embedding is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face could not be read clearly. Look straight at the camera and try again.",
        )

    live_embedding = normalize_embedding(raw_embedding)
    templates = load_registered_templates(database)
    if not templates:
        return build_result(
            "not_ready",
            "No registered face profiles are available. Complete face enrollment first.",
            **common,
        )

    ranked = []
    for template in templates:
        ranked.append(
            {
                "student": template["student"],
                "similarity": float(np.dot(live_embedding, template["embedding"])),
            }
        )
    ranked.sort(key=lambda candidate: candidate["similarity"], reverse=True)

    best = ranked[0]
    second = ranked[1] if len(ranked) > 1 else None
    best_similarity = float(best["similarity"])
    second_similarity = float(second["similarity"]) if second else None
    public_candidates = [
        {
            "student_id": candidate["student"]["id"],
            "full_name": candidate["student"]["full_name"],
            "seat_number": candidate["student"]["seat_number"],
            "similarity": round(float(candidate["similarity"]), 4),
        }
        for candidate in ranked[:MAX_RETURNED_CANDIDATES]
    ]

    common.update(
        similarity=best_similarity,
        second_best_similarity=second_similarity,
        candidates=public_candidates,
    )

    if best_similarity < recognition_threshold:
        return build_result(
            "unknown",
            "The face does not match any registered student strongly enough.",
            **common,
        )

    if (
        second_similarity is not None
        and best_similarity - second_similarity < ambiguity_margin
    ):
        return build_result(
            "ambiguous",
            "The result is too close between multiple students. Identity was not accepted.",
            **common,
        )

    return build_result(
        "recognized",
        "A registered student was matched.",
        student=best["student"],
        **common,
    )


def decode_upload(file_bytes: bytes) -> np.ndarray:
    image_array = np.frombuffer(file_bytes, dtype=np.uint8)
    image = cv2.imdecode(image_array, cv2.IMREAD_COLOR)
    if image is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The camera image could not be decoded.",
        )
    return image


@router.get("/status")
def recognition_status(database: Session = Depends(get_db)):
    settings = get_recognition_settings(database)

    registered_profiles = database.scalar(
        select(func.count(FaceProfile.id))
        .join(Student, Student.id == FaceProfile.student_id)
        .where(
            FaceProfile.status == "registered",
            FaceProfile.centroid_embedding.is_not(None),
            Student.status == "active",
            Student.face_status == "registered",
        )
    ) or 0

    return {
        "ready": registered_profiles > 0,
        "registered_profiles": registered_profiles,
        "recognition_threshold": round(float(settings.recognition_threshold), 4),
        "ambiguity_margin": round(float(settings.ambiguity_margin), 4),
        "is_calibrated": settings.is_calibrated,
        "confirmation_frames": 3,
        "mode": "single_person",
    }


@router.post("/identify")
async def identify_face(
    file: UploadFile = File(...),
    database: Session = Depends(get_db),
):
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG or WebP camera image.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The camera image is empty.",
        )
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The camera image is larger than 6 MB.",
        )

    return recognize_image(decode_upload(file_bytes), database)
