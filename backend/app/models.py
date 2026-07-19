"""Database models for SmartFace academic management."""

from datetime import date

from sqlalchemy import Boolean, Date, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


class Program(Base):
    """University degree program such as BSCS, BSSE or BSAI."""

    __tablename__ = "programs"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(
        String(10),
        unique=True,
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )


class Semester(Base):
    """Semester number shared by all programs."""

    __tablename__ = "semesters"

    id: Mapped[int] = mapped_column(primary_key=True)
    number: Mapped[int] = mapped_column(
        Integer,
        unique=True,
        nullable=False,
    )


class AcademicTerm(Base):
    """Official academic period activated by the administrator."""

    __tablename__ = "academic_terms"

    __table_args__ = (
        UniqueConstraint(
            "year",
            "term_number",
            name="uq_academic_term",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )
    year: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    term_number: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )
    start_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )
    end_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=False,
        nullable=False,
    )


class Course(Base):
    """Permanent university course definition."""

    __tablename__ = "courses"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(
        String(20),
        unique=True,
        index=True,
        nullable=False,
    )
    name: Mapped[str] = mapped_column(
        String(150),
        nullable=False,
    )
    is_provisional: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )


class CurriculumCourse(Base):
    """Connect a course with a program and semester."""

    __tablename__ = "curriculum_courses"

    __table_args__ = (
        UniqueConstraint(
            "program_id",
            "semester_id",
            "course_id",
            name="uq_curriculum_course",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    program_id: Mapped[int] = mapped_column(
        ForeignKey("programs.id", ondelete="CASCADE"),
        nullable=False,
    )

    semester_id: Mapped[int] = mapped_column(
        ForeignKey("semesters.id", ondelete="CASCADE"),
        nullable=False,
    )

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="CASCADE"),
        nullable=False,
    )

    is_core: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )


class Section(Base):
    """A section belonging to one program and semester."""

    __tablename__ = "sections"

    __table_args__ = (
        UniqueConstraint(
            "program_id",
            "semester_id",
            "name",
            name="uq_program_semester_section",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    name: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )

    program_id: Mapped[int] = mapped_column(
        ForeignKey("programs.id", ondelete="CASCADE"),
        nullable=False,
    )

    semester_id: Mapped[int] = mapped_column(
        ForeignKey("semesters.id", ondelete="CASCADE"),
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )