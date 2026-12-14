"""Recognition calibration and controlled accuracy-testing APIs.

Calibration samples are independent webcam probes. Only ArcFace embeddings and
quality metadata are stored; extra calibration photographs are not retained.
"""

from __future__ import annotations

import csv
import io
import math
import time
from statistics import mean
from typing import Literal

import cv2
import numpy as np
from fastapi import (
    APIRouter,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Response,
    UploadFile,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import delete, func, select
from sqlalchemy.orm import Session

from app.auth_security import require_teacher
from app.database import get_db
from app.face_enrollment import (
    MAX_BRIGHTNESS,
    MAX_UPLOAD_BYTES,
    MIN_BLUR_SCORE,
    MIN_BRIGHTNESS,
    calculate_quality,
    crop_face,
    get_face_analyzer,
    normalize_embedding,
)
from app.face_recognition import (
    DEFAULT_AMBIGUITY_MARGIN,
    DEFAULT_RECOGNITION_THRESHOLD,
    MIN_DETECTION_SCORE,
    MIN_FACE_SIZE,
    get_recognition_settings,
    load_registered_templates,
)
from app.models import (
    AppUser,
    FaceProfile,
    Program,
    RecognitionCalibrationSample,
    RecognitionSetting,
    Section,
    Semester,
    Student,
)


router = APIRouter(
    prefix="/api/recognition-calibration",
    tags=["Recognition Calibration"],
)

ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/png", "image/webp"}
MIN_KNOWN_PROBES_FOR_RECOMMENDATION = 5
MIN_IMPOSTOR_SCORES_FOR_RECOMMENDATION = 10
MAX_VISUAL_SCORES = 350


class RecognitionSettingsPayload(BaseModel):
    recognition_threshold: float = Field(ge=0.20, le=0.90)
    ambiguity_margin: float = Field(ge=0.01, le=0.20)


def decode_image(file_bytes: bytes) -> np.ndarray:
    image_array = np.frombuffer(file_bytes, dtype=np.uint8)
    image = cv2.imdecode(image_array, cv2.IMREAD_COLOR)

    if image is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The calibration camera image could not be decoded.",
        )

    return image


def normalize_stored_embedding(values: list[float]) -> np.ndarray | None:
    embedding = np.asarray(values, dtype=np.float32)
    magnitude = float(np.linalg.norm(embedding))

    if magnitude <= 0:
        return None

    return embedding / magnitude


def registered_student_options(database: Session) -> list[dict[str, object]]:
    rows = database.execute(
        select(
            Student,
            Section.name,
            Program.code,
            Semester.number,
        )
        .join(FaceProfile, FaceProfile.student_id == Student.id)
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(
            Student.status == "active",
            Student.face_status == "registered",
            FaceProfile.status == "registered",
            FaceProfile.centroid_embedding.is_not(None),
        )
        .order_by(Program.code, Semester.number, Section.name, Student.full_name)
    ).all()

    return [
        {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "program_code": program_code,
            "semester_number": semester_number,
            "section_name": section_name,
        }
        for student, section_name, program_code, semester_number in rows
    ]


def sample_rows(database: Session) -> list[tuple[RecognitionCalibrationSample, Student | None]]:
    return database.execute(
        select(RecognitionCalibrationSample, Student)
        .outerjoin(
            Student,
            Student.id == RecognitionCalibrationSample.expected_student_id,
        )
        .order_by(RecognitionCalibrationSample.created_at.desc())
    ).all()


def serialize_sample(
    sample: RecognitionCalibrationSample,
    student: Student | None,
) -> dict[str, object]:
    return {
        "id": sample.id,
        "sample_type": sample.sample_type,
        "expected_student": (
            {
                "id": student.id,
                "full_name": student.full_name,
                "seat_number": student.seat_number,
            }
            if student
            else None
        ),
        "detection_score": round(sample.detection_score, 4),
        "blur_score": round(sample.blur_score, 2),
        "brightness": round(sample.brightness, 2),
        "face_width": sample.face_width,
        "face_height": sample.face_height,
        "created_at": sample.created_at.isoformat(),
    }


def score_dataset(
    database: Session,
) -> dict[str, object]:
    templates = load_registered_templates(database)
    template_map = {
        int(item["student"]["id"]): item
        for item in templates
    }

    genuine_scores: list[float] = []
    impostor_scores: list[float] = []
    known_gaps: list[float] = []
    sample_results: dict[int, dict[str, object]] = {}

    for sample, expected_student in sample_rows(database):
        probe = normalize_stored_embedding(sample.embedding)

        if probe is None or not templates:
            continue

        ranked: list[tuple[int, float, dict[str, object]]] = []

        for template in templates:
            student_id = int(template["student"]["id"])
            similarity = float(np.dot(probe, template["embedding"]))
            ranked.append((student_id, similarity, template["student"]))

        ranked.sort(key=lambda item: item[1], reverse=True)
        best_student_id, best_similarity, best_student = ranked[0]
        second_similarity = ranked[1][1] if len(ranked) > 1 else None

        result: dict[str, object] = {
            "best_match": best_student,
            "best_similarity": best_similarity,
            "second_best_similarity": second_similarity,
            "genuine_similarity": None,
            "best_impostor_similarity": None,
            "top_gap": (
                best_similarity - second_similarity
                if second_similarity is not None
                else None
            ),
        }

        if sample.sample_type == "known" and sample.expected_student_id:
            expected_id = int(sample.expected_student_id)
            expected_template = template_map.get(expected_id)

            if expected_template is not None:
                genuine_similarity = float(
                    np.dot(probe, expected_template["embedding"])
                )
                genuine_scores.append(genuine_similarity)

                other_scores = [
                    similarity
                    for student_id, similarity, _student in ranked
                    if student_id != expected_id
                ]
                impostor_scores.extend(other_scores)

                best_impostor = max(other_scores) if other_scores else None
                result["genuine_similarity"] = genuine_similarity
                result["best_impostor_similarity"] = best_impostor

                if best_impostor is not None and genuine_similarity > best_impostor:
                    known_gaps.append(genuine_similarity - best_impostor)
        else:
            impostor_scores.extend(
                similarity for _student_id, similarity, _student in ranked
            )
            result["best_impostor_similarity"] = best_similarity

        sample_results[sample.id] = result

    return {
        "templates": templates,
        "genuine_scores": genuine_scores,
        "impostor_scores": impostor_scores,
        "known_gaps": known_gaps,
        "sample_results": sample_results,
    }


def metrics_at_threshold(
    genuine_scores: list[float],
    impostor_scores: list[float],
    threshold: float,
) -> dict[str, object]:
    true_accept = sum(score >= threshold for score in genuine_scores)
    false_reject = len(genuine_scores) - true_accept
    false_accept = sum(score >= threshold for score in impostor_scores)
    true_reject = len(impostor_scores) - false_accept

    tar = true_accept / len(genuine_scores) if genuine_scores else 0.0
    frr = false_reject / len(genuine_scores) if genuine_scores else 0.0
    far = false_accept / len(impostor_scores) if impostor_scores else 0.0
    trr = true_reject / len(impostor_scores) if impostor_scores else 0.0
    balanced_accuracy = (tar + trr) / 2 if genuine_scores and impostor_scores else 0.0

    return {
        "threshold": round(threshold, 4),
        "true_accept": true_accept,
        "false_reject": false_reject,
        "false_accept": false_accept,
        "true_reject": true_reject,
        "tar": round(tar, 4),
        "frr": round(frr, 4),
        "far": round(far, 4),
        "trr": round(trr, 4),
        "balanced_accuracy": round(balanced_accuracy, 4),
    }


def percentile(values: list[float], percent: float) -> float | None:
    if not values:
        return None

    ordered = sorted(values)
    position = (len(ordered) - 1) * percent
    lower = math.floor(position)
    upper = math.ceil(position)

    if lower == upper:
        return float(ordered[lower])

    weight = position - lower
    return float(ordered[lower] * (1 - weight) + ordered[upper] * weight)


def recommend_values(
    genuine_scores: list[float],
    impostor_scores: list[float],
    known_gaps: list[float],
    current_margin: float,
    target_far: float,
) -> dict[str, object]:
    thresholds = [round(0.20 + index * 0.005, 3) for index in range(141)]
    curve = [
        metrics_at_threshold(genuine_scores, impostor_scores, threshold)
        for threshold in thresholds
    ]

    sufficient = (
        len(genuine_scores) >= MIN_KNOWN_PROBES_FOR_RECOMMENDATION
        and len(impostor_scores) >= MIN_IMPOSTOR_SCORES_FOR_RECOMMENDATION
    )

    if genuine_scores and impostor_scores:
        eligible = [point for point in curve if float(point["far"]) <= target_far]
        pool = eligible or curve
        recommended = max(
            pool,
            key=lambda point: (
                float(point["tar"]),
                float(point["balanced_accuracy"]),
                -float(point["threshold"]),
            ),
        )
        eer_point = min(
            curve,
            key=lambda point: abs(float(point["far"]) - float(point["frr"])),
        )
        recommended_threshold = float(recommended["threshold"])
    else:
        recommended = None
        eer_point = None
        recommended_threshold = DEFAULT_RECOGNITION_THRESHOLD

    gap_percentile = percentile(known_gaps, 0.10)
    recommended_margin = (
        round(max(0.02, min(0.10, gap_percentile * 0.5)), 3)
        if gap_percentile is not None and len(known_gaps) >= 3
        else round(current_margin, 3)
    )

    return {
        "sufficient_for_recommendation": sufficient,
        "recommended_threshold": round(recommended_threshold, 3),
        "recommended_margin": recommended_margin,
        "target_far": target_far,
        "recommended_metrics": recommended,
        "eer_threshold": (
            float(eer_point["threshold"])
            if eer_point
            else None
        ),
        "eer": (
            round((float(eer_point["far"]) + float(eer_point["frr"])) / 2, 4)
            if eer_point
            else None
        ),
        "curve": curve[::4],
    }


def score_summary(values: list[float]) -> dict[str, float | int | None]:
    return {
        "count": len(values),
        "minimum": round(min(values), 4) if values else None,
        "maximum": round(max(values), 4) if values else None,
        "mean": round(mean(values), 4) if values else None,
        "p10": (
            round(percentile(values, 0.10), 4)
            if values
            else None
        ),
        "p90": (
            round(percentile(values, 0.90), 4)
            if values
            else None
        ),
    }


@router.get("/overview")
def calibration_overview(
    database: Session = Depends(get_db),
    _teacher: AppUser = Depends(require_teacher),
):
    settings = get_recognition_settings(database)
    students = registered_student_options(database)
    rows = sample_rows(database)

    known_count = sum(sample.sample_type == "known" for sample, _ in rows)
    unknown_count = sum(sample.sample_type == "unknown" for sample, _ in rows)

    return {
        "settings": {
            "recognition_threshold": settings.recognition_threshold,
            "ambiguity_margin": settings.ambiguity_margin,
            "is_calibrated": settings.is_calibrated,
            "updated_at": settings.updated_at.isoformat(),
        },
        "registered_profiles": len(students),
        "known_probes": known_count,
        "unknown_probes": unknown_count,
        "students": students,
        "recent_samples": [
            serialize_sample(sample, student)
            for sample, student in rows[:12]
        ],
        "storage_policy": "embedding_only",
    }


@router.post("/samples", status_code=status.HTTP_201_CREATED)
async def capture_calibration_sample(
    sample_type: Literal["known", "unknown"] = Form(...),
    expected_student_id: int | None = Form(default=None),
    file: UploadFile = File(...),
    database: Session = Depends(get_db),
    teacher: AppUser = Depends(require_teacher),
):
    if sample_type == "known" and expected_student_id is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Select the registered student for a known probe.",
        )

    if sample_type == "unknown":
        expected_student_id = None

    if file.content_type not in ALLOWED_IMAGE_TYPES:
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

    templates = load_registered_templates(database)
    expected_template = None

    if sample_type == "known":
        expected_template = next(
            (
                template
                for template in templates
                if int(template["student"]["id"]) == int(expected_student_id)
            ),
            None,
        )

        if expected_template is None:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="The selected student does not have an active registered face profile.",
            )

    image = decode_image(file_bytes)
    started_at = time.perf_counter()
    detected_faces = get_face_analyzer().get(image)
    processing_ms = (time.perf_counter() - started_at) * 1000

    if len(detected_faces) == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="No face was detected. Move into the frame and try again.",
        )

    if len(detected_faces) > 1:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Multiple faces were detected. Capture one person at a time.",
        )

    face = detected_faces[0]
    detection_score = float(face.det_score)
    x1, y1, x2, y2 = np.asarray(face.bbox, dtype=np.float32)
    face_width = int(max(0, x2 - x1))
    face_height = int(max(0, y2 - y1))

    if detection_score < MIN_DETECTION_SCORE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Face detection confidence is too low. Improve lighting and face the camera.",
        )

    if face_width < MIN_FACE_SIZE or face_height < MIN_FACE_SIZE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Move closer to the camera for a reliable calibration probe.",
        )

    face_crop = crop_face(image, np.asarray(face.bbox, dtype=np.float32))
    blur_score, brightness = calculate_quality(face_crop)

    if blur_score < MIN_BLUR_SCORE:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The calibration probe is blurred. Remain still and try again.",
        )

    if brightness < MIN_BRIGHTNESS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face is too dark for calibration.",
        )

    if brightness > MAX_BRIGHTNESS:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face is overexposed for calibration.",
        )

    raw_embedding = getattr(face, "embedding", None)

    if raw_embedding is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The face could not be read clearly. Look straight at the camera and try again.",
        )

    embedding = normalize_embedding(raw_embedding)

    sample = RecognitionCalibrationSample(
        sample_type=sample_type,
        expected_student_id=expected_student_id,
        embedding=embedding.astype(float).tolist(),
        detection_score=detection_score,
        blur_score=blur_score,
        brightness=brightness,
        face_width=face_width,
        face_height=face_height,
        captured_by_user_id=teacher.id,
    )
    database.add(sample)
    database.commit()
    database.refresh(sample)

    ranked = [
        {
            "student": template["student"],
            "similarity": float(np.dot(embedding, template["embedding"])),
        }
        for template in templates
    ]
    ranked.sort(key=lambda item: item["similarity"], reverse=True)

    best = ranked[0] if ranked else None
    genuine_similarity = (
        float(np.dot(embedding, expected_template["embedding"]))
        if expected_template is not None
        else None
    )

    return {
        "message": "Calibration probe stored successfully.",
        "sample": serialize_sample(
            sample,
            database.get(Student, expected_student_id)
            if expected_student_id
            else None,
        ),
        "measurement": {
            "genuine_similarity": (
                round(genuine_similarity, 4)
                if genuine_similarity is not None
                else None
            ),
            "best_match": best["student"] if best else None,
            "best_similarity": (
                round(float(best["similarity"]), 4)
                if best
                else None
            ),
            "processing_ms": round(processing_ms, 1),
        },
    }


@router.get("/analysis")
def calibration_analysis(
    target_far: float = Query(default=0.01, ge=0, le=0.25),
    database: Session = Depends(get_db),
    _teacher: AppUser = Depends(require_teacher),
):
    settings = get_recognition_settings(database)
    dataset = score_dataset(database)
    genuine_scores = dataset["genuine_scores"]
    impostor_scores = dataset["impostor_scores"]
    known_gaps = dataset["known_gaps"]

    recommendation = recommend_values(
        genuine_scores,
        impostor_scores,
        known_gaps,
        settings.ambiguity_margin,
        target_far,
    )

    current_metrics = metrics_at_threshold(
        genuine_scores,
        impostor_scores,
        settings.recognition_threshold,
    )
    recommended_metrics = metrics_at_threshold(
        genuine_scores,
        impostor_scores,
        recommendation["recommended_threshold"],
    )

    known_probe_count = database.scalar(
        select(func.count(RecognitionCalibrationSample.id)).where(
            RecognitionCalibrationSample.sample_type == "known"
        )
    ) or 0
    unknown_probe_count = database.scalar(
        select(func.count(RecognitionCalibrationSample.id)).where(
            RecognitionCalibrationSample.sample_type == "unknown"
        )
    ) or 0

    if known_probe_count >= 20 and unknown_probe_count >= 15 and len(dataset["templates"]) >= 3:
        confidence = "strong"
    elif known_probe_count >= 10 and len(impostor_scores) >= 20:
        confidence = "moderate"
    else:
        confidence = "limited"

    return {
        "data_confidence": confidence,
        "registered_profiles": len(dataset["templates"]),
        "known_probes": known_probe_count,
        "unknown_probes": unknown_probe_count,
        "genuine": score_summary(genuine_scores),
        "impostor": score_summary(impostor_scores),
        "known_gap": score_summary(known_gaps),
        "current_settings": {
            "recognition_threshold": settings.recognition_threshold,
            "ambiguity_margin": settings.ambiguity_margin,
            "is_calibrated": settings.is_calibrated,
        },
        "current_metrics": current_metrics,
        "recommendation": {
            **recommendation,
            "metrics": recommended_metrics,
        },
        "visual_scores": {
            "genuine": [round(value, 4) for value in genuine_scores[:MAX_VISUAL_SCORES]],
            "impostor": [round(value, 4) for value in impostor_scores[:MAX_VISUAL_SCORES]],
        },
        "guidance": {
            "known_target": "Capture 5 to 10 independent probes per enrolled student.",
            "unknown_target": "Capture at least 15 to 20 probes from people who are not enrolled.",
            "warning": (
                "Enrollment samples are intentionally not reused as probes. "
                "Independent captures provide a more honest estimate of recognition behavior."
            ),
        },
    }


@router.patch("/settings")
def apply_recognition_settings(
    payload: RecognitionSettingsPayload,
    database: Session = Depends(get_db),
    teacher: AppUser = Depends(require_teacher),
):
    settings = get_recognition_settings(database, for_update=True)
    settings.recognition_threshold = round(payload.recognition_threshold, 4)
    settings.ambiguity_margin = round(payload.ambiguity_margin, 4)
    settings.is_calibrated = True
    settings.updated_by_user_id = teacher.id
    database.commit()
    database.refresh(settings)

    return {
        "message": "Recognition settings applied immediately.",
        "settings": {
            "recognition_threshold": settings.recognition_threshold,
            "ambiguity_margin": settings.ambiguity_margin,
            "is_calibrated": settings.is_calibrated,
            "updated_at": settings.updated_at.isoformat(),
            "updated_by": teacher.full_name,
        },
    }


@router.delete("/samples")
def reset_calibration_samples(
    database: Session = Depends(get_db),
    _teacher: AppUser = Depends(require_teacher),
):
    deleted = database.execute(
        delete(RecognitionCalibrationSample)
    ).rowcount or 0
    database.commit()

    return {
        "message": "Calibration probes cleared successfully.",
        "deleted_samples": deleted,
    }


@router.get("/export.csv")
def export_calibration_csv(
    database: Session = Depends(get_db),
    _teacher: AppUser = Depends(require_teacher),
):
    dataset = score_dataset(database)
    result_map = dataset["sample_results"]

    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        [
            "Sample ID",
            "Sample Type",
            "Expected Student",
            "Seat Number",
            "Genuine Similarity",
            "Best Impostor Similarity",
            "Best Match",
            "Best Similarity",
            "Second Best Similarity",
            "Top Gap",
            "Detection Score",
            "Blur Score",
            "Brightness",
            "Face Width",
            "Face Height",
            "Captured At",
        ]
    )

    for sample, student in sample_rows(database):
        measurement = result_map.get(sample.id, {})
        best_match = measurement.get("best_match") or {}
        writer.writerow(
            [
                sample.id,
                sample.sample_type,
                student.full_name if student else "Unknown probe",
                student.seat_number if student else "",
                measurement.get("genuine_similarity"),
                measurement.get("best_impostor_similarity"),
                best_match.get("full_name", ""),
                measurement.get("best_similarity"),
                measurement.get("second_best_similarity"),
                measurement.get("top_gap"),
                sample.detection_score,
                sample.blur_score,
                sample.brightness,
                sample.face_width,
                sample.face_height,
                sample.created_at.isoformat(),
            ]
        )

    return Response(
        content="\ufeff" + output.getvalue(),
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": (
                'attachment; filename="smartface-recognition-calibration.csv"'
            )
        },
    )
