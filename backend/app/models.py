"""Database models for SmartFace academic management."""

from datetime import date, datetime

from sqlalchemy import Boolean, Date, DateTime, ForeignKey, Integer, String, UniqueConstraint, func, Float, JSON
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

class Student(Base):
    """A permanently registered university student."""

    __tablename__ = "students"

    id: Mapped[int] = mapped_column(primary_key=True)

    seat_number: Mapped[str] = mapped_column(
        String(20),
        unique=True,
        index=True,
        nullable=False,
    )

    full_name: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
    )

    email: Mapped[str | None] = mapped_column(
        String(150),
        nullable=True,
    )

    batch_year: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    section_id: Mapped[int] = mapped_column(
        ForeignKey("sections.id", ondelete="RESTRICT"),
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default="active",
        nullable=False,
    )

    face_status: Mapped[str] = mapped_column(
        String(20),
        default="pending",
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

class StudentCourseEnrollment(Base):
    """Connect a student with an assigned university course."""

    __tablename__ = "student_course_enrollments"

    __table_args__ = (
        UniqueConstraint(
            "student_id",
            "course_id",
            name="uq_student_course_enrollment",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    enrollment_type: Mapped[str] = mapped_column(
        String(20),
        default="regular",
        nullable=False,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class FaceProfile(Base):
    """One reusable facial identity profile for a student."""

    __tablename__ = "face_profiles"

    id: Mapped[int] = mapped_column(primary_key=True)

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default="pending",
        nullable=False,
    )

    required_samples: Mapped[int] = mapped_column(
        Integer,
        default=8,
        nullable=False,
    )

    sample_count: Mapped[int] = mapped_column(
        Integer,
        default=0,
        nullable=False,
    )

    centroid_embedding: Mapped[list[float] | None] = mapped_column(
        JSON,
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class FaceSample(Base):
    """One accepted enrollment sample and its ArcFace embedding."""

    __tablename__ = "face_samples"

    __table_args__ = (
        UniqueConstraint(
            "profile_id",
            "sample_number",
            name="uq_face_profile_sample_number",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    profile_id: Mapped[int] = mapped_column(
        ForeignKey("face_profiles.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )

    sample_number: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    image_path: Mapped[str] = mapped_column(
        String(500),
        nullable=False,
    )

    embedding: Mapped[list[float]] = mapped_column(
        JSON,
        nullable=False,
    )

    detection_score: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    blur_score: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    brightness: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    face_width: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    face_height: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )



class AttendanceSession(Base):
    """One live attendance period for a course and section."""

    __tablename__ = "attendance_sessions"

    id: Mapped[int] = mapped_column(primary_key=True)

    title: Mapped[str] = mapped_column(
        String(150),
        nullable=False,
    )

    course_id: Mapped[int] = mapped_column(
        ForeignKey("courses.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    section_id: Mapped[int] = mapped_column(
        ForeignKey("sections.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    session_date: Mapped[date] = mapped_column(
        Date,
        nullable=False,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default="active",
        nullable=False,
        index=True,
    )

    include_additional_students: Mapped[bool] = mapped_column(
        Boolean,
        default=True,
        nullable=False,
    )

    started_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    ended_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    closing_note: Mapped[str | None] = mapped_column(
        String(300),
        nullable=True,
    )


class AttendanceRecord(Base):
    """One student's attendance result inside one session."""

    __tablename__ = "attendance_records"

    __table_args__ = (
        UniqueConstraint(
            "session_id",
            "student_id",
            name="uq_attendance_session_student",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    session_id: Mapped[int] = mapped_column(
        ForeignKey("attendance_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    status: Mapped[str] = mapped_column(
        String(20),
        default="present",
        nullable=False,
    )

    method: Mapped[str] = mapped_column(
        String(30),
        default="face_liveness",
        nullable=False,
    )

    recognition_similarity: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )

    passive_real_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )

    marked_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class AttendanceCorrectionLog(Base):
    """Permanent audit trail for every manual attendance correction."""

    __tablename__ = "attendance_correction_logs"

    id: Mapped[int] = mapped_column(primary_key=True)

    record_id: Mapped[int] = mapped_column(
        ForeignKey("attendance_records.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    session_id: Mapped[int] = mapped_column(
        ForeignKey("attendance_sessions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    student_id: Mapped[int] = mapped_column(
        ForeignKey("students.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    previous_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )

    new_status: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
    )

    previous_method: Mapped[str | None] = mapped_column(
        String(30),
        nullable=True,
    )

    new_method: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    previous_recognition_similarity: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )

    previous_passive_real_score: Mapped[float | None] = mapped_column(
        Float,
        nullable=True,
    )

    reason: Mapped[str] = mapped_column(
        String(300),
        nullable=False,
    )

    changed_by: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
    )

    corrected_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )


class AppUser(Base):
    """A SmartFace Teacher or read-only Viewer account."""

    __tablename__ = "app_users"

    __table_args__ = (
        UniqueConstraint(
            "email",
            name="uq_app_users_email",
        ),
    )

    id: Mapped[int] = mapped_column(primary_key=True)

    full_name: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
    )

    email: Mapped[str] = mapped_column(
        String(150),
        nullable=False,
        index=True,
    )

    password_hash: Mapped[str] = mapped_column(
        String(255),
        nullable=False,
    )

    role: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        default="viewer",
        index=True,
    )

    is_active: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=True,
        index=True,
    )

    last_login_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )



class RecognitionSetting(Base):
    """Current recognition decision values used by all live workflows."""

    __tablename__ = "recognition_settings"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        default=1,
    )

    recognition_threshold: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=0.50,
    )

    ambiguity_margin: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=0.05,
    )

    is_calibrated: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )

    updated_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_users.id", ondelete="SET NULL"),
        nullable=True,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class RecognitionCalibrationSample(Base):
    """Independent known or unknown probe embedding used for calibration."""

    __tablename__ = "recognition_calibration_samples"

    id: Mapped[int] = mapped_column(primary_key=True)

    sample_type: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        index=True,
    )

    expected_student_id: Mapped[int | None] = mapped_column(
        ForeignKey("students.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )

    embedding: Mapped[list[float]] = mapped_column(
        JSON,
        nullable=False,
    )

    detection_score: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    blur_score: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    brightness: Mapped[float] = mapped_column(
        Float,
        nullable=False,
    )

    face_width: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    face_height: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
    )

    captured_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_users.id", ondelete="SET NULL"),
        nullable=True,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )


class SystemSetting(Base):
    """Teacher-managed local SmartFace system preferences."""

    __tablename__ = "system_settings"

    id: Mapped[int] = mapped_column(
        Integer,
        primary_key=True,
        default=1,
    )

    institution_name: Mapped[str] = mapped_column(
        String(160),
        nullable=False,
        default="SmartFace University",
    )

    timezone_name: Mapped[str] = mapped_column(
        String(80),
        nullable=False,
        default="Asia/Karachi",
    )

    default_attendance_threshold: Mapped[float] = mapped_column(
        Float,
        nullable=False,
        default=75.0,
    )

    backup_retention_count: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=10,
    )

    include_face_images_in_backup: Mapped[bool] = mapped_column(
        Boolean,
        nullable=False,
        default=False,
    )

    updated_by_user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_users.id", ondelete="SET NULL"),
        nullable=True,
    )

    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        onupdate=func.now(),
        nullable=False,
    )


class AuditLog(Base):
    """Server-generated audit metadata for authenticated write requests."""

    __tablename__ = "audit_logs"

    id: Mapped[int] = mapped_column(primary_key=True)

    user_id: Mapped[int | None] = mapped_column(
        ForeignKey("app_users.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )

    actor_name: Mapped[str] = mapped_column(
        String(120),
        nullable=False,
    )

    actor_email: Mapped[str] = mapped_column(
        String(150),
        nullable=False,
    )

    actor_role: Mapped[str] = mapped_column(
        String(20),
        nullable=False,
        index=True,
    )

    action: Mapped[str] = mapped_column(
        String(40),
        nullable=False,
        index=True,
    )

    method: Mapped[str] = mapped_column(
        String(10),
        nullable=False,
        index=True,
    )

    path: Mapped[str] = mapped_column(
        String(300),
        nullable=False,
        index=True,
    )

    query_string: Mapped[str | None] = mapped_column(
        String(500),
        nullable=True,
    )

    status_code: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        index=True,
    )

    resource_type: Mapped[str | None] = mapped_column(
        String(80),
        nullable=True,
        index=True,
    )

    resource_id: Mapped[int | None] = mapped_column(
        Integer,
        nullable=True,
        index=True,
    )

    description: Mapped[str] = mapped_column(
        String(400),
        nullable=False,
    )

    ip_address: Mapped[str | None] = mapped_column(
        String(64),
        nullable=True,
    )

    duration_ms: Mapped[int] = mapped_column(
        Integer,
        nullable=False,
        default=0,
    )

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        server_default=func.now(),
        nullable=False,
        index=True,
    )
