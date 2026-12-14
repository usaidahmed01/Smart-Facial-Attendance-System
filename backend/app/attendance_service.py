"""Shared attendance roster, locking and absentee-finalization helpers.

Isolation rules for attendance (see ``lock_session``):

* Marking a student present takes a SHARE lock on the session row. Many
  students can be marked at the same time, but the session cannot be closed
  while a mark is being written.
* Closing a session, finalizing absentees and manual corrections take an
  UPDATE (exclusive) lock on the session row. They wait for in-flight marks
  to finish, and new marks wait for them - then see the session as closed.
* Attendance rows are inserted with ``INSERT ... ON CONFLICT DO NOTHING`` on
  the (session_id, student_id) unique key, so a student can never receive
  two records even if two camera frames are processed simultaneously.
"""

from __future__ import annotations

from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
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


def lock_session(
    database: Session,
    session_id: int,
    *,
    shared: bool = False,
) -> AttendanceSession:
    """Load and lock one attendance session row until the transaction ends.

    ``populate_existing`` makes sure the returned object reflects the row as
    it is *after* any concurrent transaction that held the lock committed.
    """

    statement = (
        select(AttendanceSession)
        .where(AttendanceSession.id == session_id)
        .execution_options(populate_existing=True)
    )
    statement = (
        statement.with_for_update(read=True)
        if shared
        else statement.with_for_update()
    )

    session = database.scalar(statement)

    if session is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Attendance session was not found.",
        )

    return session


def insert_attendance_record(
    database: Session,
    *,
    session_id: int,
    student_id: int,
    status_value: str,
    method: str,
    marked_at: datetime,
    recognition_similarity: float | None = None,
    passive_real_score: float | None = None,
) -> AttendanceRecord | None:
    """Atomically insert one record; return ``None`` if it already exists."""

    record_id = database.scalar(
        insert(AttendanceRecord)
        .values(
            session_id=session_id,
            student_id=student_id,
            status=status_value,
            method=method,
            recognition_similarity=recognition_similarity,
            passive_real_score=passive_real_score,
            marked_at=marked_at,
        )
        .on_conflict_do_nothing(constraint="uq_attendance_session_student")
        .returning(AttendanceRecord.id)
    )

    if record_id is None:
        return None

    return database.get(AttendanceRecord, record_id)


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
) -> int:
    """Create absent records for all eligible students without a record.

    The caller must hold an exclusive lock on the session (``lock_session``)
    and is responsible for committing, so closing a session and creating its
    absent records succeed or fail together as one atomic unit.
    """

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

        record = insert_attendance_record(
            database,
            session_id=session.id,
            student_id=student_id,
            status_value="absent",
            method="automatic_absent",
            marked_at=timestamp,
        )
        if record is not None:
            created += 1

    return created
