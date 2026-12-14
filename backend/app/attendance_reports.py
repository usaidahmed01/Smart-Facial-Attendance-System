"""Attendance reports, CSV export, absentees and audited corrections."""

from __future__ import annotations

import csv
import io
import re
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth_security import require_teacher
from app.attendance_service import (
    count_eligible_students,
    finalize_absent_records,
    get_eligible_student_rows,
    insert_attendance_record,
    lock_session,
)
from app.database import get_db
from app.models import (
    AttendanceCorrectionLog,
    AttendanceRecord,
    AttendanceSession,
    AppUser,
    Course,
    Program,
    Section,
    Semester,
    Student,
)


router = APIRouter(prefix="/api/attendance-reports", tags=["Attendance Reports"])

ALLOWED_PAGE_SIZES = {10, 20, 50}
ALLOWED_SESSION_STATUSES = {"active", "closed"}


class AttendanceCorrectionPayload(BaseModel):
    """Audited manual status correction for one roster student."""

    status: Literal["present", "absent"]
    reason: str = Field(min_length=5, max_length=300)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def normalize_text(value: str) -> str:
    return " ".join(value.strip().split())


def get_report_context(database: Session, session_id: int):
    row = database.execute(
        select(AttendanceSession, Course, Section, Program, Semester)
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


def serialize_session(
    session: AttendanceSession,
    course: Course,
    section: Section,
    program: Program,
    semester: Semester,
) -> dict[str, object]:
    return {
        "id": session.id,
        "title": session.title,
        "status": session.status,
        "session_date": session.session_date.isoformat(),
        "started_at": session.started_at.isoformat(),
        "ended_at": session.ended_at.isoformat() if session.ended_at else None,
        "closing_note": session.closing_note,
        "include_additional_students": session.include_additional_students,
        "course": {"id": course.id, "code": course.code, "name": course.name},
        "section": {"id": section.id, "name": section.name},
        "program": {"id": program.id, "code": program.code, "name": program.name},
        "semester": {"id": semester.id, "number": semester.number},
    }


def build_roster(database: Session, session: AttendanceSession) -> list[dict[str, object]]:
    eligible_rows = get_eligible_student_rows(database, session)

    roster: dict[int, dict[str, object]] = {
        int(item["student_id"]): {
            "student_id": int(item["student_id"]),
            "full_name": item["full_name"],
            "seat_number": item["seat_number"],
            "program_code": item["program_code"],
            "semester_number": item["semester_number"],
            "section_name": item["section_name"],
            "enrollment_type": item["enrollment_type"],
            "record_id": None,
            "status": "pending" if session.status == "active" else "absent",
            "method": None,
            "recognition_similarity": None,
            "passive_real_score": None,
            "marked_at": None,
            "is_manual": False,
        }
        for item in eligible_rows
    }

    record_rows = database.execute(
        select(
            AttendanceRecord,
            Student,
            Section.name,
            Program.code,
            Semester.number,
        )
        .join(Student, Student.id == AttendanceRecord.student_id)
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
        .where(AttendanceRecord.session_id == session.id)
        .order_by(Student.seat_number)
    ).all()

    for record, student, section_name, program_code, semester_number in record_rows:
        item = roster.setdefault(
            student.id,
            {
                "student_id": student.id,
                "full_name": student.full_name,
                "seat_number": student.seat_number,
                "program_code": program_code,
                "semester_number": semester_number,
                "section_name": section_name,
                "enrollment_type": "historical",
            },
        )
        item.update(
            {
                "record_id": record.id,
                "status": record.status,
                "method": record.method,
                "recognition_similarity": record.recognition_similarity,
                "passive_real_score": record.passive_real_score,
                "marked_at": record.marked_at.isoformat(),
                "is_manual": record.method == "manual_correction",
            }
        )

    return sorted(roster.values(), key=lambda item: str(item["seat_number"]))


def build_report_detail(database: Session, session_id: int) -> dict[str, object]:
    session, course, section, program, semester = get_report_context(
        database, session_id
    )
    roster = build_roster(database, session)

    present = sum(1 for item in roster if item["status"] == "present")
    absent = sum(1 for item in roster if item["status"] == "absent")
    pending = sum(1 for item in roster if item["status"] == "pending")
    manual = sum(1 for item in roster if item.get("is_manual"))
    finalized_absentees = sum(
        1
        for item in roster
        if item["status"] == "absent" and item.get("record_id") is not None
    )
    unfinalized_absentees = sum(
        1
        for item in roster
        if session.status == "closed"
        and item["status"] == "absent"
        and item.get("record_id") is None
    )

    denominator = present + absent
    attendance_rate = round((present / denominator) * 100, 1) if denominator else 0.0

    logs = database.execute(
        select(AttendanceCorrectionLog, Student)
        .join(Student, Student.id == AttendanceCorrectionLog.student_id)
        .where(AttendanceCorrectionLog.session_id == session.id)
        .order_by(AttendanceCorrectionLog.corrected_at.desc())
    ).all()

    return {
        "session": serialize_session(session, course, section, program, semester),
        "summary": {
            "total_students": len(roster),
            "present_students": present,
            "absent_students": absent,
            "pending_students": pending,
            "manual_corrections": manual,
            "attendance_rate": attendance_rate,
            "finalized_absentees": finalized_absentees,
            "unfinalized_absentees": unfinalized_absentees,
        },
        "roster": roster,
        "correction_logs": [
            {
                "id": log.id,
                "student_id": student.id,
                "full_name": student.full_name,
                "seat_number": student.seat_number,
                "previous_status": log.previous_status,
                "new_status": log.new_status,
                "previous_method": log.previous_method,
                "new_method": log.new_method,
                "reason": log.reason,
                "changed_by": log.changed_by,
                "corrected_at": log.corrected_at.isoformat(),
            }
            for log, student in logs
        ],
    }


@router.get("")
def list_reports(
    search: str | None = Query(default=None, max_length=100),
    status_filter: str | None = Query(default=None, alias="status"),
    program_code: str | None = Query(default=None, max_length=10),
    semester_number: int | None = Query(default=None, ge=1, le=8),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10),
    database: Session = Depends(get_db),
):
    if page_size not in ALLOWED_PAGE_SIZES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Page size must be 10, 20 or 50.",
        )

    if status_filter and status_filter not in ALLOWED_SESSION_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Session status must be active or closed.",
        )

    statement = (
        select(
            AttendanceSession,
            Course,
            Section,
            Program,
            Semester,
            func.count(AttendanceRecord.id)
            .filter(AttendanceRecord.status == "present")
            .label("present_count"),
            func.count(AttendanceRecord.id)
            .filter(AttendanceRecord.status == "absent")
            .label("absent_count"),
            func.count(AttendanceRecord.id)
            .filter(AttendanceRecord.method == "manual_correction")
            .label("manual_count"),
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
    )

    if search and search.strip():
        term = f"%{search.strip()}%"
        statement = statement.where(
            or_(
                AttendanceSession.title.ilike(term),
                Course.code.ilike(term),
                Course.name.ilike(term),
                Section.name.ilike(term),
                Program.code.ilike(term),
            )
        )

    if status_filter:
        statement = statement.where(AttendanceSession.status == status_filter)
    if program_code:
        statement = statement.where(Program.code == program_code.strip().upper())
    if semester_number:
        statement = statement.where(Semester.number == semester_number)
    if date_from:
        statement = statement.where(AttendanceSession.session_date >= date_from)
    if date_to:
        statement = statement.where(AttendanceSession.session_date <= date_to)

    rows = database.execute(
        statement.order_by(
            AttendanceSession.session_date.desc(),
            AttendanceSession.started_at.desc(),
        )
    ).all()

    items: list[dict[str, object]] = []

    for session, course, section, program, semester, present_count, absent_count, manual_count in rows:
        eligible_count = count_eligible_students(database, session)
        present_value = int(present_count or 0)
        stored_absent = int(absent_count or 0)
        absent_value = (
            max(stored_absent, eligible_count - present_value)
            if session.status == "closed"
            else stored_absent
        )
        pending_value = (
            max(eligible_count - present_value - stored_absent, 0)
            if session.status == "active"
            else 0
        )
        completed_total = present_value + absent_value
        attendance_rate = (
            round((present_value / completed_total) * 100, 1)
            if completed_total
            else 0.0
        )

        item = serialize_session(session, course, section, program, semester)
        item["summary"] = {
            "eligible_students": eligible_count,
            "present_students": present_value,
            "absent_students": absent_value,
            "pending_students": pending_value,
            "manual_corrections": int(manual_count or 0),
            "attendance_rate": attendance_rate,
        }
        items.append(item)

    total = len(items)
    total_pages = max((total + page_size - 1) // page_size, 1)
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size
    page_items = items[start : start + page_size]

    return {
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "summary": {
            "total_sessions": total,
            "closed_sessions": sum(1 for item in items if item["status"] == "closed"),
            "active_sessions": sum(1 for item in items if item["status"] == "active"),
            "present_records": sum(int(item["summary"]["present_students"]) for item in items),
            "absent_records": sum(int(item["summary"]["absent_students"]) for item in items),
        },
        "items": page_items,
    }


@router.get("/session/{session_id}/export.csv")
def export_session_csv(
    session_id: int,
    database: Session = Depends(get_db),
):
    report = build_report_detail(database, session_id)
    session = report["session"]

    latest_log_by_student: dict[int, dict[str, object]] = {}
    for log in report["correction_logs"]:
        latest_log_by_student.setdefault(int(log["student_id"]), log)

    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        [
            "Session Date",
            "Session Title",
            "Course Code",
            "Course Name",
            "Program",
            "Semester",
            "Session Section",
            "Student Name",
            "Seat Number",
            "Student Section",
            "Enrollment Type",
            "Status",
            "Method",
            "Attendance Time",
            "Recognition Similarity",
            "Passive Liveness Score",
            "Last Correction By",
            "Last Correction Reason",
        ]
    )

    for item in report["roster"]:
        log = latest_log_by_student.get(int(item["student_id"]))
        writer.writerow(
            [
                session["session_date"],
                session["title"],
                session["course"]["code"],
                session["course"]["name"],
                session["program"]["code"],
                session["semester"]["number"],
                session["section"]["name"],
                item["full_name"],
                item["seat_number"],
                item["section_name"],
                item["enrollment_type"],
                item["status"],
                item.get("method") or "",
                item.get("marked_at") or "",
                item.get("recognition_similarity") or "",
                item.get("passive_real_score") or "",
                log["changed_by"] if log else "",
                log["reason"] if log else "",
            ]
        )

    safe_code = re.sub(r"[^A-Za-z0-9_-]+", "-", str(session["course"]["code"]))
    filename = f"attendance-{safe_code}-{session['session_date']}-session-{session_id}.csv"
    content = "\ufeff" + output.getvalue()

    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/session/{session_id}")
def get_session_report(
    session_id: int,
    database: Session = Depends(get_db),
):
    return build_report_detail(database, session_id)


@router.post("/session/{session_id}/finalize-absentees")
def finalize_session_absentees(
    session_id: int,
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    session = lock_session(database, session_id)

    if session.status != "closed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Close the attendance session before finalizing absentees.",
        )

    created = finalize_absent_records(database, session)
    database.commit()
    return {
        "message": (
            f"{created} absent record(s) finalized."
            if created
            else "All absent records were already finalized."
        ),
        "created": created,
    }


@router.patch("/session/{session_id}/students/{student_id}")
def correct_attendance_status(
    session_id: int,
    student_id: int,
    payload: AttendanceCorrectionPayload,
    current_teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    # Exclusive session lock: two teachers correcting the same session are
    # serialized, so each correction log records the true previous status.
    session = lock_session(database, session_id)

    if session.status != "closed":
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Manual corrections are available only after the session is closed.",
        )

    student = database.scalar(select(Student).where(Student.id == student_id))
    if student is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Student was not found.",
        )

    record = database.scalar(
        select(AttendanceRecord).where(
            AttendanceRecord.session_id == session.id,
            AttendanceRecord.student_id == student.id,
        )
    )

    eligible_ids = {
        int(item["student_id"])
        for item in get_eligible_student_rows(database, session)
    }
    if record is None and student.id not in eligible_ids:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="This student is not part of the session roster.",
        )

    previous_status = record.status if record is not None else "absent"
    previous_method = record.method if record is not None else None
    previous_similarity = (
        record.recognition_similarity if record is not None else None
    )
    previous_passive_score = (
        record.passive_real_score if record is not None else None
    )

    if previous_status == payload.status:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Attendance is already marked as {payload.status}.",
        )

    timestamp = utc_now()

    if record is None:
        record = insert_attendance_record(
            database,
            session_id=session.id,
            student_id=student.id,
            status_value=payload.status,
            method="manual_correction",
            marked_at=timestamp,
        )
        if record is None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This record changed while you were editing it. Refresh and try again.",
            )
    else:
        record.status = payload.status
        record.method = "manual_correction"
        record.recognition_similarity = None
        record.passive_real_score = None
        record.marked_at = timestamp

    correction = AttendanceCorrectionLog(
        record_id=record.id,
        session_id=session.id,
        student_id=student.id,
        previous_status=previous_status,
        new_status=payload.status,
        previous_method=previous_method,
        new_method="manual_correction",
        previous_recognition_similarity=previous_similarity,
        previous_passive_real_score=previous_passive_score,
        reason=normalize_text(payload.reason),
        changed_by=current_teacher.full_name,
        corrected_at=timestamp,
    )
    database.add(correction)
    # The status change and its audit log entry commit together, so a
    # correction can never exist without its history (and vice versa).
    database.commit()

    return {
        "message": (
            f"{student.full_name}'s attendance was changed from "
            f"{previous_status} to {payload.status}."
        )
    }
