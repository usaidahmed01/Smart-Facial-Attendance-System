"""Request IDs, friendly database errors and safe fallback errors.

Because every request runs in one transaction (``app.database.get_db``), any
database error raised here has already caused a full ROLLBACK: the user sees
a clear message and the database keeps its previous consistent state.
"""

from __future__ import annotations

import logging
import traceback
from uuid import uuid4

from fastapi import FastAPI, Request, status
from fastapi.responses import JSONResponse
from sqlalchemy.exc import DBAPIError, IntegrityError, OperationalError


logger = logging.getLogger("smartface.errors")

# PostgreSQL SQLSTATE codes (https://www.postgresql.org/docs/current/errcodes-appendix.html)
UNIQUE_VIOLATION = "23505"
FOREIGN_KEY_VIOLATION = "23503"
CHECK_VIOLATION = "23514"
NOT_NULL_VIOLATION = "23502"
SERIALIZATION_FAILURE = "40001"
DEADLOCK_DETECTED = "40P01"
LOCK_NOT_AVAILABLE = "55P03"
QUERY_CANCELED = "57014"

# Friendly messages for named SmartFace constraints.
CONSTRAINT_MESSAGES: dict[str, str] = {
    "uq_attendance_session_student": "Attendance is already recorded for this student in this session.",
    "ux_attendance_sessions_one_active_per_class": "An attendance session is already running for this course and section. Close it before starting another.",
    "ux_academic_terms_single_active": "Another academic term was activated at the same moment. Refresh and try again.",
    "uq_academic_term": "This academic term already exists.",
    "uq_program_semester_section": "This section already exists for the selected program and semester.",
    "uq_student_course_enrollment": "This course is already assigned to the student.",
    "uq_face_profile_sample_number": "Another face sample was saved at the same moment. Please capture again.",
    "uq_app_users_email": "An account with this email address already exists.",
    "uq_curriculum_course": "This course is already part of the curriculum.",
    "students_seat_number_key": "A student with this seat number already exists.",
    "face_profiles_student_id_key": "This student already has a face profile.",
    "ck_students_seat_number_format": "Seat number must be B followed by 11 digits, for example B23110006177.",
    "ck_students_email_format": "Enter a valid email address in lowercase.",
    "ck_students_status": "Student status must be active or inactive.",
    "ck_attendance_records_status": "Attendance status must be present or absent.",
    "ck_attendance_sessions_closed_has_end_time": "A session can only be closed with an end time.",
    "ck_attendance_corrections_status_changes": "The corrected status must be different from the current status.",
    "ck_app_users_role": "Account role must be teacher or viewer.",
    "ck_app_users_email_format": "Enter a valid email address.",
    "ck_system_settings_threshold_range": "The attendance threshold must be between 1% and 99%.",
    "ck_system_settings_retention_range": "Backup retention must be between 1 and 50 backups.",
    "ck_recognition_settings_threshold_range": "The recognition threshold must be between 0 and 1.",
}


def _sqlstate(exc: DBAPIError) -> str | None:
    original = getattr(exc, "orig", None)
    return getattr(original, "sqlstate", None) or getattr(original, "pgcode", None)


def _constraint_name(exc: DBAPIError) -> str | None:
    original = getattr(exc, "orig", None)
    diag = getattr(original, "diag", None)
    return getattr(diag, "constraint_name", None)


def _json_error(
    request: Request,
    status_code: int,
    detail: str,
    *,
    code: str,
) -> JSONResponse:
    request_id = getattr(request.state, "request_id", None)
    return JSONResponse(
        status_code=status_code,
        content={"detail": detail, "code": code, "request_id": request_id},
        headers={"X-Request-ID": request_id} if request_id else None,
    )


async def integrity_error_handler(request: Request, exc: IntegrityError):
    """Turn a violated database rule into a clear 409/422 response."""

    sqlstate = _sqlstate(exc)
    constraint = _constraint_name(exc) or ""
    message = CONSTRAINT_MESSAGES.get(constraint)

    logger.info("Integrity rule %s blocked a write (%s).", constraint, sqlstate)

    if sqlstate == UNIQUE_VIOLATION:
        return _json_error(
            request,
            status.HTTP_409_CONFLICT,
            message or "This record already exists.",
            code="duplicate",
        )

    if sqlstate == FOREIGN_KEY_VIOLATION:
        return _json_error(
            request,
            status.HTTP_409_CONFLICT,
            message
            or "This record is linked to other data and cannot be changed or removed.",
            code="linked_record",
        )

    return _json_error(
        request,
        status.HTTP_422_UNPROCESSABLE_ENTITY,
        message or "The submitted data does not satisfy SmartFace's data rules.",
        code="invalid_data",
    )


async def operational_error_handler(request: Request, exc: OperationalError):
    sqlstate = _sqlstate(exc)

    if sqlstate in {SERIALIZATION_FAILURE, DEADLOCK_DETECTED, LOCK_NOT_AVAILABLE, QUERY_CANCELED}:
        return _json_error(
            request,
            status.HTTP_409_CONFLICT,
            "Another user was updating the same record. Nothing was saved - please try again.",
            code="busy",
        )

    logger.error("Database unavailable: %s", exc)
    return _json_error(
        request,
        status.HTTP_503_SERVICE_UNAVAILABLE,
        "SmartFace cannot reach its database right now. Please try again in a moment.",
        code="database_unavailable",
    )


async def database_error_handler(request: Request, exc: DBAPIError):
    sqlstate = _sqlstate(exc)

    if sqlstate in {SERIALIZATION_FAILURE, DEADLOCK_DETECTED, LOCK_NOT_AVAILABLE, QUERY_CANCELED}:
        return await operational_error_handler(request, exc)  # type: ignore[arg-type]

    if sqlstate and sqlstate.startswith("23"):
        return await integrity_error_handler(request, exc)  # type: ignore[arg-type]

    traceback.print_exc()
    return _json_error(
        request,
        status.HTTP_500_INTERNAL_SERVER_ERROR,
        "The change could not be saved. Nothing was modified - please try again.",
        code="database_error",
    )


def register_error_handlers(app: FastAPI) -> None:
    app.add_exception_handler(IntegrityError, integrity_error_handler)
    app.add_exception_handler(OperationalError, operational_error_handler)
    app.add_exception_handler(DBAPIError, database_error_handler)


async def request_context_middleware(request: Request, call_next):
    """Attach a request ID and safely handle unexpected server failures."""

    request_id = uuid4().hex[:12]
    request.state.request_id = request_id

    try:
        response = await call_next(request)
    except Exception:
        traceback.print_exc()

        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "detail": (
                    "Something went wrong and nothing was saved. "
                    "Please try again. If it keeps happening, share "
                    f"reference {request_id} with your administrator."
                ),
                "request_id": request_id,
            },
            headers={
                "X-Request-ID": request_id,
            },
        )

    response.headers["X-Request-ID"] = request_id
    return response
