"""Database models for SmartFace academic management.

Consistency (the "C" in ACID) is enforced by PostgreSQL itself, not only by
Python code. Every table declares named CHECK, UNIQUE, partial-UNIQUE and
FOREIGN KEY constraints so that no request, script or manual SQL statement
can store an impossible state (for example a negative sample count, an
attendance status other than present/absent, or two active sessions for the
same class). Constraint names start with ``ck_`` (check), ``uq_`` (unique) or
``ux_`` (partial unique index) and are mapped to friendly error messages in
``app.error_handling``.
"""

from datetime import date, datetime

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.database import Base


def one_of(column: str, values: tuple[str, ...]) -> str:
    """Build a SQL ``column IN (...)`` expression for a CHECK constraint."""

    quoted = ", ".join(f"'{value}'" for value in values)
    return f"{column} IN ({quoted})"


STUDENT_STATUSES = ("active", "inactive")
FACE_STATUSES = ("pending", "registered")
SESSION_STATUSES = ("active", "closed")
ATTENDANCE_STATUSES = ("present", "absent")
ATTENDANCE_METHODS = (
    "face_head_movement",
    "face_liveness",
    "automatic_absent",
    "manual_correction",
)
ENROLLMENT_TYPES = ("regular", "additional")
USER_ROLES = ("teacher", "viewer")
CALIBRATION_SAMPLE_TYPES = ("known", "unknown")
SEAT_NUMBER_REGEX = "^B[0-9]{11}$"


class Program(Base):
    """University degree program such as BSCS, BSSE or BSAI."""

    __tablename__ = "programs"

    __table_args__ = (
        CheckConstraint("code = upper(btrim(code)) AND length(code) >= 2", name="ck_programs_code_format"),
        CheckConstraint("length(btrim(name)) > 0", name="ck_programs_name_present"),
    )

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

    __table_args__ = (
        CheckConstraint("number BETWEEN 1 AND 8", name="ck_semesters_number_range"),
    )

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
        CheckConstraint("term_number IN (1, 2)", name="ck_academic_terms_term_number"),
        CheckConstraint("year BETWEEN 2000 AND 2100", name="ck_academic_terms_year_range"),
        CheckConstraint("start_date <= end_date", name="ck_academic_terms_date_order"),
        # Only ONE academic term may be active at any moment.
        Index("ux_academic_terms_single_active", "is_active", unique=True, postgresql_where=text("is_active")),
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

    __table_args__ = (
        CheckConstraint("code = upper(btrim(code)) AND length(code) >= 2", name="ck_courses_code_format"),
        CheckConstraint("length(btrim(name)) > 0", name="ck_courses_name_present"),
    )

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
        CheckConstraint("name = upper(btrim(name)) AND length(name) >= 1", name="ck_sections_name_format"),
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

    __table_args__ = (
        CheckConstraint(f"seat_number ~ '{SEAT_NUMBER_REGEX}'", name="ck_students_seat_number_format"),
        # The batch year is derived from the seat number (B23... -> 2023).
        CheckConstraint("batch_year = 2000 + substring(seat_number from 2 for 2)::int", name="ck_students_batch_matches_seat"),
        CheckConstraint("length(btrim(full_name)) >= 2", name="ck_students_full_name_present"),
        CheckConstraint("email IS NULL OR (email = lower(email) AND email LIKE '%_@_%._%')", name="ck_students_email_format"),
        CheckConstraint(one_of("status", STUDENT_STATUSES), name="ck_students_status"),
        CheckConstraint(one_of("face_status", FACE_STATUSES), name="ck_students_face_status"),
    )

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
        CheckConstraint(one_of("enrollment_type", ENROLLMENT_TYPES), name="ck_student_course_enrollments_type"),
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

    __table_args__ = (
        CheckConstraint(one_of("status", FACE_STATUSES), name="ck_face_profiles_status"),
        CheckConstraint("required_samples > 0", name="ck_face_profiles_required_samples_positive"),
        CheckConstraint("sample_count >= 0", name="ck_face_profiles_sample_count_non_negative"),
        # A profile can only be "registered" once enough samples exist and a
        # centroid identity vector has been computed.
        CheckConstraint(
            "status <> 'registered' OR (sample_count >= required_samples AND centroid_embedding IS NOT NULL)",
            name="ck_face_profiles_registered_is_complete",
        ),
    )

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
        CheckConstraint("sample_number > 0", name="ck_face_samples_sample_number_positive"),
        CheckConstraint("detection_score BETWEEN 0 AND 1", name="ck_face_samples_detection_score_range"),
        CheckConstraint("blur_score >= 0", name="ck_face_samples_blur_non_negative"),
        CheckConstraint("brightness BETWEEN 0 AND 255", name="ck_face_samples_brightness_range"),
        CheckConstraint("face_width > 0 AND face_height > 0", name="ck_face_samples_face_size_positive"),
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

    __table_args__ = (
        CheckConstraint(one_of("status", SESSION_STATUSES), name="ck_attendance_sessions_status"),
        CheckConstraint("length(btrim(title)) > 0", name="ck_attendance_sessions_title_present"),
        # A closed session must record when it ended; an active one must not.
        CheckConstraint(
            "(status = 'active' AND ended_at IS NULL) OR (status = 'closed' AND ended_at IS NOT NULL)",
            name="ck_attendance_sessions_closed_has_end_time",
        ),
        CheckConstraint("ended_at IS NULL OR ended_at >= started_at", name="ck_attendance_sessions_time_order"),
        # Only ONE active attendance session per course and section.
        Index(
            "ux_attendance_sessions_one_active_per_class",
            "course_id",
            "section_id",
            unique=True,
            postgresql_where=text("status = 'active'"),
        ),
    )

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
        CheckConstraint(one_of("status", ATTENDANCE_STATUSES), name="ck_attendance_records_status"),
        CheckConstraint(one_of("method", ATTENDANCE_METHODS), name="ck_attendance_records_method"),
        CheckConstraint(
            "recognition_similarity IS NULL OR recognition_similarity BETWEEN -1 AND 1",
            name="ck_attendance_records_similarity_range",
        ),
        CheckConstraint(
            "passive_real_score IS NULL OR passive_real_score BETWEEN 0 AND 1",
            name="ck_attendance_records_liveness_range",
        ),
        # An automatic absent record can never claim the student was present.
        CheckConstraint(
            "method <> 'automatic_absent' OR status = 'absent'",
            name="ck_attendance_records_automatic_absent_status",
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

    __table_args__ = (
        CheckConstraint(one_of("previous_status", ATTENDANCE_STATUSES), name="ck_attendance_corrections_previous_status"),
        CheckConstraint(one_of("new_status", ATTENDANCE_STATUSES), name="ck_attendance_corrections_new_status"),
        CheckConstraint("previous_status <> new_status", name="ck_attendance_corrections_status_changes"),
        CheckConstraint("length(btrim(reason)) >= 5", name="ck_attendance_corrections_reason_present"),
    )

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
        CheckConstraint(one_of("role", USER_ROLES), name="ck_app_users_role"),
        CheckConstraint("email = lower(btrim(email)) AND email LIKE '%_@_%._%'", name="ck_app_users_email_format"),
        CheckConstraint("length(btrim(full_name)) >= 2", name="ck_app_users_full_name_present"),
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

    __table_args__ = (
        # Singleton row: the live recognition configuration always has id 1.
        CheckConstraint("id = 1", name="ck_recognition_settings_singleton"),
        CheckConstraint("recognition_threshold BETWEEN 0 AND 1", name="ck_recognition_settings_threshold_range"),
        CheckConstraint("ambiguity_margin BETWEEN 0 AND 1", name="ck_recognition_settings_margin_range"),
    )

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

    __table_args__ = (
        CheckConstraint(one_of("sample_type", CALIBRATION_SAMPLE_TYPES), name="ck_calibration_samples_type"),
        # Known probes belong to an enrolled student; unknown probes do not.
        CheckConstraint(
            "(sample_type = 'known' AND expected_student_id IS NOT NULL) "
            "OR (sample_type = 'unknown' AND expected_student_id IS NULL)",
            name="ck_calibration_samples_expected_student",
        ),
        CheckConstraint("detection_score BETWEEN 0 AND 1", name="ck_calibration_samples_detection_score_range"),
        CheckConstraint("face_width > 0 AND face_height > 0", name="ck_calibration_samples_face_size_positive"),
    )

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

    __table_args__ = (
        CheckConstraint("id = 1", name="ck_system_settings_singleton"),
        CheckConstraint("default_attendance_threshold BETWEEN 1 AND 99", name="ck_system_settings_threshold_range"),
        CheckConstraint("backup_retention_count BETWEEN 1 AND 50", name="ck_system_settings_retention_range"),
        CheckConstraint("length(btrim(institution_name)) >= 2", name="ck_system_settings_institution_present"),
    )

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

    __table_args__ = (
        CheckConstraint("status_code BETWEEN 100 AND 599", name="ck_audit_logs_status_code_range"),
        CheckConstraint("duration_ms >= 0", name="ck_audit_logs_duration_non_negative"),
    )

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
