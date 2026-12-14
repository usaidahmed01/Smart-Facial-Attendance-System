"""Teacher-only SmartFace system-health and data-integrity checks."""

from __future__ import annotations

import os
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from app.auth_security import require_teacher
from app.database import Base, engine, get_db, verify_durability_settings
from app.face_enrollment import (
    FACE_STORAGE_ROOT,
    MODEL_DIRECTORY,
)
from app.models import AppUser
from app.schema import constraint_inventory


router = APIRouter(
    prefix="/api/diagnostics",
    tags=["System Health"],
)

BACKEND_ROOT = Path(__file__).resolve().parents[1]
LIVENESS_MODEL_ROOT = BACKEND_ROOT / "models" / "liveness"
BACKUP_ROOT = BACKEND_ROOT / "storage" / "backups"

REQUIRED_FACE_MODELS = (
    "det_2.5g.onnx",
    "w600k_r50.onnx",
)

REQUIRED_LIVENESS_MODELS = (
    "face_landmarker.task",
    "2.7_80x80_MiniFASNetV2.pth",
    "4_0_0_80x80_MiniFASNetV1SE.pth",
)


def diagnostic_check(
    *,
    key: str,
    label: str,
    status_value: Literal["ready", "warning", "error"],
    message: str,
    critical: bool,
    details: dict[str, object] | None = None,
) -> dict[str, object]:
    return {
        "key": key,
        "label": label,
        "status": status_value,
        "message": message,
        "critical": critical,
        "details": details or {},
    }


def test_write_access(path: Path) -> tuple[bool, str]:
    try:
        path.mkdir(parents=True, exist_ok=True)

        with NamedTemporaryFile(
            mode="w",
            prefix=".smartface-write-test-",
            suffix=".tmp",
            dir=path,
            delete=False,
            encoding="utf-8",
        ) as handle:
            handle.write("SmartFace diagnostics")
            temporary_path = Path(handle.name)

        temporary_path.unlink(missing_ok=True)
        return True, "ok"

    except OSError:
        return False, "SmartFace cannot save files in its storage folder. Check folder permissions and free disk space."


def file_check(
    root: Path,
    filenames: tuple[str, ...],
) -> tuple[list[str], list[dict[str, object]]]:
    missing: list[str] = []
    files: list[dict[str, object]] = []

    for filename in filenames:
        path = root / filename

        if not path.is_file() or path.stat().st_size <= 0:
            missing.append(filename)
            continue

        files.append(
            {
                "name": filename,
                "size_bytes": path.stat().st_size,
            }
        )

    return missing, files


@router.get("/overview")
def get_diagnostics_overview(
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    checks: list[dict[str, object]] = []
    acid: dict[str, object] = {}

    # Database connectivity.
    try:
        database.execute(text("SELECT 1"))
        checks.append(
            diagnostic_check(
                key="database",
                label="Database Connection",
                status_value="ready",
                message="SmartFace is connected to its database.",
                critical=True,
            )
        )
    except Exception:
        checks.append(
            diagnostic_check(
                key="database",
                label="Database Connection",
                status_value="error",
                message="SmartFace cannot reach its database. Make sure the database service is running.",
                critical=True,
            )
        )

    # Table readiness.
    try:
        existing_tables = set(inspect(engine).get_table_names())
        expected_tables = {table.name for table in Base.metadata.sorted_tables}
        missing_tables = sorted(expected_tables - existing_tables)

        checks.append(
            diagnostic_check(
                key="database_tables",
                label="Data Storage Tables",
                status_value="error" if missing_tables else "ready",
                message=(
                    f"{len(missing_tables)} storage table(s) are missing. Restart SmartFace to create them."
                    if missing_tables
                    else f"All {len(expected_tables)} storage tables are in place."
                ),
                critical=True,
                details={"missing_tables": missing_tables} if missing_tables else {},
            )
        )
    except Exception:
        checks.append(
            diagnostic_check(
                key="database_tables",
                label="Data Storage Tables",
                status_value="error",
                message="The storage tables could not be checked.",
                critical=True,
            )
        )

    # ACID: integrity rules and durability settings.
    try:
        inventory = constraint_inventory()
        durability = verify_durability_settings()

        durable = (
            durability.get("session_synchronous_commit") == "on"
            and durability.get("fsync") == "on"
            and durability.get("full_page_writes") == "on"
        )
        integrity_ok = (
            inventory["check_constraints"] > 0
            and inventory["foreign_keys"] > 0
            and inventory["not_validated"] == 0
        )

        acid = {
            "atomicity": {
                "status": "ready",
                "summary": "Every change runs in a single all-or-nothing transaction.",
            },
            "consistency": {
                "status": "ready" if integrity_ok else "warning",
                "summary": (
                    f"{inventory['check_constraints']} validation rules, "
                    f"{inventory['foreign_keys']} relationships and "
                    f"{inventory['unique_constraints'] + inventory['partial_unique_indexes']} "
                    "uniqueness rules are enforced by the database."
                ),
                "inventory": inventory,
            },
            "isolation": {
                "status": "ready",
                "summary": (
                    "Read Committed by default, with row locks for attendance, "
                    "corrections and face enrollment, and Repeatable Read snapshots for backups."
                ),
                "default_level": durability.get("session_transaction_isolation", "").upper(),
            },
            "durability": {
                "status": "ready" if durable else "warning",
                "summary": (
                    "Saved changes are written to disk before SmartFace confirms them."
                    if durable
                    else "The database is not configured to flush every commit to disk."
                ),
                "settings": {
                    "synchronous_commit": durability.get("session_synchronous_commit"),
                    "fsync": durability.get("fsync"),
                    "full_page_writes": durability.get("full_page_writes"),
                    "wal_level": durability.get("wal_level"),
                },
            },
            "server_version": durability.get("server_version"),
        }

        checks.append(
            diagnostic_check(
                key="data_integrity",
                label="Data Integrity (ACID)",
                status_value="ready" if (durable and integrity_ok) else "warning",
                message=(
                    "Transactions, integrity rules, locking and durable commits are active."
                    if durable and integrity_ok
                    else "Some data-integrity protections need attention. See the ACID panel."
                ),
                critical=False,
            )
        )
    except Exception:
        checks.append(
            diagnostic_check(
                key="data_integrity",
                label="Data Integrity (ACID)",
                status_value="warning",
                message="Data-integrity settings could not be read.",
                critical=False,
            )
        )

    # Face recognition models.
    missing_face_models, _face_models = file_check(MODEL_DIRECTORY, REQUIRED_FACE_MODELS)
    checks.append(
        diagnostic_check(
            key="face_models",
            label="Face Recognition Engine",
            status_value="error" if missing_face_models else "ready",
            message=(
                "Face detection and recognition are installed."
                if not missing_face_models
                else "Face recognition files are missing. Run the AI model setup script, then restart SmartFace."
            ),
            critical=True,
        )
    )

    # Liveness models.
    missing_liveness_models, _liveness_models = file_check(
        LIVENESS_MODEL_ROOT, REQUIRED_LIVENESS_MODELS
    )
    checks.append(
        diagnostic_check(
            key="liveness_models",
            label="Liveness Check Engine",
            status_value="error" if missing_liveness_models else "ready",
            message=(
                "Head-movement and photo/screen spoof checks are installed."
                if not missing_liveness_models
                else "Liveness files are missing. Run the AI model setup script, then restart SmartFace."
            ),
            critical=True,
        )
    )

    # Writable biometric storage.
    face_write_ready, face_write_detail = test_write_access(FACE_STORAGE_ROOT)
    checks.append(
        diagnostic_check(
            key="face_storage",
            label="Face Photo Storage",
            status_value="ready" if face_write_ready else "error",
            message=(
                "Enrollment photos can be saved."
                if face_write_ready
                else face_write_detail
            ),
            critical=True,
        )
    )

    # Writable backup storage.
    backup_write_ready, backup_write_detail = test_write_access(BACKUP_ROOT)
    checks.append(
        diagnostic_check(
            key="backup_storage",
            label="Backup Storage",
            status_value="ready" if backup_write_ready else "warning",
            message=(
                "Backups can be created."
                if backup_write_ready
                else backup_write_detail
            ),
            critical=False,
        )
    )

    # Sign-in secret readiness.
    jwt_secret = os.getenv("SMARTFACE_JWT_SECRET", "").strip()
    jwt_ready = len(jwt_secret) >= 32
    checks.append(
        diagnostic_check(
            key="jwt_secret",
            label="Secure Sign-in",
            status_value="ready" if jwt_ready else "error",
            message=(
                "Sign-in sessions are protected with a strong secret key."
                if jwt_ready
                else "The sign-in secret key is missing or too short. Set SMARTFACE_JWT_SECRET in the server settings."
            ),
            critical=True,
        )
    )

    # Active teacher availability.
    active_teachers = database.scalar(
        select(AppUser).where(
            AppUser.role == "teacher",
            AppUser.is_active.is_(True),
        ).limit(1)
    )
    checks.append(
        diagnostic_check(
            key="teacher_account",
            label="Teacher Account",
            status_value="ready" if active_teachers is not None else "error",
            message=(
                "At least one active teacher account exists."
                if active_teachers is not None
                else "No active teacher account was found."
            ),
            critical=True,
        )
    )

    critical_errors = [
        check for check in checks if check["critical"] and check["status"] == "error"
    ]
    warnings = [check for check in checks if check["status"] == "warning"]

    overall_status = (
        "error" if critical_errors else "warning" if warnings else "ready"
    )

    return {
        "status": overall_status,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "summary": {
            "total_checks": len(checks),
            "ready": sum(1 for check in checks if check["status"] == "ready"),
            "warnings": len(warnings),
            "errors": sum(1 for check in checks if check["status"] == "error"),
            "critical_errors": len(critical_errors),
        },
        "acid": acid,
        "checks": checks,
    }
