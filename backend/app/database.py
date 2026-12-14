"""Database engine, sessions and ACID transaction helpers for SmartFace.

SmartFace stores all academic, biometric and attendance data in PostgreSQL.
This module is the single place where the transactional guarantees of the
application are configured:

* Atomicity   - every API request runs inside ONE database transaction. The
                request either commits completely or is rolled back completely
                (see ``get_db``). Helper functions never commit on their own.
* Consistency - PostgreSQL CHECK, UNIQUE, partial-UNIQUE and FOREIGN KEY
                constraints (declared in ``app.models`` and installed by
                ``app.schema``) reject invalid states at the database level.
* Isolation   - READ COMMITTED is used for ordinary requests, and critical
                read-modify-write workflows take explicit row locks
                (``SELECT ... FOR UPDATE / FOR SHARE``) or transaction-scoped
                advisory locks (``advisory_lock``). Multi-table reads such as
                backups run in a REPEATABLE READ snapshot (``snapshot_session``).
* Durability  - every connection forces ``synchronous_commit = on`` so a
                commit is acknowledged only after its WAL record is flushed to
                disk. ``verify_durability_settings`` reports the server's
                fsync / full_page_writes / WAL configuration.
"""

from __future__ import annotations

import hashlib
import os
from collections.abc import Generator, Iterator
from contextlib import contextmanager

from dotenv import load_dotenv
from sqlalchemy import create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Session, sessionmaker


load_dotenv()

DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip()

if not DATABASE_URL:
    raise RuntimeError(
        "DATABASE_URL is missing. Create backend/.env before starting SmartFace."
    )

# Hosted providers (e.g. Neon) hand out plain "postgresql://" or "postgres://"
# URLs; SmartFace uses the psycopg 3 driver, so name it explicitly.
for _plain_scheme in ("postgresql://", "postgres://"):
    if DATABASE_URL.startswith(_plain_scheme):
        DATABASE_URL = "postgresql+psycopg://" + DATABASE_URL[len(_plain_scheme):]
        break

# A lock wait longer than this aborts the statement instead of hanging the
# request forever. The global error handler turns it into a friendly
# "please try again" response and the whole transaction is rolled back.
LOCK_TIMEOUT_MS = int(os.getenv("SMARTFACE_LOCK_TIMEOUT_MS", "8000"))
IDLE_TRANSACTION_TIMEOUT_MS = int(
    os.getenv("SMARTFACE_IDLE_TRANSACTION_TIMEOUT_MS", "60000")
)


engine = create_engine(
    DATABASE_URL,
    pool_pre_ping=True,
    # PostgreSQL's default; stated explicitly so the isolation level of every
    # pooled connection is known and documented.
    isolation_level="READ COMMITTED",
)


@event.listens_for(engine, "connect")
def configure_connection(dbapi_connection, _connection_record) -> None:
    """Apply durability and safety settings to every new pooled connection."""

    cursor = dbapi_connection.cursor()
    try:
        # Durability: a COMMIT returns only after the WAL is flushed to disk.
        cursor.execute("SET synchronous_commit TO on")
        cursor.execute(f"SET lock_timeout TO {LOCK_TIMEOUT_MS}")
        cursor.execute(
            "SET idle_in_transaction_session_timeout TO "
            f"{IDLE_TRANSACTION_TIMEOUT_MS}"
        )
        cursor.execute("SET TIME ZONE 'UTC'")
    finally:
        cursor.close()

    # psycopg 3 opens an implicit transaction for the SET statements above.
    dbapi_connection.commit()


SessionLocal = sessionmaker(
    bind=engine,
    autoflush=False,
    expire_on_commit=False,
)


class Base(DeclarativeBase):
    """Base class for all SmartFace database models."""

    pass


def get_db() -> Generator[Session, None, None]:
    """Provide one atomic database transaction for each API request.

    Route handlers call ``database.commit()`` exactly once when their work is
    complete. If the handler raises *anything* before that point - a
    validation error, a constraint violation, a lock timeout or an unexpected
    bug - every change made during the request is rolled back, so the
    database never keeps a half-finished operation.
    """

    database = SessionLocal()

    try:
        yield database
    except BaseException:
        database.rollback()
        raise
    finally:
        # Closing also rolls back anything that was never committed.
        database.close()


@contextmanager
def snapshot_session(*, read_only: bool = True) -> Iterator[Session]:
    """Open a REPEATABLE READ transaction that sees one consistent snapshot.

    Every query inside the block sees the database exactly as it was when the
    first query ran, even while other users keep marking attendance. Used for
    backups and multi-table exports so their data is internally consistent.
    """

    connection = engine.connect().execution_options(
        isolation_level="REPEATABLE READ",
        postgresql_readonly=read_only,
    )
    database = Session(bind=connection, autoflush=False, expire_on_commit=False)

    try:
        yield database
        database.commit()
    except BaseException:
        database.rollback()
        raise
    finally:
        database.close()
        connection.close()


def advisory_lock_key(name: str) -> int:
    """Return a stable signed 64-bit PostgreSQL advisory-lock key."""

    digest = hashlib.sha256(f"smartface:{name}".encode("utf-8")).digest()
    return int.from_bytes(digest[:8], "big", signed=True)


def advisory_lock(database: Session, name: str) -> None:
    """Serialize a critical section until the current transaction ends.

    ``pg_advisory_xact_lock`` is released automatically on COMMIT or
    ROLLBACK, so the lock can never leak. Used for application-wide
    invariants that are not tied to one row, such as "there is always at
    least one active teacher" or "the first teacher is created only once".
    """

    database.execute(
        text("SELECT pg_advisory_xact_lock(:key)"),
        {"key": advisory_lock_key(name)},
    )


def verify_durability_settings() -> dict[str, str]:
    """Return the PostgreSQL settings that make commits durable."""

    names = (
        "synchronous_commit",
        "fsync",
        "full_page_writes",
        "wal_level",
        "default_transaction_isolation",
        "server_version",
    )

    with engine.connect() as connection:
        rows = connection.execute(
            text("SELECT name, setting FROM pg_settings WHERE name = ANY(:names)"),
            {"names": list(names)},
        ).all()
        session_isolation = connection.execute(
            text("SHOW transaction_isolation")
        ).scalar_one()
        session_sync = connection.execute(
            text("SHOW synchronous_commit")
        ).scalar_one()

    settings = {name: value for name, value in rows}
    settings["session_transaction_isolation"] = session_isolation
    settings["session_synchronous_commit"] = session_sync
    return settings
