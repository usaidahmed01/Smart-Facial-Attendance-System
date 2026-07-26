"""Teacher-only SmartFace QA readiness diagnostics."""

from __future__ import annotations

import os
import platform
import sys
from datetime import datetime, timezone
from pathlib import Path
from tempfile import NamedTemporaryFile
from typing import Literal

from fastapi import APIRouter, Depends
from sqlalchemy import inspect, select, text
from sqlalchemy.orm import Session

from app.auth_security import require_teacher
from app.database import Base, engine, get_db
from app.face_enrollment import (
    FACE_STORAGE_ROOT,
    MODEL_DIRECTORY,
)
from app.models import AppUser


router = APIRouter(
    prefix="/api/diagnostics",
    tags=["QA Diagnostics"],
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
        return True, str(path)

    except OSError as exc:
        return False, f"{path}: {type(exc).__name__}: {exc}"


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
                "path": str(path),
            }
        )

    return missing, files


@router.get("/overview")
def get_diagnostics_overview(
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    checks: list[dict[str, object]] = []

    # Database connectivity.
    try:
        database.execute(text("SELECT 1"))
        checks.append(
            diagnostic_check(
                key="database",
                label="PostgreSQL Connection",
                status_value="ready",
                message="The backend can query PostgreSQL.",
                critical=True,
            )
        )
    except Exception as exc:
        checks.append(
            diagnostic_check(
                key="database",
                label="PostgreSQL Connection",
                status_value="error",
                message=(
                    f"{type(exc).__name__}: {exc}"
                ),
                critical=True,
            )
        )

    # Table readiness.
    try:
        existing_tables = set(
            inspect(engine).get_table_names()
        )
        expected_tables = {
            table.name
            for table in Base.metadata.sorted_tables
        }
        missing_tables = sorted(
            expected_tables - existing_tables
        )

        checks.append(
            diagnostic_check(
                key="database_tables",
                label="Database Tables",
                status_value=(
                    "error" if missing_tables else "ready"
                ),
                message=(
                    f"{len(missing_tables)} expected table(s) are missing."
                    if missing_tables
                    else (
                        f"All {len(expected_tables)} imported "
                        "SmartFace tables exist."
                    )
                ),
                critical=True,
                details={
                    "expected_count": len(expected_tables),
                    "existing_count": len(existing_tables),
                    "missing_tables": missing_tables,
                },
            )
        )
    except Exception as exc:
        checks.append(
            diagnostic_check(
                key="database_tables",
                label="Database Tables",
                status_value="error",
                message=f"{type(exc).__name__}: {exc}",
                critical=True,
            )
        )

    # Face AI models.
    missing_face_models, face_models = file_check(
        MODEL_DIRECTORY,
        REQUIRED_FACE_MODELS,
    )
    checks.append(
        diagnostic_check(
            key="face_models",
            label="SCRFD + ArcFace Models",
            status_value=(
                "error" if missing_face_models else "ready"
            ),
            message=(
                "Required face AI models are available."
                if not missing_face_models
                else (
                    "Missing model files: "
                    + ", ".join(missing_face_models)
                )
            ),
            critical=True,
            details={
                "model_directory": str(MODEL_DIRECTORY),
                "files": face_models,
            },
        )
    )

    # Liveness models.
    missing_liveness_models, liveness_models = file_check(
        LIVENESS_MODEL_ROOT,
        REQUIRED_LIVENESS_MODELS,
    )
    checks.append(
        diagnostic_check(
            key="liveness_models",
            label="Liveness Models",
            status_value=(
                "error"
                if missing_liveness_models
                else "ready"
            ),
            message=(
                "Active and passive liveness models are available."
                if not missing_liveness_models
                else (
                    "Missing liveness files: "
                    + ", ".join(missing_liveness_models)
                )
            ),
            critical=True,
            details={
                "model_directory": str(LIVENESS_MODEL_ROOT),
                "files": liveness_models,
            },
        )
    )

    # Writable biometric storage.
    face_write_ready, face_write_detail = test_write_access(
        FACE_STORAGE_ROOT
    )
    checks.append(
        diagnostic_check(
            key="face_storage",
            label="Face Enrollment Storage",
            status_value=(
                "ready" if face_write_ready else "error"
            ),
            message=(
                "The backend can write enrollment files."
                if face_write_ready
                else face_write_detail
            ),
            critical=True,
            details={
                "path": str(FACE_STORAGE_ROOT),
            },
        )
    )

    # Writable backup storage.
    backup_write_ready, backup_write_detail = test_write_access(
        BACKUP_ROOT
    )
    checks.append(
        diagnostic_check(
            key="backup_storage",
            label="Backup Storage",
            status_value=(
                "ready" if backup_write_ready else "warning"
            ),
            message=(
                "The backend can create local backup files."
                if backup_write_ready
                else backup_write_detail
            ),
            critical=False,
            details={
                "path": str(BACKUP_ROOT),
            },
        )
    )

    # JWT secret readiness.
    jwt_secret = os.getenv(
        "SMARTFACE_JWT_SECRET",
        "",
    ).strip()
    jwt_ready = len(jwt_secret) >= 32
    checks.append(
        diagnostic_check(
            key="jwt_secret",
            label="Authentication Secret",
            status_value=(
                "ready" if jwt_ready else "error"
            ),
            message=(
                "The JWT signing secret is configured."
                if jwt_ready
                else (
                    "SMARTFACE_JWT_SECRET is missing "
                    "or shorter than 32 characters."
                )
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
            label="Active Teacher Account",
            status_value=(
                "ready"
                if active_teachers is not None
                else "error"
            ),
            message=(
                "At least one active Teacher account exists."
                if active_teachers is not None
                else "No active Teacher account was found."
            ),
            critical=True,
        )
    )

    critical_errors = [
        check
        for check in checks
        if check["critical"]
        and check["status"] == "error"
    ]
    warnings = [
        check
        for check in checks
        if check["status"] == "warning"
    ]

    overall_status = (
        "error"
        if critical_errors
        else "warning"
        if warnings
        else "ready"
    )

    return {
        "status": overall_status,
        "generated_at": datetime.now(
            timezone.utc
        ).isoformat(),
        "summary": {
            "total_checks": len(checks),
            "ready": sum(
                1
                for check in checks
                if check["status"] == "ready"
            ),
            "warnings": len(warnings),
            "errors": sum(
                1
                for check in checks
                if check["status"] == "error"
            ),
            "critical_errors": len(critical_errors),
        },
        "runtime": {
            "python_version": sys.version.split()[0],
            "platform": platform.platform(),
            "backend_root": str(BACKEND_ROOT),
        },
        "checks": checks,
    }
