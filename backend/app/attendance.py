"""Attendance sessions and server-controlled biometric verification."""

from __future__ import annotations

import random
import secrets
import threading
import time
from datetime import date, datetime, timezone

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.attendance_service import finalize_absent_records
from app.database import get_db
from app.face_recognition import MAX_UPLOAD_BYTES, decode_upload, recognize_image
from app.liveness import run_active_analysis, run_passive_anti_spoofing
from app.models import (
    AttendanceRecord,
    AttendanceSession,
    Course,
    CurriculumCourse,
    Program,
    Section,
    Semester,
    Student,
    StudentCourseEnrollment,
)


router = APIRouter(prefix="/api/attendance-sessions", tags=["Attendance Sessions"])

IDENTITY_CONFIRMATION_FRAMES = 3
CHALLENGE_CONFIRMATION_FRAMES = 2
VERIFICATION_TTL_SECONDS = 180
SUPPORTED_CHALLENGES = ("blink", "smile", "mouth_open")

_verifications: dict[str, dict[str, object]] = {}
_verification_lock = threading.Lock()


class AttendanceSessionCreate(BaseModel):
    """Data required to start a course attendance session."""

    section_id: int = Field(gt=0)
    course_id: int = Field(gt=0)
    title: str | None = Field(default=None, max_length=150)
    include_additional_students: bool = True


class AttendanceSessionClose(BaseModel):
    """Optional closing note for a session."""

    note: str | None = Field(default=None, max_length=300)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def serialize_session_row(row) -> dict[str, object]:
    session, course, section, program, semester, record_count = row
    return {
        "id": session.id,
        "title": session.title,
        "status": session.status,
        "session_date": session.session_date.isoformat(),
        "started_at": session.started_at.isoformat(),
        "ended_at": session.ended_at.isoformat() if session.ended_at else None,
        "include_additional_students": session.include_additional_students,
        "course": {
            "id": course.id,
            "code": course.code,
            "name": course.name,
        },
        "section": {
            "id": section.id,
            "name": section.name,
        },
        "program": {
            "id": program.id,
            "code": program.code,
            "name": program.name,
        },
        "semester": {
            "id": semester.id,
            "number": semester.number,
        },
        "attendance_count": int(record_count or 0),
    }


def get_session_context(database: Session, session_id: int):
    row = database.execute(
        select(
            AttendanceSession,
            Course,
            Section,
            Program,
            Semester,
        )
        .join(Course, Course.id == AttendanceSession.course_id)
        .join(Section, Section.id == AttendanceSession.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(AttendanceSession.id == session_id)
    ).one_or_none()

    if row is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attendance session was not found.",
        )

    return row


def count_eligible_students(
    database: Session,
    session: AttendanceSession,
) -> int:
    statement = (
        select(func.count(func.distinct(Student.id)))
        .join(
            StudentCourseEnrollment,
            StudentCourseEnrollment.student_id == Student.id,
        )
        .where(
            Student.status == "active",
            StudentCourseEnrollment.course_id == session.course_id,
            StudentCourseEnrollment.is_active.is_(True),
        )
    )

    if session.include_additional_students:
        statement = statement.where(
            (Student.section_id == session.section_id)
            | (StudentCourseEnrollment.enrollment_type == "additional")
        )
    else:
        statement = statement.where(Student.section_id == session.section_id)

    return int(database.scalar(statement) or 0)


def student_is_eligible(
    database: Session,
    session: AttendanceSession,
    student_id: int,
) -> tuple[bool, str | None]:
    row = database.execute(
        select(StudentCourseEnrollment, Student)
        .join(Student, Student.id == StudentCourseEnrollment.student_id)
        .where(
            Student.id == student_id,
            Student.status == "active",
            StudentCourseEnrollment.course_id == session.course_id,
            StudentCourseEnrollment.is_active.is_(True),
        )
    ).first()

    if row is None:
        return False, "The recognized student is not enrolled in this course."

    enrollment, student = row

    if student.section_id == session.section_id:
        return True, None

    if (
        session.include_additional_students
        and enrollment.enrollment_type == "additional"
    ):
        return True, None

    return False, "The recognized student does not belong to this session section."


def challenge_label(challenge: str) -> str:
    return {
        "blink": "Blink once",
        "smile": "Smile naturally",
        "mouth_open": "Open your mouth",
    }.get(challenge, challenge.replace("_", " ").title())


def cleanup_expired_verifications() -> None:
    now = time.monotonic()
    expired = [
        verification_id
        for verification_id, verification in _verifications.items()
        if now - float(verification["updated_at"]) > VERIFICATION_TTL_SECONDS
    ]
    for verification_id in expired:
        _verifications.pop(verification_id, None)


def reset_verification_identity(verification: dict[str, object]) -> None:
    verification.update(
        {
            "stage": "identity",
            "student_id": None,
            "student": None,
            "identity_count": 0,
            "identity_similarity": None,
            "challenge_index": 0,
            "challenge_tracker": {},
        }
    )


def challenge_completed(
    challenge: str,
    active: dict[str, object],
    tracker: dict[str, object],
) -> bool:
    if not active.get("face_found"):
        return False

    if challenge == "blink":
        if active.get("eyes_open") and not tracker.get("closed_seen"):
            tracker["open_seen"] = True
        if tracker.get("open_seen") and active.get("blink_detected"):
            tracker["closed_seen"] = True
        return bool(tracker.get("closed_seen") and active.get("eyes_open"))

    if challenge == "smile":
        if active.get("smile_neutral"):
            tracker["neutral_seen"] = True
        if tracker.get("neutral_seen") and active.get("smile_detected"):
            tracker["confirmation_count"] = int(
                tracker.get("confirmation_count", 0)
            ) + 1
        elif not active.get("smile_detected"):
            tracker["confirmation_count"] = 0
        return int(tracker.get("confirmation_count", 0)) >= CHALLENGE_CONFIRMATION_FRAMES

    if challenge == "mouth_open":
        if active.get("mouth_closed"):
            tracker["closed_seen"] = True
        if tracker.get("closed_seen") and active.get("mouth_open_detected"):
            tracker["confirmation_count"] = int(
                tracker.get("confirmation_count", 0)
            ) + 1
        elif not active.get("mouth_open_detected"):
            tracker["confirmation_count"] = 0
        return int(tracker.get("confirmation_count", 0)) >= CHALLENGE_CONFIRMATION_FRAMES

    return False


def verification_response(
    verification: dict[str, object],
    status_value: str,
    message: str,
    *,
    recognition: dict[str, object] | None = None,
    active: dict[str, object] | None = None,
    passive: dict[str, object] | None = None,
    attendance: dict[str, object] | None = None,
) -> dict[str, object]:
    challenges = list(verification["challenges"])
    challenge_index = int(verification["challenge_index"])
    current_challenge = (
        challenges[challenge_index] if challenge_index < len(challenges) else None
    )

    return {
        "verification_id": verification["id"],
        "status": status_value,
        "stage": verification["stage"],
        "message": message,
        "student": verification.get("student"),
        "identity_progress": {
            "current": int(verification["identity_count"]),
            "required": IDENTITY_CONFIRMATION_FRAMES,
        },
        "challenges": [
            {
                "type": challenge,
                "label": challenge_label(challenge),
                "completed": index < challenge_index,
                "active": index == challenge_index,
            }
            for index, challenge in enumerate(challenges)
        ],
        "current_challenge": (
            {
                "type": current_challenge,
                "label": challenge_label(current_challenge),
            }
            if current_challenge
            else None
        ),
        "recognition": recognition,
        "active": active,
        "passive": passive,
        "attendance": attendance,
        "expires_in_seconds": VERIFICATION_TTL_SECONDS,
    }


@router.get("/summary")
def attendance_summary(database: Session = Depends(get_db)):
    active_sessions = database.scalar(
        select(func.count(AttendanceSession.id)).where(
            AttendanceSession.status == "active"
        )
    ) or 0

    today_attendance = database.scalar(
        select(func.count(AttendanceRecord.id))
        .join(
            AttendanceSession,
            AttendanceSession.id == AttendanceRecord.session_id,
        )
        .where(
            AttendanceSession.session_date == date.today(),
            AttendanceRecord.status == "present",
        )
    ) or 0

    return {
        "active_sessions": int(active_sessions),
        "today_attendance": int(today_attendance),
    }


@router.get("")
def list_attendance_sessions(database: Session = Depends(get_db)):
    rows = database.execute(
        select(
            AttendanceSession,
            Course,
            Section,
            Program,
            Semester,
            func.count(AttendanceRecord.id)
            .filter(AttendanceRecord.status == "present"),
        )
        .join(Course, Course.id == AttendanceSession.course_id)
        .join(Section, Section.id == AttendanceSession.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .outerjoin(
            AttendanceRecord,
            AttendanceRecord.session_id == AttendanceSession.id,
        )
        .group_by(
            AttendanceSession.id,
            Course.id,
            Section.id,
            Program.id,
            Semester.id,
        )
        .order_by(AttendanceSession.id.desc())
    ).all()

    return {
        "total": len(rows),
        "items": [serialize_session_row(row) for row in rows],
    }


@router.post("", status_code=status.HTTP_201_CREATED)
def create_attendance_session(
    payload: AttendanceSessionCreate,
    database: Session = Depends(get_db),
):
    context = database.execute(
        select(Section, Program, Semester)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(Section.id == payload.section_id)
    ).one_or_none()

    if context is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected section was not found.",
        )

    section, program, semester = context

    course = database.scalar(select(Course).where(Course.id == payload.course_id))
    if course is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected course was not found.",
        )

    curriculum_entry = database.scalar(
        select(CurriculumCourse).where(
            CurriculumCourse.program_id == program.id,
            CurriculumCourse.semester_id == semester.id,
            CurriculumCourse.course_id == course.id,
        )
    )
    if curriculum_entry is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected course does not belong to this program and semester.",
        )

    existing = database.scalar(
        select(AttendanceSession).where(
            AttendanceSession.section_id == section.id,
            AttendanceSession.course_id == course.id,
            AttendanceSession.status == "active",
        )
    )
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An active attendance session already exists for this course and section.",
        )

    title = (
        " ".join(payload.title.strip().split())
        if payload.title and payload.title.strip()
        else f"{course.code} — {section.name}"
    )

    attendance_session = AttendanceSession(
        title=title,
        course_id=course.id,
        section_id=section.id,
        session_date=date.today(),
        status="active",
        include_additional_students=payload.include_additional_students,
        started_at=utc_now(),
    )
    database.add(attendance_session)
    database.commit()
    database.refresh(attendance_session)

    return {
        "message": "Attendance session started successfully.",
        "session_id": attendance_session.id,
    }


@router.get("/{session_id}")
def get_attendance_session(
    session_id: int,
    database: Session = Depends(get_db),
):
    session, course, section, program, semester = get_session_context(
        database, session_id
    )

    records = database.execute(
        select(AttendanceRecord, Student)
        .join(Student, Student.id == AttendanceRecord.student_id)
        .where(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.status == "present",
        )
        .order_by(AttendanceRecord.marked_at.desc())
    ).all()

    eligible_count = count_eligible_students(database, session)

    return {
        "session": {
            "id": session.id,
            "title": session.title,
            "status": session.status,
            "session_date": session.session_date.isoformat(),
            "started_at": session.started_at.isoformat(),
            "ended_at": session.ended_at.isoformat() if session.ended_at else None,
            "include_additional_students": session.include_additional_students,
            "course": {"id": course.id, "code": course.code, "name": course.name},
            "section": {"id": section.id, "name": section.name},
            "program": {"id": program.id, "code": program.code, "name": program.name},
            "semester": {"id": semester.id, "number": semester.number},
        },
        "summary": {
            "eligible_students": eligible_count,
            "present_students": len(records),
            "remaining_students": max(eligible_count - len(records), 0),
        },
        "records": [
            {
                "id": record.id,
                "student_id": student.id,
                "full_name": student.full_name,
                "seat_number": student.seat_number,
                "status": record.status,
                "method": record.method,
                "recognition_similarity": record.recognition_similarity,
                "passive_real_score": record.passive_real_score,
                "marked_at": record.marked_at.isoformat(),
            }
            for record, student in records
        ],
    }


@router.post("/{session_id}/close")
def close_attendance_session(
    session_id: int,
    payload: AttendanceSessionClose,
    database: Session = Depends(get_db),
):
    session, _course, _section, _program, _semester = get_session_context(
        database, session_id
    )

    if session.status == "closed":
        return {"message": "Attendance session is already closed."}

    session.status = "closed"
    session.ended_at = utc_now()
    session.closing_note = (
        " ".join(payload.note.strip().split())
        if payload.note and payload.note.strip()
        else None
    )

    absent_records_created = finalize_absent_records(
        database,
        session,
        finalized_at=session.ended_at,
        commit=False,
    )
    database.commit()

    with _verification_lock:
        verification_ids = [
            key
            for key, value in _verifications.items()
            if int(value["session_id"]) == session.id
        ]
        for verification_id in verification_ids:
            _verifications.pop(verification_id, None)

    return {
        "message": "Attendance session closed and absentees finalized successfully.",
        "absent_records_created": absent_records_created,
    }


@router.post("/{session_id}/verification/start")
def start_attendance_verification(
    session_id: int,
    database: Session = Depends(get_db),
):
    session, _course, _section, _program, _semester = get_session_context(
        database, session_id
    )
    if session.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This attendance session is closed.",
        )

    with _verification_lock:
        cleanup_expired_verifications()
        verification_id = secrets.token_urlsafe(18)
        challenges = random.sample(list(SUPPORTED_CHALLENGES), 2)
        verification = {
            "id": verification_id,
            "session_id": session.id,
            "stage": "identity",
            "student_id": None,
            "student": None,
            "identity_count": 0,
            "identity_similarity": None,
            "challenges": challenges,
            "challenge_index": 0,
            "challenge_tracker": {},
            "created_at": time.monotonic(),
            "updated_at": time.monotonic(),
        }
        _verifications[verification_id] = verification

    return verification_response(
        verification,
        "started",
        "Look at the camera while SmartFace confirms your identity.",
    )


@router.post("/{session_id}/verification/{verification_id}/frame")
async def process_attendance_frame(
    session_id: int,
    verification_id: str,
    file: UploadFile = File(...),
    database: Session = Depends(get_db),
):
    session, _course, _section, _program, _semester = get_session_context(
        database, session_id
    )
    if session.status != "active":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This attendance session is closed.",
        )

    with _verification_lock:
        cleanup_expired_verifications()
        verification = _verifications.get(verification_id)
        if verification is None or int(verification["session_id"]) != session.id:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Verification expired. Start a new attendance verification.",
            )
        verification["updated_at"] = time.monotonic()

    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG or WebP camera frame.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The camera frame is empty.",
        )
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The camera frame is larger than 6 MB.",
        )

    image = decode_upload(file_bytes)
    recognition = recognize_image(image, database)

    if recognition.get("status") != "recognized" or not recognition.get("student"):
        with _verification_lock:
            reset_verification_identity(verification)
        return verification_response(
            verification,
            recognition.get("status", "scanning"),
            recognition.get("message", "Keep looking toward the camera."),
            recognition=recognition,
        )

    recognized_student = recognition["student"]
    recognized_student_id = int(recognized_student["id"])

    eligible, reason = student_is_eligible(database, session, recognized_student_id)
    if not eligible:
        with _verification_lock:
            reset_verification_identity(verification)
        return verification_response(
            verification,
            "not_eligible",
            reason or "Student is not eligible for this session.",
            recognition=recognition,
        )

    if verification["stage"] == "identity":
        if verification.get("student_id") == recognized_student_id:
            verification["identity_count"] = int(verification["identity_count"]) + 1
        else:
            verification["student_id"] = recognized_student_id
            verification["student"] = recognized_student
            verification["identity_count"] = 1

        verification["identity_similarity"] = recognition.get("similarity")

        if int(verification["identity_count"]) >= IDENTITY_CONFIRMATION_FRAMES:
            existing_record = database.scalar(
                select(AttendanceRecord).where(
                    AttendanceRecord.session_id == session.id,
                    AttendanceRecord.student_id == recognized_student_id,
                )
            )
            if existing_record is not None:
                attendance = {
                    "record_id": existing_record.id,
                    "status": "already_marked",
                    "marked_at": existing_record.marked_at.isoformat(),
                }
                with _verification_lock:
                    _verifications.pop(verification_id, None)
                return verification_response(
                    verification,
                    "already_marked",
                    "Attendance was already marked for this student in this session.",
                    recognition=recognition,
                    attendance=attendance,
                )

            verification["stage"] = "challenge"
            return verification_response(
                verification,
                "identity_confirmed",
                "Identity confirmed. Complete the requested facial action.",
                recognition=recognition,
            )

        return verification_response(
            verification,
            "verifying_identity",
            "Hold still while identity is confirmed.",
            recognition=recognition,
        )

    if int(verification.get("student_id") or 0) != recognized_student_id:
        with _verification_lock:
            reset_verification_identity(verification)
        return verification_response(
            verification,
            "identity_changed",
            "Identity changed. Verification restarted.",
            recognition=recognition,
        )

    if verification["stage"] == "challenge":
        active = run_active_analysis(image)
        challenges = list(verification["challenges"])
        challenge_index = int(verification["challenge_index"])
        challenge = challenges[challenge_index]
        tracker = verification["challenge_tracker"]

        if challenge_completed(challenge, active, tracker):
            verification["challenge_index"] = challenge_index + 1
            verification["challenge_tracker"] = {}

            if int(verification["challenge_index"]) >= len(challenges):
                verification["stage"] = "passive"
                return verification_response(
                    verification,
                    "challenges_complete",
                    "Active challenges passed. Hold still for the final anti-spoofing check.",
                    recognition=recognition,
                    active=active,
                )

            return verification_response(
                verification,
                "challenge_complete",
                "Challenge completed. Perform the next requested action.",
                recognition=recognition,
                active=active,
            )

        return verification_response(
            verification,
            "challenge_in_progress",
            f"Please complete: {challenge_label(challenge)}.",
            recognition=recognition,
            active=active,
        )

    if verification["stage"] == "passive":
        bbox = recognition.get("face", {}).get("bbox")
        if not bbox:
            return verification_response(
                verification,
                "low_quality",
                "A reliable face area was not available. Hold still and try again.",
                recognition=recognition,
            )

        passive = run_passive_anti_spoofing(image, bbox)
        if not passive.get("passed"):
            with _verification_lock:
                _verifications.pop(verification_id, None)
            return verification_response(
                verification,
                "spoof_rejected",
                passive.get("message", "Possible photo or screen attack detected."),
                recognition=recognition,
                passive=passive,
            )

        existing_record = database.scalar(
            select(AttendanceRecord).where(
                AttendanceRecord.session_id == session.id,
                AttendanceRecord.student_id == recognized_student_id,
            )
        )

        if existing_record is not None:
            attendance = {
                "record_id": existing_record.id,
                "status": "already_marked",
                "marked_at": existing_record.marked_at.isoformat(),
            }
            with _verification_lock:
                _verifications.pop(verification_id, None)
            return verification_response(
                verification,
                "already_marked",
                "Attendance was already marked for this student in this session.",
                recognition=recognition,
                passive=passive,
                attendance=attendance,
            )

        attendance_record = AttendanceRecord(
            session_id=session.id,
            student_id=recognized_student_id,
            status="present",
            method="face_liveness",
            recognition_similarity=float(recognition.get("similarity") or 0.0),
            passive_real_score=float(passive.get("real_score") or 0.0),
            marked_at=utc_now(),
        )
        database.add(attendance_record)
        database.commit()
        database.refresh(attendance_record)

        attendance = {
            "record_id": attendance_record.id,
            "status": attendance_record.status,
            "method": attendance_record.method,
            "marked_at": attendance_record.marked_at.isoformat(),
        }

        with _verification_lock:
            _verifications.pop(verification_id, None)

        return verification_response(
            verification,
            "attendance_marked",
            "Identity and liveness verified. Attendance marked successfully.",
            recognition=recognition,
            passive=passive,
            attendance=attendance,
        )

    reset_verification_identity(verification)
    return verification_response(
        verification,
        "restarted",
        "Verification restarted. Look directly at the camera.",
        recognition=recognition,
    )
