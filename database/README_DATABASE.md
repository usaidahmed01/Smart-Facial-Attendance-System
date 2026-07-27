# SmartFace Database Setup

SmartFace uses PostgreSQL and SQLAlchemy.

The backend automatically creates all imported tables through:

```python
Base.metadata.create_all(bind=engine)
```

You only need to create an empty PostgreSQL database before starting FastAPI.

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
