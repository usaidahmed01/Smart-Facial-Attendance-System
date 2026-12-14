from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Course,
    CurriculumCourse,
    Program,
    Section,
    Semester,
    Student,
    StudentCourseEnrollment,
)


router = APIRouter(
    prefix="/api/students",
    tags=["Course Enrollments"],
)


class AdditionalCoursePayload(BaseModel):
    """Additional or repeat course assignment request."""

    course_id: int = Field(gt=0)


def get_student_context(
    database: Session,
    student_id: int,
):
    """Return student with program, semester and section context."""

    result = database.execute(
        select(
            Student,
            Section,
            Program,
            Semester,
        )
        .join(
            Section,
            Section.id == Student.section_id,
        )
        .join(
            Program,
            Program.id == Section.program_id,
        )
        .join(
            Semester,
            Semester.id == Section.semester_id,
        )
        .where(Student.id == student_id)
    ).one_or_none()

    if result is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Student was not found.",
        )

    return result


def get_program_catalog(
    database: Session,
    program_id: int,
) -> list[dict[str, object]]:
    """Return the complete course catalog for one program."""

    rows = database.execute(
        select(
            Course,
            Semester.number,
        )
        .join(
            CurriculumCourse,
            CurriculumCourse.course_id == Course.id,
        )
        .join(
            Semester,
            Semester.id == CurriculumCourse.semester_id,
        )
        .where(
            CurriculumCourse.program_id == program_id
        )
        .order_by(
            Semester.number,
            Course.code,
        )
    ).all()

    catalog: dict[int, dict[str, object]] = {}

    for course, semester_number in rows:
        if course.id not in catalog:
            catalog[course.id] = {
                "id": course.id,
                "code": course.code,
                "name": course.name,
                "semester_number": semester_number,
                "is_provisional": course.is_provisional,
            }

    return list(catalog.values())


@router.get("/{student_id}/course-enrollment")
def get_student_course_enrollment(
    student_id: int,
    database: Session = Depends(get_db),
):
    """Return curriculum, catalog and assigned courses for a student."""

    student, section, program, semester = get_student_context(
        database,
        student_id,
    )

    catalog = get_program_catalog(
        database,
        program.id,
    )

    standard_course_ids = set(
        database.scalars(
            select(CurriculumCourse.course_id).where(
                CurriculumCourse.program_id == program.id,
                CurriculumCourse.semester_id == semester.id,
            )
        ).all()
    )

    enrollment_rows = database.execute(
        select(
            StudentCourseEnrollment,
            Course,
        )
        .join(
            Course,
            Course.id == StudentCourseEnrollment.course_id,
        )
        .where(
            StudentCourseEnrollment.student_id == student.id,
            StudentCourseEnrollment.is_active.is_(True),
        )
        .order_by(
            Course.code,
        )
    ).all()

    catalog_semesters = {
        course["id"]: course["semester_number"]
        for course in catalog
    }

    enrolled_course_ids = {
        enrollment.course_id
        for enrollment, _course in enrollment_rows
    }

    regular_curriculum = [
        {
            **course,
            "is_enrolled": course["id"] in enrolled_course_ids,
        }
        for course in catalog
        if course["id"] in standard_course_ids
    ]

    enrollments = [
        {
            "id": enrollment.id,
            "course_id": course.id,
            "code": course.code,
            "name": course.name,
            "semester_number": catalog_semesters.get(
                course.id
            ),
            "enrollment_type": enrollment.enrollment_type,
            "is_active": enrollment.is_active,
            "created_at": enrollment.created_at.isoformat(),
        }
        for enrollment, course in enrollment_rows
    ]

    catalog_response = [
        {
            **course,
            "is_standard": course["id"] in standard_course_ids,
            "is_enrolled": course["id"] in enrolled_course_ids,
        }
        for course in catalog
    ]

    return {
        "student": {
            "id": student.id,
            "full_name": student.full_name,
            "seat_number": student.seat_number,
            "email": student.email,
            "batch_year": student.batch_year,
            "program_code": program.code,
            "program_name": program.name,
            "semester_number": semester.number,
            "section_name": section.name,
            "status": student.status,
            "face_status": student.face_status,
        },
        "regular_curriculum": regular_curriculum,
        "catalog": catalog_response,
        "enrollments": enrollments,
        "summary": {
            "standard_courses": len(regular_curriculum),
            "assigned_courses": len(enrollments),
            "additional_courses": sum(
                1
                for enrollment in enrollments
                if enrollment["enrollment_type"]
                == "additional"
            ),
        },
    }


@router.post("/{student_id}/courses/standard")
def assign_standard_curriculum(
    student_id: int,
    database: Session = Depends(get_db),
):
    """Assign the student's current-semester standard curriculum."""

    student, _section, program, semester = get_student_context(
        database,
        student_id,
    )

    standard_course_ids = list(
        database.scalars(
            select(CurriculumCourse.course_id).where(
                CurriculumCourse.program_id == program.id,
                CurriculumCourse.semester_id == semester.id,
            )
        ).all()
    )

    if not standard_course_ids:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=(
                "No standard curriculum is available for this "
                "program and semester."
            ),
        )

    existing_enrollments = database.scalars(
        select(StudentCourseEnrollment).where(
            StudentCourseEnrollment.student_id == student.id,
            StudentCourseEnrollment.course_id.in_(
                standard_course_ids
            ),
        )
    ).all()

    existing_by_course = {
        enrollment.course_id: enrollment
        for enrollment in existing_enrollments
    }

    created_count = 0
    updated_count = 0
    unchanged_count = 0

    for course_id in standard_course_ids:
        enrollment = existing_by_course.get(course_id)

        if enrollment is None:
            database.add(
                StudentCourseEnrollment(
                    student_id=student.id,
                    course_id=course_id,
                    enrollment_type="regular",
                    is_active=True,
                )
            )

            created_count += 1
            continue

        changed = False

        if not enrollment.is_active:
            enrollment.is_active = True
            changed = True

        if enrollment.enrollment_type != "regular":
            enrollment.enrollment_type = "regular"
            changed = True

        if changed:
            updated_count += 1
        else:
            unchanged_count += 1

    database.commit()

    return {
        "message": "Standard curriculum assigned successfully.",
        "created": created_count,
        "updated": updated_count,
        "already_assigned": unchanged_count,
    }


@router.post(
    "/{student_id}/courses/additional",
    status_code=status.HTTP_201_CREATED,
)
def assign_additional_course(
    student_id: int,
    payload: AdditionalCoursePayload,
    database: Session = Depends(get_db),
):
    """
    Assign an additional or repeat course.

    No strict backlog-semester restriction is applied.
    """

    student, _section, program, _semester = (
        get_student_context(
            database,
            student_id,
        )
    )

    catalog_result = database.execute(
        select(
            Course,
            Semester.number,
        )
        .join(
            CurriculumCourse,
            CurriculumCourse.course_id == Course.id,
        )
        .join(
            Semester,
            Semester.id == CurriculumCourse.semester_id,
        )
        .where(
            CurriculumCourse.program_id == program.id,
            Course.id == payload.course_id,
        )
        .order_by(Semester.number)
    ).first()

    if catalog_result is None:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=(
                "The selected course does not belong to the "
                "student's program catalog."
            ),
        )

    course, course_semester_number = catalog_result

    existing_enrollment = database.scalar(
        select(StudentCourseEnrollment).where(
            StudentCourseEnrollment.student_id == student.id,
            StudentCourseEnrollment.course_id == course.id,
        )
    )

    if (
        existing_enrollment is not None
        and existing_enrollment.is_active
    ):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="This course is already assigned to the student.",
        )

    if existing_enrollment is None:
        existing_enrollment = StudentCourseEnrollment(
            student_id=student.id,
            course_id=course.id,
            enrollment_type="additional",
            is_active=True,
        )

        database.add(existing_enrollment)
    else:
        existing_enrollment.enrollment_type = "additional"
        existing_enrollment.is_active = True

    database.commit()
    database.refresh(existing_enrollment)

    return {
        "message": "Additional/repeat course assigned successfully.",
        "enrollment": {
            "id": existing_enrollment.id,
            "course_id": course.id,
            "code": course.code,
            "name": course.name,
            "semester_number": course_semester_number,
            "enrollment_type": "additional",
        },
    }


@router.delete(
    "/{student_id}/courses/{enrollment_id}",
)
def remove_student_course(
    student_id: int,
    enrollment_id: int,
    database: Session = Depends(get_db),
):
    """Remove one course assignment from a student."""

    get_student_context(
        database,
        student_id,
    )

    enrollment = database.scalar(
        select(StudentCourseEnrollment).where(
            StudentCourseEnrollment.id == enrollment_id,
            StudentCourseEnrollment.student_id == student_id,
        )
    )

    if enrollment is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Course enrollment was not found.",
        )

    database.delete(enrollment)
    database.commit()

    return {
        "message": "Course assignment removed successfully.",
    }