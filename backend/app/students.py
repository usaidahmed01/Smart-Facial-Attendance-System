import re
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select, update
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    AcademicTerm,
    Program,
    Section,
    Semester,
    Student,
)


router = APIRouter(prefix="/api", tags=["Students"])

SEAT_NUMBER_PATTERN = re.compile(r"^B\d{11}$")
ALLOWED_PAGE_SIZES = {10, 20, 50}
ALLOWED_FACE_STATUSES = {"pending", "registered"}


class ActiveTermPayload(BaseModel):
    """Academic term selected by the administrator."""

    year: int = Field(ge=2020, le=2100)
    term_number: int = Field(ge=1, le=2)


class StudentCreate(BaseModel):
    """Student registration request."""

    full_name: str = Field(min_length=2, max_length=120)
    seat_number: str = Field(min_length=12, max_length=12)
    program_code: str = Field(min_length=2, max_length=10)
    semester_number: int = Field(ge=1, le=8)
    section_id: int = Field(gt=0)
    email: str | None = Field(default=None, max_length=150)


def normalize_seat_number(seat_number: str) -> str:
    """Normalize a student seat number."""

    return seat_number.strip().upper()


def extract_batch_year(seat_number: str) -> int:
    """Extract the admission batch from a valid seat number."""

    normalized_seat_number = normalize_seat_number(seat_number)

    if not SEAT_NUMBER_PATTERN.fullmatch(normalized_seat_number):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "Invalid seat number. Expected format is "
                "B followed by 11 digits, for example B23110006177."
            ),
        )

    return 2000 + int(normalized_seat_number[1:3])


def calculate_expected_semester(
    batch_year: int,
    active_year: int,
    active_term_number: int,
) -> int:
    """Calculate the expected semester for the active academic term."""

    expected_semester = (
        ((active_year - batch_year) * 2)
        + active_term_number
        - 1
    )

    return max(1, min(8, expected_semester))


def serialize_active_term(
    active_term: AcademicTerm | None,
) -> dict[str, object] | None:
    """Convert an active academic term into API data."""

    if active_term is None:
        return None

    return {
        "id": active_term.id,
        "name": active_term.name,
        "year": active_term.year,
        "term_number": active_term.term_number,
        "start_date": active_term.start_date.isoformat(),
        "end_date": active_term.end_date.isoformat(),
    }


def get_current_active_term(
    database: Session,
) -> AcademicTerm | None:
    """Return the currently active academic term."""

    return database.scalar(
        select(AcademicTerm).where(
            AcademicTerm.is_active.is_(True)
        )
    )


@router.get("/academic-terms/active")
def get_active_academic_term(
    database: Session = Depends(get_db),
):
    """Return the active university academic term."""

    active_term = get_current_active_term(database)

    return {
        "active_term": serialize_active_term(active_term),
    }


@router.post("/academic-terms/active")
def activate_academic_term(
    payload: ActiveTermPayload,
    database: Session = Depends(get_db),
):
    """Create or activate an academic term."""

    if payload.term_number == 1:
        term_name = f"First Academic Term {payload.year}"
        start_date = date(payload.year, 1, 1)
        end_date = date(payload.year, 6, 30)
    else:
        term_name = f"Second Academic Term {payload.year}"
        start_date = date(payload.year, 7, 1)
        end_date = date(payload.year, 11, 30)

    database.execute(
        update(AcademicTerm).values(is_active=False)
    )

    academic_term = database.scalar(
        select(AcademicTerm).where(
            AcademicTerm.year == payload.year,
            AcademicTerm.term_number == payload.term_number,
        )
    )

    if academic_term is None:
        academic_term = AcademicTerm(
            name=term_name,
            year=payload.year,
            term_number=payload.term_number,
            start_date=start_date,
            end_date=end_date,
            is_active=True,
        )
        database.add(academic_term)
    else:
        academic_term.name = term_name
        academic_term.start_date = start_date
        academic_term.end_date = end_date
        academic_term.is_active = True

    database.commit()
    database.refresh(academic_term)

    return {
        "message": "Academic term activated successfully.",
        "active_term": serialize_active_term(academic_term),
    }


@router.get("/students/seat-preview")
def preview_student_seat_number(
    seat_number: str,
    semester_number: int = Query(ge=1, le=8),
    database: Session = Depends(get_db),
):
    """Preview batch and expected semester before registration."""

    normalized_seat_number = normalize_seat_number(seat_number)
    batch_year = extract_batch_year(normalized_seat_number)
    active_term = get_current_active_term(database)

    expected_semester = None
    warning = None

    if active_term is not None:
        expected_semester = calculate_expected_semester(
            batch_year=batch_year,
            active_year=active_term.year,
            active_term_number=active_term.term_number,
        )

        if semester_number > expected_semester:
            warning = (
                f"The selected Semester {semester_number} is above the "
                f"expected Semester {expected_semester} for Batch "
                f"{batch_year}. Registration is still allowed."
            )

    return {
        "seat_number": normalized_seat_number,
        "batch_year": batch_year,
        "selected_semester": semester_number,
        "expected_semester": expected_semester,
        "warning": warning,
        "active_term": serialize_active_term(active_term),
    }


@router.post(
    "/students",
    status_code=status.HTTP_201_CREATED,
)
def create_student(
    payload: StudentCreate,
    database: Session = Depends(get_db),
):
    """Register a new student once."""

    seat_number = normalize_seat_number(payload.seat_number)
    batch_year = extract_batch_year(seat_number)
    program_code = payload.program_code.strip().upper()
    full_name = " ".join(payload.full_name.strip().split())
    email = payload.email.strip().lower() if payload.email else None

    existing_student = database.scalar(
        select(Student).where(
            Student.seat_number == seat_number
        )
    )

    if existing_student is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="A student with this seat number already exists.",
        )

    section_result = database.execute(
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
        .where(Section.id == payload.section_id)
    ).one_or_none()

    if section_result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Selected section was not found.",
        )

    section, section_program_code, section_semester_number = (
        section_result
    )

    if section_program_code != program_code:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected section does not belong to this program.",
        )

    if section_semester_number != payload.semester_number:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Selected section does not belong to this semester.",
        )

    active_term = get_current_active_term(database)
    expected_semester = None
    warning = None

    if active_term is not None:
        expected_semester = calculate_expected_semester(
            batch_year=batch_year,
            active_year=active_term.year,
            active_term_number=active_term.term_number,
        )

        if payload.semester_number > expected_semester:
            warning = (
                f"Student was registered in Semester "
                f"{payload.semester_number}, which is above the expected "
                f"Semester {expected_semester}. This is a warning only."
            )

    student = Student(
        full_name=full_name,
        seat_number=seat_number,
        email=email,
        batch_year=batch_year,
        section_id=section.id,
        status="active",
        face_status="pending",
    )

    database.add(student)
    database.commit()
    database.refresh(student)

    return {
        "message": "Student registered successfully.",
        "warning": warning,
        "student": {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "email": student.email,
            "batch_year": student.batch_year,
            "program_code": section_program_code,
            "semester_number": section_semester_number,
            "section_name": section.name,
            "status": student.status,
            "face_status": student.face_status,
            "expected_semester": expected_semester,
            "created_at": student.created_at.isoformat(),
        },
    }


@router.get("/students")
def get_students(
    search: str | None = None,
    program_code: str | None = None,
    semester_number: int | None = Query(default=None, ge=1, le=8),
    section_id: int | None = Query(default=None, gt=0),
    face_status: str | None = None,
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=10, ge=1, le=50),
    database: Session = Depends(get_db),
):
    """Return a filtered, paginated student directory."""

    if page_size not in ALLOWED_PAGE_SIZES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Page size must be 10, 20 or 50.",
        )

    normalized_face_status = (
        face_status.strip().lower() if face_status else None
    )

    if (
        normalized_face_status
        and normalized_face_status not in ALLOWED_FACE_STATUSES
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Face status must be pending or registered.",
        )

    cohort_filters = []

    if program_code:
        cohort_filters.append(
            Program.code == program_code.strip().upper()
        )

    if semester_number is not None:
        cohort_filters.append(
            Semester.number == semester_number
        )

    if section_id is not None:
        cohort_filters.append(Section.id == section_id)

    result_filters = list(cohort_filters)

    if normalized_face_status:
        result_filters.append(
            Student.face_status == normalized_face_status
        )

    if search and search.strip():
        normalized_search = search.strip()
        result_filters.append(
            or_(
                Student.full_name.ilike(
                    f"%{normalized_search}%"
                ),
                Student.seat_number.ilike(
                    f"%{normalized_search}%"
                ),
            )
        )

    def count_students(*extra_filters):
        count_statement = (
            select(func.count(Student.id))
            .join(Section, Section.id == Student.section_id)
            .join(Program, Program.id == Section.program_id)
            .join(Semester, Semester.id == Section.semester_id)
        )

        all_filters = [*cohort_filters, *extra_filters]

        if all_filters:
            count_statement = count_statement.where(*all_filters)

        return database.scalar(count_statement) or 0

    cohort_total = count_students()
    pending_faces = count_students(
        Student.face_status == "pending"
    )
    registered_faces = count_students(
        Student.face_status == "registered"
    )
    active_students = count_students(
        Student.status == "active"
    )

    total_statement = (
        select(func.count(Student.id))
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
    )

    if result_filters:
        total_statement = total_statement.where(*result_filters)

    total = database.scalar(total_statement) or 0

    total_pages = max(1, (total + page_size - 1) // page_size)
    current_page = min(page, total_pages)
    offset = (current_page - 1) * page_size

    statement = (
        select(
            Student,
            Section.name,
            Program.code,
            Semester.number,
        )
        .join(Section, Section.id == Student.section_id)
        .join(Program, Program.id == Section.program_id)
        .join(Semester, Semester.id == Section.semester_id)
    )

    if result_filters:
        statement = statement.where(*result_filters)

    statement = (
        statement
        .order_by(
            Student.full_name.asc(),
            Student.seat_number.asc(),
        )
        .offset(offset)
        .limit(page_size)
    )

    rows = database.execute(statement).all()

    students = [
        {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "email": student.email,
            "batch_year": student.batch_year,
            "program_code": selected_program_code,
            "semester_number": selected_semester_number,
            "section_name": section_name,
            "status": student.status,
            "face_status": student.face_status,
            "created_at": student.created_at.isoformat(),
        }
        for (
            student,
            section_name,
            selected_program_code,
            selected_semester_number,
        ) in rows
    ]

    return {
        "total": total,
        "pending_faces": pending_faces,
        "registered_faces": registered_faces,
        "active_students": active_students,
        "page": current_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": students,
        "summary": {
            "total_students": cohort_total,
            "pending_faces": pending_faces,
            "registered_faces": registered_faces,
            "active_students": active_students,
        },
    }
