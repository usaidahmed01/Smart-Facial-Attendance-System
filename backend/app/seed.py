"""Academic data into the database."""

from sqlalchemy import func, select

from app.database import Base, SessionLocal, engine
from app.models import Course, CurriculumCourse, Program, Semester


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


def seed_database() -> None:
    """Create tables and insert academic data."""

    Base.metadata.create_all(bind=engine)

    with SessionLocal() as database:
        program_records: dict[str, Program] = {}

        for code, name in PROGRAMS:
            program = database.scalar(
                select(Program).where(Program.code == code)
            )

            if program is None:
                program = Program(code=code, name=name)
                database.add(program)
                database.flush()

            program_records[code] = program

        semester_records: dict[int, Semester] = {}

        for semester_number in range(1, 9):
            semester = database.scalar(
                select(Semester).where(
                    Semester.number == semester_number
                )
            )

            if semester is None:
                semester = Semester(number=semester_number)
                database.add(semester)
                database.flush()

            semester_records[semester_number] = semester

        bscs_program = program_records["BSCS"]

        for semester_number, course_code, course_name in BSCS_COURSES:
            course = database.scalar(
                select(Course).where(Course.code == course_code)
            )

            if course is None:
                course = Course(
                    code=course_code,
                    name=course_name,
                    is_provisional=True,
                )
                database.add(course)
                database.flush()

            semester = semester_records[semester_number]

            curriculum_entry = database.scalar(
                select(CurriculumCourse).where(
                    CurriculumCourse.program_id == bscs_program.id,
                    CurriculumCourse.semester_id == semester.id,
                    CurriculumCourse.course_id == course.id,
                )
            )

            if curriculum_entry is None:
                database.add(
                    CurriculumCourse(
                        program_id=bscs_program.id,
                        semester_id=semester.id,
                        course_id=course.id,
                        is_core=True,
                    )
                )

        database.commit()

        program_count = database.scalar(
            select(func.count(Program.id))
        )

        semester_count = database.scalar(
            select(func.count(Semester.id))
        )

        course_count = database.scalar(
            select(func.count(Course.id))
        )

        print("\nSmartFace academic database seeded successfully.")
        print(f"Programs : {program_count}")
        print(f"Semesters: {semester_count}")
        print(f"Courses  : {course_count}")


if __name__ == "__main__":
    seed_database()