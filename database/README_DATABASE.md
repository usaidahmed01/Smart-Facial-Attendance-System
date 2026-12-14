# SmartFace Database Setup

SmartFace uses PostgreSQL and SQLAlchemy.

On every start, the backend automatically (in one transaction, see `backend/app/schema.py`):

1. creates any missing tables;
2. adds any missing integrity rules (CHECK, UNIQUE and partial UNIQUE constraints) to an existing database;
3. seeds the programs, semesters, BSCS curriculum and default settings.

You only need to create an empty PostgreSQL database before starting the backend.

**ACID compliance:** see [`ACID_COMPLIANCE.md`](ACID_COMPLIANCE.md) for how SmartFace
guarantees Atomicity, Consistency, Isolation and Durability, and run
`python scripts\verify_acid.py` from the `backend` folder to prove it.
The complete schema with every constraint is in [`smartface_schema.sql`](smartface_schema.sql).

## Option 1 — pgAdmin

1. Open pgAdmin.
2. Right-click **Databases**.
3. Select **Create → Database**.
4. Enter:

```text
smartface_db
```

5. Save.
6. Update `backend/.env`.
7. Start FastAPI.

## Option 2 — psql

From the SmartFace root:

```powershell
psql -U postgres -f database\smartface_database.sql
```

Enter the PostgreSQL password when requested.

The supplied SQL creates the empty `smartface_db` database when it does not
already exist. FastAPI creates the project tables at startup.

## Existing project data

A database dump containing real student accounts, attendance data or biometric
templates is not required for the instructor to run the system.

The instructor can:

1. create the database;
2. start the backend;
3. create the first Teacher;
4. configure academic data;
5. register and enroll a test student.
