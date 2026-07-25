"""Shared attendance roster and absentee-finalization helpers."""

from __future__ import annotations

from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import (
    AttendanceRecord,
    AttendanceSession,
    Program,
    Section,
    Semester,
    Student,
    StudentCourseEnrollment,
)


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def get_eligible_student_rows(
    database: Session,
    session: AttendanceSession,
) -> list[dict[str, object]]:
    """Return the unique student roster eligible for one attendance session."""

    statement = (
        select(
            Student,
            StudentCourseEnrollment,
            Section.name,
            Program.code,
            Semester.number,
        )
        .join(
            StudentCourseEnrollment,
            StudentCourseEnrollment.student_id == Student.id,
        )
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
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

    rows = database.execute(statement.order_by(Student.seat_number)).all()

    students: dict[int, dict[str, object]] = {}

    for student, enrollment, section_name, program_code, semester_number in rows:
        current = students.get(student.id)

        # Prefer the regular enrollment if duplicate course mappings somehow exist.
        if current is not None and current["enrollment_type"] == "regular":
            continue

        students[student.id] = {
            "student": student,
            "student_id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "program_code": program_code,
            "semester_number": semester_number,
            "section_name": section_name,
            "enrollment_type": enrollment.enrollment_type,
        }

    return sorted(students.values(), key=lambda item: str(item["seat_number"]))


def count_eligible_students(
    database: Session,
    session: AttendanceSession,
) -> int:
    return len(get_eligible_student_rows(database, session))


def finalize_absent_records(
    database: Session,
    session: AttendanceSession,
    *,
    finalized_at: datetime | None = None,
    commit: bool = False,
) -> int:
    """Create absent records for all eligible students without a record."""

    roster = get_eligible_student_rows(database, session)
    existing_student_ids = set(
        database.scalars(
            select(AttendanceRecord.student_id).where(
                AttendanceRecord.session_id == session.id
            )
        ).all()
    )

    timestamp = finalized_at or session.ended_at or utc_now()
    created = 0

    for item in roster:
        student_id = int(item["student_id"])
        if student_id in existing_student_ids:
            continue

        database.add(
            AttendanceRecord(
                session_id=session.id,
                student_id=student_id,
                status="absent",
                method="automatic_absent",
                recognition_similarity=None,
                passive_real_score=None,
                marked_at=timestamp,
            )
        )
        created += 1

    if commit:
        database.commit()
    else:
        database.flush()

    return created
