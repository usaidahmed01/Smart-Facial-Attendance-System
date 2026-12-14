"""SmartFace FastAPI application entry point."""

from __future__ import annotations

import logging
import os
from contextlib import asynccontextmanager

from fastapi import Depends, FastAPI, HTTPException, Query, status
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.attendance import router as attendance_router
from app.attendance_analytics import router as attendance_analytics_router
from app.attendance_reports import router as attendance_reports_router
from app.auth import router as auth_router
from app.auth_security import enforce_authentication
from app.database import get_db
from app.diagnostics import router as diagnostics_router
from app.enrollments import router as enrollments_router
from app.error_handling import register_error_handlers, request_context_middleware
from app.face_enrollment import router as face_enrollment_router
from app.face_recognition import router as face_recognition_router
from app.liveness import router as liveness_router
from app.models import (
    AcademicTerm,
    Course,
    CurriculumCourse,
    Program,
    Section,
    Semester,
)
from app.recognition_calibration import router as recognition_calibration_router
from app.schema import install_schema
from app.students import router as students_router
from app.system_management import router as system_management_router


logging.basicConfig(level=logging.INFO, format="%(levelname)s:     %(name)s - %(message)s")
logger = logging.getLogger("smartface")

APP_VERSION = "0.3.0"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Install/upgrade the schema and seed reference data before serving."""

    report = install_schema()
    for key, values in report.items():
        if values:
            logger.info("Schema %s: %s", key.replace("_", " "), ", ".join(values))
    logger.info("Database schema verified and reference data ready.")
    yield


def frontend_origins() -> list[str]:
    configured = os.getenv(
        "SMARTFACE_FRONTEND_ORIGINS",
        "http://localhost:3000,http://127.0.0.1:3000",
    )
    return [origin.strip().rstrip("/") for origin in configured.split(",") if origin.strip()]


app = FastAPI(
    title="SmartFace API",
    description="Backend API for the SmartFace facial attendance system.",
    version=APP_VERSION,
    lifespan=lifespan,
)

register_error_handlers(app)

app.middleware("http")(enforce_authentication)
app.middleware("http")(request_context_middleware)

app.add_middleware(
    CORSMiddleware,
    allow_origins=frontend_origins(),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["X-Request-ID"],
)

app.include_router(students_router)
app.include_router(enrollments_router)
app.include_router(face_enrollment_router)
app.include_router(face_recognition_router)
app.include_router(liveness_router)
app.include_router(attendance_router)
app.include_router(attendance_reports_router)
app.include_router(attendance_analytics_router)
app.include_router(auth_router)
app.include_router(recognition_calibration_router)
app.include_router(system_management_router)
app.include_router(diagnostics_router)


class SectionCreate(BaseModel):
    """Data required to create a university section."""

    program_code: str = Field(min_length=2, max_length=10)
    semester_number: int = Field(ge=1, le=8)
    name: str = Field(min_length=1, max_length=20)


@app.get("/")
def root():
    return {
        "application": "SmartFace API",
        "version": APP_VERSION,
        "status": "running",
    }


@app.get("/api/health")
def health_check():
    return {
        "status": "online",
        "service": "SmartFace API",
        "version": APP_VERSION,
        "database": "configured",
    }


@app.get("/api/academic/summary")
def academic_summary(
    database: Session = Depends(get_db),
):
    active_term = database.scalar(
        select(AcademicTerm).where(
            AcademicTerm.is_active.is_(True)
        )
    )

    return {
        "programs": database.scalar(
            select(func.count(Program.id))
        ) or 0,
        "semesters": database.scalar(
            select(func.count(Semester.id))
        ) or 0,
        "courses": database.scalar(
            select(func.count(Course.id))
        ) or 0,
        "curriculum_entries": database.scalar(
            select(func.count(CurriculumCourse.id))
        ) or 0,
        "sections": database.scalar(
            select(func.count(Section.id))
        ) or 0,
        "active_term": (
            {
                "id": active_term.id,
                "name": active_term.name,
                "year": active_term.year,
                "term_number": active_term.term_number,
            }
            if active_term
            else None
        ),
    }


@app.get("/api/programs")
def get_programs(
    database: Session = Depends(get_db),
):
    programs = database.scalars(
        select(Program).order_by(Program.code)
    ).all()

    return [
        {
            "id": program.id,
            "code": program.code,
            "name": program.name,
        }
        for program in programs
    ]


@app.get("/api/semesters")
def get_semesters(
    database: Session = Depends(get_db),
):
    semesters = database.scalars(
        select(Semester).order_by(Semester.number)
    ).all()

    return [
        {
            "id": semester.id,
            "number": semester.number,
            "label": f"Semester {semester.number}",
        }
        for semester in semesters
    ]


@app.get("/api/courses")
def get_courses(
    program_code: str = Query(min_length=2, max_length=10),
    semester_number: int = Query(ge=1, le=8),
    database: Session = Depends(get_db),
):
    normalized_program = program_code.strip().upper()

    statement = (
        select(Course)
        .join(
            CurriculumCourse,
            CurriculumCourse.course_id == Course.id,
        )
        .join(
            Program,
            Program.id == CurriculumCourse.program_id,
        )
        .join(
            Semester,
            Semester.id == CurriculumCourse.semester_id,
        )
        .where(
            Program.code == normalized_program,
            Semester.number == semester_number,
        )
        .order_by(Course.code)
    )

    courses = database.scalars(statement).all()

    return [
        {
            "id": course.id,
            "code": course.code,
            "name": course.name,
            "is_provisional": course.is_provisional,
        }
        for course in courses
    ]


@app.get("/api/sections")
def get_sections(
    program_code: str | None = None,
    semester_number: int | None = Query(
        default=None,
        ge=1,
        le=8,
    ),
    database: Session = Depends(get_db),
):
    statement = (
        select(
            Section,
            Program.code,
            Semester.number,
        )
        .join(
            Program,
            Program.id == Section.program_id,
        )
        .join(
            Semester,
            Semester.id == Section.semester_id,
        )
        .order_by(
            Program.code,
            Semester.number,
            Section.name,
        )
    )

    if program_code:
        statement = statement.where(
            Program.code == program_code.strip().upper()
        )

    if semester_number:
        statement = statement.where(
            Semester.number == semester_number
        )

    rows = database.execute(statement).all()

    return [
        {
            "id": section.id,
            "name": section.name,
            "program_code": code,
            "semester_number": number,
            "is_active": section.is_active,
        }
        for section, code, number in rows
    ]


@app.post(
    "/api/sections",
    status_code=status.HTTP_201_CREATED,
)
def create_section(
    payload: SectionCreate,
    database: Session = Depends(get_db),
):
    program_code = payload.program_code.strip().upper()
    section_name = payload.name.strip().upper()

    program = database.scalar(
        select(Program).where(
            Program.code == program_code
        )
    )

    if program is None:
        raise HTTPException(
            status_code=404,
            detail="Selected program was not found.",
        )

    semester = database.scalar(
        select(Semester).where(
            Semester.number == payload.semester_number
        )
    )

    if semester is None:
        raise HTTPException(
            status_code=404,
            detail="Selected semester was not found.",
        )

    existing_section = database.scalar(
        select(Section).where(
            Section.program_id == program.id,
            Section.semester_id == semester.id,
            Section.name == section_name,
        )
    )

    if existing_section:
        raise HTTPException(
            status_code=409,
            detail="This section already exists.",
        )

    section = Section(
        name=section_name,
        program_id=program.id,
        semester_id=semester.id,
        is_active=True,
    )

    database.add(section)
    database.commit()
    database.refresh(section)

    return {
        "id": section.id,
        "name": section.name,
        "program_code": program.code,
        "semester_number": semester.number,
        "is_active": section.is_active,
    }