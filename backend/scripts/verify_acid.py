"""Demonstrate that the SmartFace database satisfies ACID.

Run from the ``backend`` folder with the virtual environment active:

    python scripts/verify_acid.py

Every test runs against the real PostgreSQL database configured in
``backend/.env`` using SmartFace's own transaction helpers. The script creates
its own temporary section, students and sessions (seat numbers B99...), and
removes all of them when it finishes - your real data is never modified.
"""

from __future__ import annotations

import sys
import threading
import time
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

BACKEND_ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND_ROOT))

from sqlalchemy import delete, func, select, text  # noqa: E402
from sqlalchemy.exc import DBAPIError, IntegrityError  # noqa: E402

from app.attendance_service import (  # noqa: E402
    finalize_absent_records,
    insert_attendance_record,
    lock_session,
)
from app.database import (  # noqa: E402
    SessionLocal,
    engine,
    snapshot_session,
    verify_durability_settings,
)
from app.models import (  # noqa: E402
    AcademicTerm,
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
from app.schema import constraint_inventory, install_schema  # noqa: E402


TEST_SECTION = "ACIDTEST"
TEST_SEAT_PREFIX = "B990000000"
STUDENT_COUNT = 6

GREEN = "\033[92m"
RED = "\033[91m"
BOLD = "\033[1m"
DIM = "\033[2m"
RESET = "\033[0m"

results: list[tuple[str, str, bool, str]] = []


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def record(prop: str, name: str, passed: bool, evidence: str) -> None:
    results.append((prop, name, passed, evidence))
    mark = f"{GREEN}PASS{RESET}" if passed else f"{RED}FAIL{RESET}"
    print(f"  [{mark}] {name}")
    print(f"         {DIM}{evidence}{RESET}")


def heading(title: str) -> None:
    print(f"\n{BOLD}{title}{RESET}")


# ---------------------------------------------------------------------------
# Test fixtures
# ---------------------------------------------------------------------------

def cleanup() -> None:
    with SessionLocal() as db:
        section_ids = select(Section.id).where(Section.name == TEST_SECTION)
        student_ids = select(Student.id).where(
            Student.seat_number.like(f"{TEST_SEAT_PREFIX}%")
        )
        session_ids = select(AttendanceSession.id).where(
            AttendanceSession.section_id.in_(section_ids)
        )
        db.execute(delete(AttendanceRecord).where(AttendanceRecord.session_id.in_(session_ids)))
        db.execute(delete(AttendanceRecord).where(AttendanceRecord.student_id.in_(student_ids)))
        db.execute(delete(AttendanceSession).where(AttendanceSession.section_id.in_(section_ids)))
        db.execute(
            delete(StudentCourseEnrollment).where(
                StudentCourseEnrollment.student_id.in_(student_ids)
            )
        )
        db.execute(delete(Student).where(Student.seat_number.like(f"{TEST_SEAT_PREFIX}%")))
        db.execute(delete(Section).where(Section.name == TEST_SECTION))
        db.commit()


def create_fixture() -> dict[str, int]:
    cleanup()

    with SessionLocal() as db:
        program = db.scalar(select(Program).where(Program.code == "BSCS"))
        semester = db.scalar(select(Semester).where(Semester.number == 1))
        course = db.scalar(
            select(Course)
            .join(CurriculumCourse, CurriculumCourse.course_id == Course.id)
            .where(
                CurriculumCourse.program_id == program.id,
                CurriculumCourse.semester_id == semester.id,
            )
            .order_by(Course.code)
            .limit(1)
        )

        section = Section(
            name=TEST_SECTION,
            program_id=program.id,
            semester_id=semester.id,
            is_active=True,
        )
        db.add(section)
        db.flush()

        student_ids = []
        for index in range(1, STUDENT_COUNT + 1):
            student = Student(
                seat_number=f"{TEST_SEAT_PREFIX}{index:02d}",
                full_name=f"ACID Test Student {index}",
                batch_year=2099,
                section_id=section.id,
                status="active",
                face_status="pending",
            )
            db.add(student)
            db.flush()
            db.add(
                StudentCourseEnrollment(
                    student_id=student.id,
                    course_id=course.id,
                    enrollment_type="regular",
                    is_active=True,
                )
            )
            student_ids.append(student.id)

        db.commit()
        return {
            "section_id": section.id,
            "course_id": course.id,
            "student_ids": student_ids,
        }


def new_session(fixture: dict[str, int]) -> int:
    with SessionLocal() as db:
        session = AttendanceSession(
            title="ACID verification session",
            course_id=fixture["course_id"],
            section_id=fixture["section_id"],
            session_date=date.today(),
            status="active",
            include_additional_students=False,
            started_at=utc_now(),
        )
        db.add(session)
        db.commit()
        return session.id


def close_session_directly(session_id: int) -> None:
    with SessionLocal() as db:
        session = lock_session(db, session_id)
        session.status = "closed"
        session.ended_at = utc_now()
        db.commit()


# ---------------------------------------------------------------------------
# A - Atomicity
# ---------------------------------------------------------------------------

def test_atomicity(fixture: dict[str, int]) -> None:
    heading("A - ATOMICITY: a transaction is all-or-nothing")

    # 1. Close session + create absent records, then fail before COMMIT.
    session_id = new_session(fixture)
    created = 0
    try:
        with SessionLocal() as db:
            session = lock_session(db, session_id)
            session.status = "closed"
            session.ended_at = utc_now()
            created = finalize_absent_records(db, session, finalized_at=session.ended_at)
            db.flush()
            raise RuntimeError("Simulated crash after writing, before COMMIT")
    except RuntimeError:
        pass

    with SessionLocal() as db:
        status_after = db.scalar(
            select(AttendanceSession.status).where(AttendanceSession.id == session_id)
        )
        records_after = db.scalar(
            select(func.count(AttendanceRecord.id)).where(
                AttendanceRecord.session_id == session_id
            )
        )

    record(
        "A",
        "Closing a session rolls back completely when the request fails",
        status_after == "active" and records_after == 0 and created == STUDENT_COUNT,
        f"{created} absent records + 'closed' status were written, then a failure occurred: "
        f"after rollback status='{status_after}', records={records_after}.",
    )

    # 2. A multi-row write where the LAST row is invalid stores nothing.
    try:
        with SessionLocal() as db:
            for student_id in fixture["student_ids"][:-1]:
                insert_attendance_record(
                    db,
                    session_id=session_id,
                    student_id=student_id,
                    status_value="present",
                    method="manual_correction",
                    marked_at=utc_now(),
                )
            insert_attendance_record(
                db,
                session_id=session_id,
                student_id=fixture["student_ids"][-1],
                status_value="late",  # violates ck_attendance_records_status
                method="manual_correction",
                marked_at=utc_now(),
            )
            db.commit()
        violated = False
    except IntegrityError:
        violated = True

    with SessionLocal() as db:
        stored = db.scalar(
            select(func.count(AttendanceRecord.id)).where(
                AttendanceRecord.session_id == session_id
            )
        )

    record(
        "A",
        "One invalid row cancels the whole batch",
        violated and stored == 0,
        f"{STUDENT_COUNT - 1} valid rows + 1 invalid row in one transaction -> "
        f"rows stored: {stored}.",
    )

    close_session_directly(session_id)


# ---------------------------------------------------------------------------
# C - Consistency
# ---------------------------------------------------------------------------

def expect_rejected(name: str, statement, constraint_hint: str) -> None:
    with SessionLocal() as db:
        try:
            db.execute(statement)
            db.commit()
            record("C", name, False, "The database ACCEPTED invalid data.")
        except DBAPIError as exc:
            db.rollback()
            diag = getattr(getattr(exc, "orig", None), "diag", None)
            name_hit = getattr(diag, "constraint_name", None) or constraint_hint
            record("C", name, True, f"Rejected by PostgreSQL rule: {name_hit}")


def test_consistency(fixture: dict[str, int]) -> None:
    heading("C - CONSISTENCY: the database refuses invalid states")

    student_id = fixture["student_ids"][0]
    session_id = new_session(fixture)

    expect_rejected(
        "Attendance status must be present/absent",
        text(
            "INSERT INTO attendance_records (session_id, student_id, status, method, marked_at) "
            "VALUES (:s, :st, 'late', 'manual_correction', now())"
        ).bindparams(s=session_id, st=student_id),
        "ck_attendance_records_status",
    )
    expect_rejected(
        "Seat number must match B + 11 digits",
        text(
            "INSERT INTO students (seat_number, full_name, batch_year, section_id, status, face_status, created_at) "
            "VALUES ('X123', 'Bad Seat', 2012, :sec, 'active', 'pending', now())"
        ).bindparams(sec=fixture["section_id"]),
        "ck_students_seat_number_format",
    )
    expect_rejected(
        "Recognition similarity must be between -1 and 1",
        text(
            "INSERT INTO attendance_records (session_id, student_id, status, method, recognition_similarity, marked_at) "
            "VALUES (:s, :st, 'present', 'face_head_movement', 7.3, now())"
        ).bindparams(s=session_id, st=student_id),
        "ck_attendance_records_similarity_range",
    )
    expect_rejected(
        "A closed session must have an end time",
        text(
            "UPDATE attendance_sessions SET status = 'closed', ended_at = NULL WHERE id = :s"
        ).bindparams(s=session_id),
        "ck_attendance_sessions_closed_has_end_time",
    )
    expect_rejected(
        "Only one active session per course and section",
        text(
            "INSERT INTO attendance_sessions (title, course_id, section_id, session_date, status, "
            "include_additional_students, started_at) "
            "VALUES ('Duplicate', :c, :sec, current_date, 'active', false, now())"
        ).bindparams(c=fixture["course_id"], sec=fixture["section_id"]),
        "ux_attendance_sessions_one_active_per_class",
    )
    expect_rejected(
        "Attendance must reference an existing student (foreign key)",
        text(
            "INSERT INTO attendance_records (session_id, student_id, status, method, marked_at) "
            "VALUES (:s, 2147480000, 'present', 'manual_correction', now())"
        ).bindparams(s=session_id),
        "attendance_records_student_id_fkey",
    )
    expect_rejected(
        "A student with attendance history cannot be deleted (RESTRICT)",
        text("DELETE FROM students WHERE id = :st").bindparams(st=student_id)
        if _seed_record(session_id, student_id)
        else text("SELECT 1"),
        "attendance_records_student_id_fkey",
    )

    close_session_directly(session_id)


def _seed_record(session_id: int, student_id: int) -> bool:
    with SessionLocal() as db:
        insert_attendance_record(
            db,
            session_id=session_id,
            student_id=student_id,
            status_value="present",
            method="manual_correction",
            marked_at=utc_now(),
        )
        db.commit()
    return True


# ---------------------------------------------------------------------------
# I - Isolation
# ---------------------------------------------------------------------------

def run_concurrently(count: int, worker) -> list[object]:
    barrier = threading.Barrier(count)
    outcomes: list[object] = [None] * count

    def runner(index: int) -> None:
        barrier.wait()
        try:
            outcomes[index] = worker(index)
        except Exception as exc:  # noqa: BLE001 - outcome is reported
            outcomes[index] = exc

    threads = [threading.Thread(target=runner, args=(i,)) for i in range(count)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()
    return outcomes


def test_isolation(fixture: dict[str, int]) -> None:
    heading("I - ISOLATION: concurrent users cannot corrupt each other's work")

    # 1. Ten camera frames try to mark the same student at the same instant.
    session_id = new_session(fixture)
    student_id = fixture["student_ids"][0]

    def mark(_index: int):
        with SessionLocal() as db:
            locked = lock_session(db, session_id, shared=True)
            if locked.status != "active":
                return "closed"
            created = insert_attendance_record(
                db,
                session_id=session_id,
                student_id=student_id,
                status_value="present",
                method="face_head_movement",
                marked_at=utc_now(),
                recognition_similarity=0.8,
                passive_real_score=1.0,
            )
            db.commit()
            return "inserted" if created else "already_marked"

    outcomes = run_concurrently(10, mark)
    with SessionLocal() as db:
        rows = db.scalar(
            select(func.count(AttendanceRecord.id)).where(
                AttendanceRecord.session_id == session_id,
                AttendanceRecord.student_id == student_id,
            )
        )
    record(
        "I",
        "10 simultaneous attendance marks for one student -> exactly 1 record",
        rows == 1 and outcomes.count("inserted") == 1,
        f"outcomes: {outcomes.count('inserted')} inserted, "
        f"{outcomes.count('already_marked')} already-marked; rows in table: {rows}.",
    )

    # 2. Closing a session while a mark is in progress.
    late_student = fixture["student_ids"][1]
    mark_has_lock = threading.Event()
    timeline: list[str] = []

    def slow_mark():
        with SessionLocal() as db:
            locked = lock_session(db, session_id, shared=True)
            mark_has_lock.set()
            timeline.append("mark: holds shared lock, writing record")
            time.sleep(1.0)
            if locked.status == "active":
                insert_attendance_record(
                    db,
                    session_id=session_id,
                    student_id=late_student,
                    status_value="present",
                    method="face_head_movement",
                    marked_at=utc_now(),
                )
            db.commit()
            timeline.append("mark: committed")

    def close():
        mark_has_lock.wait()
        with SessionLocal() as db:
            timeline.append("close: waiting for exclusive lock")
            session = lock_session(db, session_id)
            timeline.append("close: acquired lock")
            session.status = "closed"
            session.ended_at = utc_now()
            created = finalize_absent_records(db, session, finalized_at=session.ended_at)
            db.commit()
            timeline.append(f"close: committed, {created} absent")

    threads = [threading.Thread(target=slow_mark), threading.Thread(target=close)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join()

    with SessionLocal() as db:
        late_status = db.scalar(
            select(AttendanceRecord.status).where(
                AttendanceRecord.session_id == session_id,
                AttendanceRecord.student_id == late_student,
            )
        )
        total = db.scalar(
            select(func.count(AttendanceRecord.id)).where(
                AttendanceRecord.session_id == session_id
            )
        )
    ordered = timeline.index("mark: committed") < timeline.index("close: acquired lock")
    record(
        "I",
        "Closing waits for an in-progress mark (no lost or contradictory record)",
        ordered and late_status == "present" and total == STUDENT_COUNT,
        " -> ".join(timeline)
        + f". Final: student marked '{late_status}', {total}/{STUDENT_COUNT} roster records.",
    )

    # 3. A mark that arrives after close sees the session as closed.
    outcome = mark(0)
    record(
        "I",
        "A mark arriving after close is refused",
        outcome in {"closed"},
        f"mark after close returned '{outcome}'.",
    )

    # 4. Two teachers start the same class at the same instant.
    def start(_index: int):
        with SessionLocal() as db:
            db.add(
                AttendanceSession(
                    title="Concurrent start",
                    course_id=fixture["course_id"],
                    section_id=fixture["section_id"],
                    session_date=date.today(),
                    status="active",
                    include_additional_students=False,
                    started_at=utc_now(),
                )
            )
            db.commit()
            return "started"

    outcomes = run_concurrently(5, start)
    started = [o for o in outcomes if o == "started"]
    rejected = [o for o in outcomes if isinstance(o, IntegrityError)]
    record(
        "I",
        "5 simultaneous 'start session' requests -> exactly 1 active session",
        len(started) == 1 and len(rejected) == 4,
        f"{len(started)} started, {len(rejected)} rejected by "
        "ux_attendance_sessions_one_active_per_class.",
    )
    with SessionLocal() as db:
        active_id = db.scalar(
            select(AttendanceSession.id).where(
                AttendanceSession.section_id == fixture["section_id"],
                AttendanceSession.status == "active",
            )
        )
    if active_id:
        close_session_directly(active_id)

    # 5. A backup snapshot is not affected by writes that happen during it.
    snapshot_session_id = new_session(fixture)
    with snapshot_session() as snapshot:
        before = snapshot.scalar(select(func.count(AttendanceRecord.id)))

        with SessionLocal() as writer:
            for sid in fixture["student_ids"]:
                insert_attendance_record(
                    writer,
                    session_id=snapshot_session_id,
                    student_id=sid,
                    status_value="present",
                    method="manual_correction",
                    marked_at=utc_now(),
                )
            writer.commit()

        during = snapshot.scalar(select(func.count(AttendanceRecord.id)))

    with SessionLocal() as db:
        after = db.scalar(select(func.count(AttendanceRecord.id)))

    record(
        "I",
        "Backup snapshot (REPEATABLE READ) ignores writes committed during the backup",
        before == during and after == before + STUDENT_COUNT,
        f"snapshot saw {before} -> {during} records while another transaction "
        f"committed {STUDENT_COUNT}; outside the snapshot: {after}.",
    )
    close_session_directly(snapshot_session_id)


# ---------------------------------------------------------------------------
# D - Durability
# ---------------------------------------------------------------------------

def test_durability(fixture: dict[str, int]) -> None:
    heading("D - DURABILITY: committed data survives")

    settings = verify_durability_settings()
    durable = (
        settings.get("session_synchronous_commit") == "on"
        and settings.get("fsync") == "on"
        and settings.get("full_page_writes") == "on"
    )
    record(
        "D",
        "Commits are flushed to the write-ahead log on disk",
        durable,
        f"synchronous_commit={settings.get('session_synchronous_commit')}, "
        f"fsync={settings.get('fsync')}, full_page_writes={settings.get('full_page_writes')}, "
        f"wal_level={settings.get('wal_level')}.",
    )

    session_id = new_session(fixture)
    with engine.connect() as connection:
        lsn_before = connection.execute(text("SELECT pg_current_wal_lsn()")).scalar_one()

    with SessionLocal() as db:
        insert_attendance_record(
            db,
            session_id=session_id,
            student_id=fixture["student_ids"][0],
            status_value="present",
            method="manual_correction",
            marked_at=utc_now(),
        )
        db.commit()

    # Throw away every pooled connection, then read with a brand-new one.
    engine.dispose()
    with engine.connect() as connection:
        lsn_after = connection.execute(text("SELECT pg_current_wal_lsn()")).scalar_one()
        found = connection.execute(
            text("SELECT count(*) FROM attendance_records WHERE session_id = :s"),
            {"s": session_id},
        ).scalar_one()
        wal_advanced = connection.execute(
            text("SELECT pg_wal_lsn_diff(:after, :before) > 0"),
            {"after": lsn_after, "before": lsn_before},
        ).scalar_one()

    record(
        "D",
        "A committed record is in the WAL and visible to a brand-new connection",
        found == 1 and wal_advanced,
        f"WAL position moved {lsn_before} -> {lsn_after}; record found after "
        "discarding all connections.",
    )
    close_session_directly(session_id)


# ---------------------------------------------------------------------------

def main() -> int:
    print(f"{BOLD}SmartFace ACID verification{RESET}")
    print(f"{DIM}Database: {engine.url.render_as_string(hide_password=True)}{RESET}")

    install_schema()
    inventory = constraint_inventory()
    print(
        f"{DIM}Integrity rules installed: {inventory['check_constraints']} CHECK, "
        f"{inventory['foreign_keys']} FOREIGN KEY, {inventory['unique_constraints']} UNIQUE, "
        f"{inventory['partial_unique_indexes']} partial UNIQUE, "
        f"{inventory['primary_keys']} PRIMARY KEY.{RESET}"
    )

    fixture = create_fixture()
    try:
        test_atomicity(fixture)
        test_consistency(fixture)
        test_isolation(fixture)
        test_durability(fixture)
    finally:
        cleanup()
        print(f"\n{DIM}Temporary test data removed.{RESET}")

    passed = sum(1 for *_rest, ok, _e in results if ok)
    total = len(results)
    colour = GREEN if passed == total else RED
    print(f"\n{BOLD}{colour}{passed}/{total} ACID checks passed.{RESET}")
    return 0 if passed == total else 1


if __name__ == "__main__":
    raise SystemExit(main())
