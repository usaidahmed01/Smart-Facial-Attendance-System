"""Reference academic data that every SmartFace installation needs.

``seed_reference_data`` is called automatically when the backend starts (see
``app.schema.install_schema``). Every statement uses
``INSERT ... ON CONFLICT DO NOTHING`` so seeding is idempotent and safe to run
concurrently: existing rows are never duplicated or overwritten.

It can also be run manually:

    python -m app.seed
"""

from sqlalchemy import Connection, select
from sqlalchemy.dialects.postgresql import insert

from app.models import (
    Course,
    CurriculumCourse,
    Program,
    RecognitionSetting,
    Semester,
    SystemSetting,
)


PROGRAMS = [
    ("BSCS", "BS Computer Science"),
    ("BSSE", "BS Software Engineering"),
    ("BSAI", "BS Artificial Intelligence"),
]


BSCS_COURSES = [
    # Semester 1
    (1, "BSCS-351", "Programming Fundamentals"),
    (1, "BSCS-353", "Introduction to Info. & Comm. Tec."),
    (1, "BSCS-355", "Calculus & Analytical Geometry"),
    (1, "BSCS-357", "Applied Physics"),
    (1, "BSCS-359", "Functional English"),
    (1, "BSCS-361", "Islamic Studies Or Ethics"),

    # Semester 2
    (2, "CS-352", "Object Oriented Concepts & Programming"),
    (2, "CS-354", "Digital Logic Design"),
    (2, "CS-356", "Linear Algebra"),
    (2, "CS-358", "Discrete Structures"),
    (2, "CS-360", "Communication and Presentation Skills"),
    (2, "CS-362", "Ideology and Constitution of Pakistan"),

    # Semester 3
    (3, "CS-451", "Data Structures and Applications"),
    (3, "CS-453", "Software Engineering Fundamentals"),
    (3, "CS-455", "Computer Organization & Assembly Language"),
    (3, "CS-457", "Multivariable Calculus"),
    (3, "CS-459", "Probability & Statistics"),
    (3, "CS-461", "Urdu"),

    # Semester 4
    (4, "CS-452", "Database Management Systems"),
    (4, "CS-454", "Computer Architecture"),
    (4, "CS-456", "Theory of Automata"),
    (4, "CS-458", "Software Project Management"),
    (4, "CS-460", "Data Communication and Networking"),
    (4, "CS-462", "Introduction to Management"),

    # Semester 5
    (5, "CS-551", "Artificial Intelligence"),
    (5, "CS-553", "Operating Systems"),
    (5, "CS-555", "HCI and Computer Graphics"),
    (5, "CS-557", "Information Security"),
    (5, "CS-559", "Civics and Community Engagement"),
    (5, "CS-571", "Mobile Application Development"),

    # Semester 6
    (6, "CS-552", "Advance Database Management System"),
    (6, "CS-554", "Compiler Construction"),
    (6, "CS-556", "Design and Analysis of Algorithms"),
    (6, "CS-558", "Technical and Business Writing"),
    (6, "CS-575", "Web Technologies"),
    (6, "CS-577", "Modelling and Simulation"),
]


def seed_reference_data(connection: Connection) -> None:
    """Insert missing reference rows inside the caller's transaction."""

    connection.execute(
        insert(Program)
        .values([{"code": code, "name": name} for code, name in PROGRAMS])
        .on_conflict_do_nothing(index_elements=["code"])
    )

    connection.execute(
        insert(Semester)
        .values([{"number": number} for number in range(1, 9)])
        .on_conflict_do_nothing(index_elements=["number"])
    )

    connection.execute(
        insert(Course)
        .values(
            [
                {"code": code, "name": name, "is_provisional": True}
                for _semester, code, name in BSCS_COURSES
            ]
        )
        .on_conflict_do_nothing(index_elements=["code"])
    )

    program_ids = dict(connection.execute(select(Program.code, Program.id)).all())
    semester_ids = dict(
        connection.execute(select(Semester.number, Semester.id)).all()
    )
    course_ids = dict(connection.execute(select(Course.code, Course.id)).all())

    connection.execute(
        insert(CurriculumCourse)
        .values(
            [
                {
                    "program_id": program_ids["BSCS"],
                    "semester_id": semester_ids[semester_number],
                    "course_id": course_ids[code],
                    "is_core": True,
                }
                for semester_number, code, _name in BSCS_COURSES
            ]
        )
        .on_conflict_do_nothing(constraint="uq_curriculum_course")
    )

    # Singleton configuration rows. Creating them here means request
    # handlers never need to "create on first read" (which would otherwise
    # force a commit in the middle of an unrelated request).
    connection.execute(
        insert(RecognitionSetting)
        .values(
            id=1,
            recognition_threshold=0.50,
            ambiguity_margin=0.05,
            is_calibrated=False,
        )
        .on_conflict_do_nothing(index_elements=["id"])
    )
    connection.execute(
        insert(SystemSetting)
        .values(
            id=1,
            institution_name="SmartFace University",
            timezone_name="Asia/Karachi",
            default_attendance_threshold=75.0,
            backup_retention_count=10,
            include_face_images_in_backup=False,
        )
        .on_conflict_do_nothing(index_elements=["id"])
    )


if __name__ == "__main__":
    from app.schema import install_schema

    report = install_schema()
    print("SmartFace schema installed and reference data seeded.")
    for key, values in report.items():
        if values:
            print(f"  {key}: {', '.join(values)}")
