"""Attendance analytics, student shortage alerts and course performance."""

from __future__ import annotations

import csv
import io
import math
import re
from collections import defaultdict
from datetime import date
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import select
from sqlalchemy.orm import Session, aliased

from app.database import get_db
from app.models import (
    AttendanceRecord,
    AttendanceSession,
    Course,
    Program,
    Section,
    Semester,
    Student,
)


router = APIRouter(
    prefix="/api/attendance-analytics",
    tags=["Attendance Analytics"],
)

ALLOWED_PAGE_SIZES = {10, 20, 50}
ALLOWED_STUDENT_STATUSES = {
    "all",
    "shortage",
    "critical",
    "warning",
    "on_track",
    "excellent",
}


def attendance_rules(threshold: float) -> dict[str, object]:
    return {
        "required_percentage": threshold,
        "condonation_floor": min(KU_CONDONATION_FLOOR, threshold),
        "absence_cancellation_days": KU_ABSENCE_CANCELLATION_DAYS,
        "source": "University of Karachi semester rules",
    }


def validate_date_range(date_from: date | None, date_to: date | None) -> None:
    if date_from and date_to and date_from > date_to:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="The start date cannot be after the end date.",
        )


def rate_value(present: int, total: int) -> float:
    return round((present / total) * 100, 1) if total else 0.0


# University of Karachi semester rules (Admissions Prospectus 2025,
# "Important Semester Rules"):
#   * minimum 75% attendance in each course to sit the terminal exam;
#   * the Dean may condone attendance from 74% down to 60%;
#   * shortage beyond that is detention, counted as failure in the course;
#   * 15 consecutive days of absence without information cancels admission.
KU_REQUIRED_ATTENDANCE = 75.0
KU_CONDONATION_FLOOR = 60.0
KU_ABSENCE_CANCELLATION_DAYS = 15

KU_STATUS_LABELS = {
    "excellent": "Eligible (excellent)",
    "on_track": "Eligible for exam",
    "warning": "Needs Dean's condonation",
    "critical": "Detained (not eligible)",
}


def analytics_status(attendance_rate: float, threshold: float) -> str:
    """Classify an attendance rate using the KU bands.

    excellent  90% and above
    on_track   meets the requirement: eligible for the terminal exam
    warning    below the requirement but condonable by the Dean (>= 60%)
    critical   below 60%: detained in the course
    """

    condonation_floor = min(KU_CONDONATION_FLOOR, threshold)

    if attendance_rate >= threshold:
        return "excellent" if attendance_rate >= 90 else "on_track"
    if attendance_rate >= condonation_floor:
        return "warning"
    return "critical"


def absence_streaks(
    events: list[tuple[date, object, str]],
) -> tuple[int, int, str | None]:
    """Return (longest, current, current_start) absence streaks in days.

    A streak is a run of consecutive absent records with no present record
    in between. Its length is counted in calendar days from the first to the
    last absent class (inclusive). The current streak is the run that is
    still open at the student's most recent class.
    """

    longest = 0
    current_start: date | None = None
    current_end: date | None = None

    for session_date, _started_at, record_status in sorted(
        events, key=lambda event: (event[0], str(event[1]))
    ):
        if record_status == "absent":
            if current_start is None:
                current_start = session_date
            current_end = session_date
            longest = max(longest, (current_end - current_start).days + 1)
        else:
            current_start = None
            current_end = None

    current = (
        (current_end - current_start).days + 1
        if current_start is not None and current_end is not None
        else 0
    )
    return (
        longest,
        current,
        current_start.isoformat() if current_start is not None else None,
    )


def sessions_needed_to_recover(
    present: int,
    total: int,
    threshold: float,
) -> int:
    """Minimum future consecutive presents required to reach the threshold."""

    if total <= 0:
        return 0

    target = threshold / 100
    current = present / total

    if current >= target:
        return 0

    if target >= 1:
        return 0

    required = ((target * total) - present) / (1 - target)
    return max(math.ceil(required), 0)


def shortage_points(attendance_rate: float, threshold: float) -> float:
    return round(max(threshold - attendance_rate, 0), 1)


def apply_session_filters(
    statement,
    *,
    session_section,
    session_program,
    session_semester,
    program_code: str | None,
    semester_number: int | None,
    section_id: int | None,
    course_id: int | None,
    date_from: date | None,
    date_to: date | None,
):
    statement = statement.where(AttendanceSession.status == "closed")

    if program_code:
        statement = statement.where(
            session_program.code == program_code.strip().upper()
        )
    if semester_number:
        statement = statement.where(
            session_semester.number == semester_number
        )
    if section_id:
        statement = statement.where(
            AttendanceSession.section_id == section_id
        )
    if course_id:
        statement = statement.where(
            AttendanceSession.course_id == course_id
        )
    if date_from:
        statement = statement.where(
            AttendanceSession.session_date >= date_from
        )
    if date_to:
        statement = statement.where(
            AttendanceSession.session_date <= date_to
        )

    return statement


def fetch_session_contexts(
    database: Session,
    *,
    program_code: str | None = None,
    semester_number: int | None = None,
    section_id: int | None = None,
    course_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
) -> list[dict[str, object]]:
    session_section = aliased(Section)
    session_program = aliased(Program)
    session_semester = aliased(Semester)

    statement = (
        select(
            AttendanceSession,
            Course,
            session_section,
            session_program,
            session_semester,
        )
        .join(Course, Course.id == AttendanceSession.course_id)
        .join(
            session_section,
            session_section.id == AttendanceSession.section_id,
        )
        .join(
            session_program,
            session_program.id == session_section.program_id,
        )
        .join(
            session_semester,
            session_semester.id == session_section.semester_id,
        )
    )

    statement = apply_session_filters(
        statement,
        session_section=session_section,
        session_program=session_program,
        session_semester=session_semester,
        program_code=program_code,
        semester_number=semester_number,
        section_id=section_id,
        course_id=course_id,
        date_from=date_from,
        date_to=date_to,
    )

    rows = database.execute(
        statement.order_by(
            AttendanceSession.session_date.desc(),
            AttendanceSession.started_at.desc(),
        )
    ).all()

    return [
        {
            "session": session,
            "course": course,
            "session_section": section,
            "session_program": program,
            "session_semester": semester,
        }
        for session, course, section, program, semester in rows
    ]


def fetch_record_rows(
    database: Session,
    *,
    program_code: str | None = None,
    semester_number: int | None = None,
    section_id: int | None = None,
    course_id: int | None = None,
    date_from: date | None = None,
    date_to: date | None = None,
    student_id: int | None = None,
) -> list[dict[str, object]]:
    session_section = aliased(Section)
    session_program = aliased(Program)
    session_semester = aliased(Semester)

    student_section = aliased(Section)
    student_program = aliased(Program)
    student_semester = aliased(Semester)

    statement = (
        select(
            AttendanceRecord,
            AttendanceSession,
            Student,
            Course,
            session_section,
            session_program,
            session_semester,
            student_section,
            student_program,
            student_semester,
        )
        .join(
            AttendanceSession,
            AttendanceSession.id == AttendanceRecord.session_id,
        )
        .join(Student, Student.id == AttendanceRecord.student_id)
        .join(Course, Course.id == AttendanceSession.course_id)
        .join(
            session_section,
            session_section.id == AttendanceSession.section_id,
        )
        .join(
            session_program,
            session_program.id == session_section.program_id,
        )
        .join(
            session_semester,
            session_semester.id == session_section.semester_id,
        )
        .join(
            student_section,
            student_section.id == Student.section_id,
        )
        .join(
            student_program,
            student_program.id == student_section.program_id,
        )
        .join(
            student_semester,
            student_semester.id == student_section.semester_id,
        )
        .where(
            AttendanceRecord.status.in_(["present", "absent"]),
        )
    )

    statement = apply_session_filters(
        statement,
        session_section=session_section,
        session_program=session_program,
        session_semester=session_semester,
        program_code=program_code,
        semester_number=semester_number,
        section_id=section_id,
        course_id=course_id,
        date_from=date_from,
        date_to=date_to,
    )

    if student_id:
        statement = statement.where(Student.id == student_id)

    rows = database.execute(
        statement.order_by(
            AttendanceSession.session_date.desc(),
            AttendanceSession.started_at.desc(),
        )
    ).all()

    return [
        {
            "record": record,
            "session": session,
            "student": student,
            "course": course,
            "session_section": session_section_value,
            "session_program": session_program_value,
            "session_semester": session_semester_value,
            "student_section": student_section_value,
            "student_program": student_program_value,
            "student_semester": student_semester_value,
        }
        for (
            record,
            session,
            student,
            course,
            session_section_value,
            session_program_value,
            session_semester_value,
            student_section_value,
            student_program_value,
            student_semester_value,
        ) in rows
    ]


def aggregate_students(
    rows: list[dict[str, object]],
    threshold: float,
) -> list[dict[str, object]]:
    students: dict[int, dict[str, object]] = {}

    for item in rows:
        student = item["student"]
        record = item["record"]
        session = item["session"]

        aggregate = students.setdefault(
            student.id,
            {
                "student_id": student.id,
                "full_name": student.full_name,
                "seat_number": student.seat_number,
                "email": student.email,
                "program_code": item["student_program"].code,
                "semester_number": item["student_semester"].number,
                "section_name": item["student_section"].name,
                "present_sessions": 0,
                "absent_sessions": 0,
                "total_sessions": 0,
                "first_session_date": session.session_date,
                "last_session_date": session.session_date,
                "_events": [],
                "_courses": {},
            },
        )

        aggregate["total_sessions"] += 1
        if record.status == "present":
            aggregate["present_sessions"] += 1
        else:
            aggregate["absent_sessions"] += 1

        aggregate["_events"].append(
            (session.session_date, session.started_at, record.status)
        )
        course_counts = aggregate["_courses"].setdefault(
            item["course"].id, [0, 0]
        )
        course_counts[1] += 1
        if record.status == "present":
            course_counts[0] += 1

        if session.session_date < aggregate["first_session_date"]:
            aggregate["first_session_date"] = session.session_date
        if session.session_date > aggregate["last_session_date"]:
            aggregate["last_session_date"] = session.session_date

    output: list[dict[str, object]] = []

    for aggregate in students.values():
        attendance_rate = rate_value(
            int(aggregate["present_sessions"]),
            int(aggregate["total_sessions"]),
        )
        aggregate["attendance_rate"] = attendance_rate
        aggregate["analytics_status"] = analytics_status(
            attendance_rate,
            threshold,
        )
        aggregate["shortage_points"] = shortage_points(
            attendance_rate,
            threshold,
        )
        aggregate["sessions_needed_to_recover"] = sessions_needed_to_recover(
            int(aggregate["present_sessions"]),
            int(aggregate["total_sessions"]),
            threshold,
        )
        # KU requires the minimum attendance in *each* course.
        course_statuses = [
            analytics_status(rate_value(present, total), threshold)
            for present, total in aggregate.pop("_courses").values()
        ]
        aggregate["courses_total"] = len(course_statuses)
        aggregate["courses_condonable"] = course_statuses.count("warning")
        aggregate["courses_detained"] = course_statuses.count("critical")

        longest, current, current_start = absence_streaks(
            aggregate.pop("_events")
        )
        aggregate["longest_absence_streak_days"] = longest
        aggregate["current_absence_streak_days"] = current
        aggregate["current_absence_streak_start"] = current_start
        aggregate["long_absence_alert"] = (
            longest >= KU_ABSENCE_CANCELLATION_DAYS
        )

        aggregate["first_session_date"] = aggregate[
            "first_session_date"
        ].isoformat()
        aggregate["last_session_date"] = aggregate[
            "last_session_date"
        ].isoformat()
        output.append(aggregate)

    return output


def aggregate_courses(
    rows: list[dict[str, object]],
    threshold: float,
) -> list[dict[str, object]]:
    courses: dict[tuple[int, int], dict[str, object]] = {}

    for item in rows:
        course = item["course"]
        session = item["session"]
        record = item["record"]
        section = item["session_section"]
        program = item["session_program"]
        semester = item["session_semester"]

        key = (course.id, section.id)
        aggregate = courses.setdefault(
            key,
            {
                "course_id": course.id,
                "course_code": course.code,
                "course_name": course.name,
                "program_code": program.code,
                "semester_number": semester.number,
                "section_id": section.id,
                "section_name": section.name,
                "session_ids": set(),
                "student_totals": defaultdict(
                    lambda: {"present": 0, "total": 0}
                ),
                "present_records": 0,
                "absent_records": 0,
                "total_records": 0,
                "last_session_date": session.session_date,
            },
        )

        aggregate["session_ids"].add(session.id)
        aggregate["total_records"] += 1

        student_stats = aggregate["student_totals"][item["student"].id]
        student_stats["total"] += 1

        if record.status == "present":
            aggregate["present_records"] += 1
            student_stats["present"] += 1
        else:
            aggregate["absent_records"] += 1

        if session.session_date > aggregate["last_session_date"]:
            aggregate["last_session_date"] = session.session_date

    output: list[dict[str, object]] = []

    for aggregate in courses.values():
        attendance_rate = rate_value(
            int(aggregate["present_records"]),
            int(aggregate["total_records"]),
        )
        at_risk_students = 0

        for student_stats in aggregate["student_totals"].values():
            student_rate = rate_value(
                int(student_stats["present"]),
                int(student_stats["total"]),
            )
            if student_rate < threshold:
                at_risk_students += 1

        output.append(
            {
                "course_id": aggregate["course_id"],
                "course_code": aggregate["course_code"],
                "course_name": aggregate["course_name"],
                "program_code": aggregate["program_code"],
                "semester_number": aggregate["semester_number"],
                "section_id": aggregate["section_id"],
                "section_name": aggregate["section_name"],
                "total_sessions": len(aggregate["session_ids"]),
                "total_students": len(aggregate["student_totals"]),
                "present_records": aggregate["present_records"],
                "absent_records": aggregate["absent_records"],
                "total_records": aggregate["total_records"],
                "attendance_rate": attendance_rate,
                "analytics_status": analytics_status(
                    attendance_rate,
                    threshold,
                ),
                "at_risk_students": at_risk_students,
                "last_session_date": aggregate[
                    "last_session_date"
                ].isoformat(),
            }
        )

    return sorted(
        output,
        key=lambda item: (
            float(item["attendance_rate"]),
            str(item["course_code"]),
            str(item["section_name"]),
        ),
    )


@router.get("/filters")
def get_analytics_filters(database: Session = Depends(get_db)):
    contexts = fetch_session_contexts(database)

    programs: dict[int, dict[str, object]] = {}
    semesters: dict[int, dict[str, object]] = {}
    sections: dict[int, dict[str, object]] = {}
    courses: dict[int, dict[str, object]] = {}

    for item in contexts:
        program = item["session_program"]
        semester = item["session_semester"]
        section = item["session_section"]
        course = item["course"]

        programs[program.id] = {
            "id": program.id,
            "code": program.code,
            "name": program.name,
        }
        semesters[semester.id] = {
            "id": semester.id,
            "number": semester.number,
        }
        sections[section.id] = {
            "id": section.id,
            "name": section.name,
            "program_code": program.code,
            "semester_number": semester.number,
        }

        course_item = courses.setdefault(
            course.id,
            {
                "id": course.id,
                "code": course.code,
                "name": course.name,
                "program_codes": set(),
                "semester_numbers": set(),
                "section_ids": set(),
            },
        )
        course_item["program_codes"].add(program.code)
        course_item["semester_numbers"].add(semester.number)
        course_item["section_ids"].add(section.id)

    serialized_courses = []
    for item in courses.values():
        serialized_courses.append(
            {
                **item,
                "program_codes": sorted(item["program_codes"]),
                "semester_numbers": sorted(item["semester_numbers"]),
                "section_ids": sorted(item["section_ids"]),
            }
        )

    return {
        "programs": sorted(
            programs.values(),
            key=lambda item: str(item["code"]),
        ),
        "semesters": sorted(
            semesters.values(),
            key=lambda item: int(item["number"]),
        ),
        "sections": sorted(
            sections.values(),
            key=lambda item: (
                str(item["program_code"]),
                int(item["semester_number"]),
                str(item["name"]),
            ),
        ),
        "courses": sorted(
            serialized_courses,
            key=lambda item: str(item["code"]),
        ),
    }


@router.get("/overview")
def get_analytics_overview(
    program_code: str | None = Query(default=None, max_length=10),
    semester_number: int | None = Query(default=None, ge=1, le=8),
    section_id: int | None = Query(default=None, gt=0),
    course_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    threshold: float = Query(default=75, ge=1, le=99),
    database: Session = Depends(get_db),
):
    validate_date_range(date_from, date_to)

    common = {
        "program_code": program_code,
        "semester_number": semester_number,
        "section_id": section_id,
        "course_id": course_id,
        "date_from": date_from,
        "date_to": date_to,
    }

    contexts = fetch_session_contexts(database, **common)
    rows = fetch_record_rows(database, **common)
    students = aggregate_students(rows, threshold)

    present_records = sum(
        1 for item in rows if item["record"].status == "present"
    )
    absent_records = sum(
        1 for item in rows if item["record"].status == "absent"
    )
    total_records = present_records + absent_records

    session_ids_with_records = {
        int(item["session"].id)
        for item in rows
    }
    unfinalized_sessions = sum(
        1
        for item in contexts
        if int(item["session"].id) not in session_ids_with_records
    )

    trend_map: dict[date, dict[str, int]] = defaultdict(
        lambda: {"present": 0, "absent": 0}
    )
    program_map: dict[str, dict[str, int]] = defaultdict(
        lambda: {"present": 0, "absent": 0}
    )

    recent_sessions: dict[int, dict[str, object]] = {}

    for item in rows:
        record = item["record"]
        session = item["session"]
        program = item["session_program"]
        course = item["course"]
        section = item["session_section"]

        trend_map[session.session_date][record.status] += 1
        program_map[program.code][record.status] += 1

        session_item = recent_sessions.setdefault(
            session.id,
            {
                "id": session.id,
                "title": session.title,
                "session_date": session.session_date,
                "course_code": course.code,
                "course_name": course.name,
                "program_code": program.code,
                "semester_number": item["session_semester"].number,
                "section_name": section.name,
                "present": 0,
                "absent": 0,
            },
        )
        session_item[record.status] += 1

    trend = []
    for trend_date in sorted(trend_map.keys())[-14:]:
        values = trend_map[trend_date]
        total = values["present"] + values["absent"]
        trend.append(
            {
                "date": trend_date.isoformat(),
                "label": trend_date.strftime("%d %b"),
                "present": values["present"],
                "absent": values["absent"],
                "total": total,
                "attendance_rate": rate_value(
                    values["present"],
                    total,
                ),
            }
        )

    program_breakdown = []
    for code, values in sorted(program_map.items()):
        total = values["present"] + values["absent"]
        program_breakdown.append(
            {
                "program_code": code,
                "present": values["present"],
                "absent": values["absent"],
                "total": total,
                "attendance_rate": rate_value(
                    values["present"],
                    total,
                ),
            }
        )

    risk_distribution = {
        "excellent": 0,
        "on_track": 0,
        "warning": 0,
        "critical": 0,
    }
    for student in students:
        risk_distribution[student["analytics_status"]] += 1

    recent_session_items = []
    for item in recent_sessions.values():
        total = item["present"] + item["absent"]
        recent_session_items.append(
            {
                **item,
                "session_date": item["session_date"].isoformat(),
                "attendance_rate": rate_value(
                    item["present"],
                    total,
                ),
            }
        )

    recent_session_items.sort(
        key=lambda item: (
            item["session_date"],
            int(item["id"]),
        ),
        reverse=True,
    )

    shortage_students = sum(
        1 for item in students
        if float(item["attendance_rate"]) < threshold
    )

    return {
        "threshold": threshold,
        "rules": attendance_rules(threshold),
        "summary": {
            "closed_sessions": len(contexts),
            "sessions_with_records": len(session_ids_with_records),
            "unfinalized_sessions": unfinalized_sessions,
            "students_with_records": len(students),
            "present_records": present_records,
            "absent_records": absent_records,
            "total_records": total_records,
            "attendance_rate": rate_value(
                present_records,
                total_records,
            ),
            "shortage_students": shortage_students,
            "on_track_students": len(students) - shortage_students,
            "long_absence_students": sum(
                1 for item in students if item["long_absence_alert"]
            ),
            "students_detained_in_a_course": sum(
                1 for item in students if item["courses_detained"] > 0
            ),
        },
        "trend": trend,
        "program_breakdown": program_breakdown,
        "risk_distribution": risk_distribution,
        "recent_sessions": recent_session_items[:6],
    }


@router.get("/courses")
def get_course_analytics(
    program_code: str | None = Query(default=None, max_length=10),
    semester_number: int | None = Query(default=None, ge=1, le=8),
    section_id: int | None = Query(default=None, gt=0),
    course_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    threshold: float = Query(default=75, ge=1, le=99),
    database: Session = Depends(get_db),
):
    validate_date_range(date_from, date_to)

    rows = fetch_record_rows(
        database,
        program_code=program_code,
        semester_number=semester_number,
        section_id=section_id,
        course_id=course_id,
        date_from=date_from,
        date_to=date_to,
    )

    items = aggregate_courses(rows, threshold)

    return {
        "threshold": threshold,
        "total": len(items),
        "items": items,
    }


@router.get("/students")
def get_student_analytics(
    search: str | None = Query(default=None, max_length=100),
    analytics_status_filter: Literal[
        "all",
        "shortage",
        "critical",
        "warning",
        "on_track",
        "excellent",
        "long_absence",
    ] = Query(default="all", alias="status"),
    program_code: str | None = Query(default=None, max_length=10),
    semester_number: int | None = Query(default=None, ge=1, le=8),
    section_id: int | None = Query(default=None, gt=0),
    course_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    threshold: float = Query(default=75, ge=1, le=99),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10),
    database: Session = Depends(get_db),
):
    validate_date_range(date_from, date_to)

    if page_size not in ALLOWED_PAGE_SIZES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Page size must be 10, 20 or 50.",
        )

    rows = fetch_record_rows(
        database,
        program_code=program_code,
        semester_number=semester_number,
        section_id=section_id,
        course_id=course_id,
        date_from=date_from,
        date_to=date_to,
    )
    items = aggregate_students(rows, threshold)

    if search and search.strip():
        search_value = search.strip().lower()
        items = [
            item
            for item in items
            if search_value in str(item["full_name"]).lower()
            or search_value in str(item["seat_number"]).lower()
        ]

    if analytics_status_filter == "shortage":
        items = [
            item
            for item in items
            if float(item["attendance_rate"]) < threshold
        ]
    elif analytics_status_filter == "long_absence":
        items = [item for item in items if item["long_absence_alert"]]
    elif analytics_status_filter != "all":
        items = [
            item
            for item in items
            if item["analytics_status"] == analytics_status_filter
        ]

    items.sort(
        key=lambda item: (
            float(item["attendance_rate"]),
            str(item["seat_number"]),
        )
    )

    total = len(items)
    total_pages = max((total + page_size - 1) // page_size, 1)
    safe_page = min(page, total_pages)
    start = (safe_page - 1) * page_size

    return {
        "threshold": threshold,
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "summary": {
            "shortage_students": sum(
                1 for item in items
                if float(item["attendance_rate"]) < threshold
            ),
            "critical_students": sum(
                1 for item in items
                if item["analytics_status"] == "critical"
            ),
            "warning_students": sum(
                1 for item in items
                if item["analytics_status"] == "warning"
            ),
            "long_absence_students": sum(
                1 for item in items if item["long_absence_alert"]
            ),
        },
        "items": items[start : start + page_size],
    }


@router.get("/students/{student_id}")
def get_student_analytics_detail(
    student_id: int,
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    threshold: float = Query(default=75, ge=1, le=99),
    database: Session = Depends(get_db),
):
    validate_date_range(date_from, date_to)

    student_section = aliased(Section)
    student_program = aliased(Program)
    student_semester = aliased(Semester)

    context = database.execute(
        select(
            Student,
            student_section,
            student_program,
            student_semester,
        )
        .join(
            student_section,
            student_section.id == Student.section_id,
        )
        .join(
            student_program,
            student_program.id == student_section.program_id,
        )
        .join(
            student_semester,
            student_semester.id == student_section.semester_id,
        )
        .where(Student.id == student_id)
    ).one_or_none()

    if context is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Student was not found.",
        )

    student, section, program, semester = context

    rows = fetch_record_rows(
        database,
        date_from=date_from,
        date_to=date_to,
        student_id=student_id,
    )

    overall_items = aggregate_students(rows, threshold)
    overall = (
        overall_items[0]
        if overall_items
        else {
            "student_id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "email": student.email,
            "program_code": program.code,
            "semester_number": semester.number,
            "section_name": section.name,
            "present_sessions": 0,
            "absent_sessions": 0,
            "total_sessions": 0,
            "attendance_rate": 0.0,
            "analytics_status": "critical",
            "shortage_points": threshold,
            "sessions_needed_to_recover": 0,
            "first_session_date": None,
            "last_session_date": None,
            "courses_total": 0,
            "courses_condonable": 0,
            "courses_detained": 0,
            "longest_absence_streak_days": 0,
            "current_absence_streak_days": 0,
            "current_absence_streak_start": None,
            "long_absence_alert": False,
        }
    )

    course_map: dict[tuple[int, int], dict[str, object]] = {}

    for item in rows:
        course = item["course"]
        session_section = item["session_section"]
        session = item["session"]
        record = item["record"]

        key = (course.id, session_section.id)
        aggregate = course_map.setdefault(
            key,
            {
                "course_id": course.id,
                "course_code": course.code,
                "course_name": course.name,
                "program_code": item["session_program"].code,
                "semester_number": item["session_semester"].number,
                "section_name": session_section.name,
                "present_sessions": 0,
                "absent_sessions": 0,
                "total_sessions": 0,
                "last_session_date": session.session_date,
            },
        )
        aggregate["total_sessions"] += 1
        if record.status == "present":
            aggregate["present_sessions"] += 1
        else:
            aggregate["absent_sessions"] += 1
        if session.session_date > aggregate["last_session_date"]:
            aggregate["last_session_date"] = session.session_date

    course_breakdown = []
    for aggregate in course_map.values():
        attendance_rate = rate_value(
            int(aggregate["present_sessions"]),
            int(aggregate["total_sessions"]),
        )
        course_breakdown.append(
            {
                **aggregate,
                "attendance_rate": attendance_rate,
                "analytics_status": analytics_status(
                    attendance_rate,
                    threshold,
                ),
                "shortage_points": shortage_points(
                    attendance_rate,
                    threshold,
                ),
                "sessions_needed_to_recover": sessions_needed_to_recover(
                    int(aggregate["present_sessions"]),
                    int(aggregate["total_sessions"]),
                    threshold,
                ),
                "last_session_date": aggregate[
                    "last_session_date"
                ].isoformat(),
            }
        )

    course_breakdown.sort(
        key=lambda item: (
            float(item["attendance_rate"]),
            str(item["course_code"]),
        )
    )

    recent_records = []
    for item in rows[:20]:
        recent_records.append(
            {
                "record_id": item["record"].id,
                "session_id": item["session"].id,
                "session_title": item["session"].title,
                "session_date": item["session"].session_date.isoformat(),
                "course_code": item["course"].code,
                "course_name": item["course"].name,
                "section_name": item["session_section"].name,
                "status": item["record"].status,
                "method": item["record"].method,
                "marked_at": item["record"].marked_at.isoformat(),
                "recognition_similarity": item[
                    "record"
                ].recognition_similarity,
                "passive_real_score": item[
                    "record"
                ].passive_real_score,
            }
        )

    return {
        "threshold": threshold,
        "rules": attendance_rules(threshold),
        "student": {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "email": student.email,
            "program_code": program.code,
            "semester_number": semester.number,
            "section_name": section.name,
            "status": student.status,
            "face_status": student.face_status,
        },
        "overall": overall,
        "course_breakdown": course_breakdown,
        "recent_records": recent_records,
    }


@router.get("/shortage/export.csv")
def export_shortage_students(
    program_code: str | None = Query(default=None, max_length=10),
    semester_number: int | None = Query(default=None, ge=1, le=8),
    section_id: int | None = Query(default=None, gt=0),
    course_id: int | None = Query(default=None, gt=0),
    date_from: date | None = Query(default=None),
    date_to: date | None = Query(default=None),
    threshold: float = Query(default=75, ge=1, le=99),
    database: Session = Depends(get_db),
):
    validate_date_range(date_from, date_to)

    rows = fetch_record_rows(
        database,
        program_code=program_code,
        semester_number=semester_number,
        section_id=section_id,
        course_id=course_id,
        date_from=date_from,
        date_to=date_to,
    )
    students = [
        item
        for item in aggregate_students(rows, threshold)
        if float(item["attendance_rate"]) < threshold
    ]
    students.sort(
        key=lambda item: (
            float(item["attendance_rate"]),
            str(item["seat_number"]),
        )
    )

    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(
        [
            "Student Name",
            "Seat Number",
            "Program",
            "Semester",
            "Section",
            "Present Sessions",
            "Absent Sessions",
            "Total Sessions",
            "Attendance Percentage",
            "Required Percentage",
            "Shortage Percentage Points",
            "Consecutive Presents Needed",
            "KU Status",
            "Courses Needing Condonation",
            "Courses Detained",
            "Longest Absence (days)",
        ]
    )

    for item in students:
        writer.writerow(
            [
                item["full_name"],
                item["seat_number"],
                item["program_code"],
                item["semester_number"],
                item["section_name"],
                item["present_sessions"],
                item["absent_sessions"],
                item["total_sessions"],
                item["attendance_rate"],
                threshold,
                item["shortage_points"],
                item["sessions_needed_to_recover"],
                KU_STATUS_LABELS[item["analytics_status"]],
                item["courses_condonable"],
                item["courses_detained"],
                item["longest_absence_streak_days"],
            ]
        )

    filename_threshold = str(threshold).replace(".", "-")
    filename = f"attendance-shortage-below-{filename_threshold}-percent.csv"
    content = "\ufeff" + output.getvalue()

    return Response(
        content=content,
        media_type="text/csv; charset=utf-8",
        headers={
            "Content-Disposition": f'attachment; filename="{filename}"'
        },
    )
