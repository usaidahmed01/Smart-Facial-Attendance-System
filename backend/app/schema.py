"""Install and upgrade the SmartFace PostgreSQL schema at startup.

``Base.metadata.create_all`` only creates *missing tables*; it never adds new
constraints to a table that already exists. SmartFace databases created by
older versions therefore need an upgrade step. ``install_schema`` is fully
idempotent and runs every time the backend starts:

1. creates any missing tables;
2. adds every named CHECK / UNIQUE constraint and partial unique index that
   is declared in ``app.models`` but missing from the live database;
3. seeds the reference data (programs, semesters, curriculum and the two
   singleton settings rows).

All of it runs inside ONE transaction guarded by an advisory lock, so two
backend processes starting at the same time cannot interleave (Isolation),
and a failure leaves the schema exactly as it was (Atomicity).

If existing rows already break a new CHECK rule, the constraint is added as
``NOT VALID``: PostgreSQL then enforces it for every new or changed row while
the legacy rows are reported in ``SCHEMA_REPORT`` instead of blocking startup.
"""

from __future__ import annotations

import logging

from sqlalchemy import CheckConstraint, Connection, UniqueConstraint, text
from sqlalchemy.exc import DBAPIError
from sqlalchemy.schema import AddConstraint

from app.database import Base, advisory_lock_key, engine
from app.seed import seed_reference_data

# Import every model so its table is registered on Base.metadata.
import app.models  # noqa: F401


logger = logging.getLogger("smartface.schema")

SCHEMA_REPORT: dict[str, list[str]] = {
    "added_constraints": [],
    "added_indexes": [],
    "not_validated": [],
    "failed": [],
}


def existing_constraint_names(connection: Connection) -> set[str]:
    return set(
        connection.execute(
            text(
                """
                SELECT con.conname
                FROM pg_constraint AS con
                JOIN pg_namespace AS ns ON ns.oid = con.connamespace
                WHERE ns.nspname = current_schema()
                """
            )
        ).scalars()
    )


def existing_index_names(connection: Connection) -> set[str]:
    return set(
        connection.execute(
            text(
                "SELECT indexname FROM pg_indexes "
                "WHERE schemaname = current_schema()"
            )
        ).scalars()
    )


def add_missing_constraints(connection: Connection) -> None:
    constraints_present = existing_constraint_names(connection)
    indexes_present = existing_index_names(connection)

    for table in Base.metadata.sorted_tables:
        for constraint in table.constraints:
            if not isinstance(constraint, (CheckConstraint, UniqueConstraint)):
                continue

            name = constraint.name
            if not isinstance(name, str) or name in constraints_present:
                continue

            savepoint = connection.begin_nested()
            try:
                connection.execute(AddConstraint(constraint))
                savepoint.commit()
                SCHEMA_REPORT["added_constraints"].append(name)
                continue
            except DBAPIError as exc:
                savepoint.rollback()
                first_error = exc

            if isinstance(constraint, CheckConstraint):
                # Legacy rows violate the rule: enforce it for all future
                # writes and report the old rows instead of refusing to start.
                savepoint = connection.begin_nested()
                try:
                    sql = str(
                        AddConstraint(constraint).compile(dialect=connection.dialect)
                    )
                    connection.execute(text(f"{sql} NOT VALID"))
                    savepoint.commit()
                    SCHEMA_REPORT["not_validated"].append(name)
                    logger.warning(
                        "Constraint %s added as NOT VALID because existing rows "
                        "violate it.",
                        name,
                    )
                    continue
                except DBAPIError:
                    savepoint.rollback()

            SCHEMA_REPORT["failed"].append(name)
            logger.error("Could not add constraint %s: %s", name, first_error)

        for index in table.indexes:
            if index.name in indexes_present:
                continue

            savepoint = connection.begin_nested()
            try:
                index.create(connection)
                savepoint.commit()
                SCHEMA_REPORT["added_indexes"].append(str(index.name))
            except DBAPIError as exc:
                savepoint.rollback()
                SCHEMA_REPORT["failed"].append(str(index.name))
                logger.error("Could not create index %s: %s", index.name, exc)


def install_schema() -> dict[str, list[str]]:
    """Create, upgrade and seed the database in a single transaction."""

    for values in SCHEMA_REPORT.values():
        values.clear()

    with engine.begin() as connection:
        connection.execute(
            text("SELECT pg_advisory_xact_lock(:key)"),
            {"key": advisory_lock_key("schema-install")},
        )
        Base.metadata.create_all(bind=connection)
        add_missing_constraints(connection)
        seed_reference_data(connection)

    return SCHEMA_REPORT


def constraint_inventory() -> dict[str, int]:
    """Count the integrity rules PostgreSQL is enforcing for SmartFace."""

    with engine.connect() as connection:
        rows = connection.execute(
            text(
                """
                SELECT con.contype, count(*) AS total,
                       count(*) FILTER (WHERE NOT con.convalidated) AS not_valid
                FROM pg_constraint AS con
                JOIN pg_namespace AS ns ON ns.oid = con.connamespace
                WHERE ns.nspname = current_schema()
                GROUP BY con.contype
                """
            )
        ).all()
        partial_unique = connection.execute(
            text(
                "SELECT count(*) FROM pg_indexes "
                "WHERE schemaname = current_schema() AND indexname LIKE 'ux\\_%'"
            )
        ).scalar_one()

    labels = {
        "p": "primary_keys",
        "f": "foreign_keys",
        "u": "unique_constraints",
        "c": "check_constraints",
    }
    inventory = {label: 0 for label in labels.values()}
    not_valid = 0

    for contype, total, invalid in rows:
        if contype in labels:
            inventory[labels[contype]] = int(total)
        not_valid += int(invalid)

    inventory["partial_unique_indexes"] = int(partial_unique)
    inventory["not_validated"] = not_valid
    return inventory
