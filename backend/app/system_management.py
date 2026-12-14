"""System settings, audit review and teacher-controlled backup exports."""

from __future__ import annotations

import base64
import json
import os
import re
import shutil
import zipfile
from datetime import date, datetime, timezone
from decimal import Decimal
from pathlib import Path
from typing import Any

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Query,
    status,
)
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.auth_security import require_teacher
from app.database import Base, get_db, snapshot_session
from app.models import (
    AppUser,
    AttendanceRecord,
    AttendanceSession,
    AuditLog,
    FaceProfile,
    RecognitionSetting,
    Student,
    SystemSetting,
)


router = APIRouter(
    prefix="/api/system",
    tags=["System Management"],
)

BACKEND_ROOT = Path(__file__).resolve().parents[1]
STORAGE_ROOT = BACKEND_ROOT / "storage"
FACE_STORAGE_ROOT = STORAGE_ROOT / "faces"
BACKUP_ROOT = STORAGE_ROOT / "backups"

BACKUP_FILENAME_PATTERN = re.compile(
    r"^smartface-backup-\d{8}-\d{6}(?:-\d+)?\.zip$"
)
ALLOWED_PAGE_SIZES = {10, 20, 50}


class SystemSettingsPayload(BaseModel):
    institution_name: str = Field(min_length=2, max_length=160)
    timezone_name: str = Field(min_length=2, max_length=80)
    default_attendance_threshold: float = Field(ge=1, le=99)
    backup_retention_count: int = Field(ge=1, le=50)
    include_face_images_in_backup: bool = False


class BackupCreatePayload(BaseModel):
    include_face_images: bool | None = None


def get_or_create_settings(
    database: Session,
    *,
    for_update: bool = False,
) -> SystemSetting:
    """Return the singleton system-settings row (seeded at startup).

    Never commits: the caller's transaction decides whether changes persist.
    """

    statement = select(SystemSetting).where(SystemSetting.id == 1)
    if for_update:
        statement = statement.with_for_update()

    settings = database.scalar(statement)

    if settings is None:
        settings = SystemSetting(
            id=1,
            institution_name="SmartFace University",
            timezone_name="Asia/Karachi",
            default_attendance_threshold=75.0,
            backup_retention_count=10,
            include_face_images_in_backup=False,
        )
        database.add(settings)
        database.flush()

    return settings


def serialize_settings(settings: SystemSetting) -> dict[str, object]:
    return {
        "id": settings.id,
        "institution_name": settings.institution_name,
        "timezone_name": settings.timezone_name,
        "default_attendance_threshold": (
            settings.default_attendance_threshold
        ),
        "backup_retention_count": settings.backup_retention_count,
        "include_face_images_in_backup": (
            settings.include_face_images_in_backup
        ),
        "updated_by_user_id": settings.updated_by_user_id,
        "updated_at": settings.updated_at.isoformat(),
    }


def folder_size(path: Path) -> int:
    if not path.exists():
        return 0

    return sum(
        file_path.stat().st_size
        for file_path in path.rglob("*")
        if file_path.is_file()
    )


def human_file_record(path: Path) -> dict[str, object]:
    stat = path.stat()

    return {
        "filename": path.name,
        "size_bytes": stat.st_size,
        "created_at": datetime.fromtimestamp(
            stat.st_mtime,
            tz=timezone.utc,
        ).isoformat(),
        "includes_face_images": backup_includes_face_images(path),
    }


def backup_includes_face_images(path: Path) -> bool:
    try:
        with zipfile.ZipFile(path, "r") as archive:
            return any(
                name.startswith("face_images/")
                for name in archive.namelist()
            )
    except (OSError, zipfile.BadZipFile):
        return False


def ensure_backup_root() -> None:
    BACKUP_ROOT.mkdir(parents=True, exist_ok=True)


def validate_backup_filename(filename: str) -> Path:
    if not BACKUP_FILENAME_PATTERN.fullmatch(filename):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Backup file was not found.",
        )

    path = BACKUP_ROOT / filename

    if not path.is_file():
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Backup file was not found.",
        )

    return path


def json_safe_value(value: Any) -> Any:
    if value is None:
        return None

    if isinstance(value, (datetime, date)):
        return value.isoformat()

    if isinstance(value, Decimal):
        return str(value)

    if isinstance(value, bytes):
        return {
            "__type__": "bytes",
            "base64": base64.b64encode(value).decode("ascii"),
        }

    if isinstance(value, Path):
        return str(value)

    if isinstance(value, (str, int, float, bool, list, dict)):
        return value

    return str(value)


def serialize_table_rows(
    database: Session,
    table,
) -> list[dict[str, Any]]:
    rows = database.execute(
        select(table)
    ).mappings().all()

    output: list[dict[str, Any]] = []

    for row in rows:
        item: dict[str, Any] = {}

        for key, value in row.items():
            if table.name == "app_users" and key == "password_hash":
                item[key] = "__excluded_from_portable_backup__"
            else:
                item[key] = json_safe_value(value)

        output.append(item)

    return output


def unique_backup_path() -> Path:
    ensure_backup_root()

    stamp = datetime.now().strftime("%Y%m%d-%H%M%S")
    candidate = BACKUP_ROOT / f"smartface-backup-{stamp}.zip"
    counter = 1

    while candidate.exists():
        candidate = (
            BACKUP_ROOT
            / f"smartface-backup-{stamp}-{counter}.zip"
        )
        counter += 1

    return candidate


def enforce_backup_retention(retention_count: int) -> None:
    backups = sorted(
        BACKUP_ROOT.glob("smartface-backup-*.zip"),
        key=lambda item: item.stat().st_mtime,
        reverse=True,
    )

    for old_backup in backups[retention_count:]:
        old_backup.unlink(missing_ok=True)


def list_backup_records() -> list[dict[str, object]]:
    ensure_backup_root()

    backups = sorted(
        BACKUP_ROOT.glob("smartface-backup-*.zip"),
        key=lambda item: item.stat().st_mtime,
        reverse=True,
    )

    return [
        human_file_record(path)
        for path in backups
        if path.is_file()
    ]


@router.get("/overview")
def get_system_overview(
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    settings = get_or_create_settings(database)
    recognition_settings = database.get(RecognitionSetting, 1)

    return {
        "settings": serialize_settings(settings),
        "counts": {
            "students": database.scalar(
                select(func.count(Student.id))
            ) or 0,
            "registered_face_profiles": database.scalar(
                select(func.count(FaceProfile.id)).where(
                    FaceProfile.status == "registered"
                )
            ) or 0,
            "attendance_sessions": database.scalar(
                select(func.count(AttendanceSession.id))
            ) or 0,
            "attendance_records": database.scalar(
                select(func.count(AttendanceRecord.id))
            ) or 0,
            "active_accounts": database.scalar(
                select(func.count(AppUser.id)).where(
                    AppUser.is_active.is_(True)
                )
            ) or 0,
            "audit_events": database.scalar(
                select(func.count(AuditLog.id))
            ) or 0,
        },
        "storage": {
            "face_storage_bytes": folder_size(FACE_STORAGE_ROOT),
            "backup_storage_bytes": folder_size(BACKUP_ROOT),
            "backup_count": len(list_backup_records()),
        },
        "recognition": {
            "threshold": (
                recognition_settings.recognition_threshold
                if recognition_settings
                else 0.50
            ),
            "ambiguity_margin": (
                recognition_settings.ambiguity_margin
                if recognition_settings
                else 0.05
            ),
            "is_calibrated": (
                recognition_settings.is_calibrated
                if recognition_settings
                else False
            ),
        },
    }


@router.get("/settings")
def get_system_settings(
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    return {
        "settings": serialize_settings(
            get_or_create_settings(database)
        )
    }


@router.patch("/settings")
def update_system_settings(
    payload: SystemSettingsPayload,
    current_teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    settings = get_or_create_settings(database, for_update=True)

    settings.institution_name = " ".join(
        payload.institution_name.strip().split()
    )
    settings.timezone_name = payload.timezone_name.strip()
    settings.default_attendance_threshold = (
        payload.default_attendance_threshold
    )
    settings.backup_retention_count = (
        payload.backup_retention_count
    )
    settings.include_face_images_in_backup = (
        payload.include_face_images_in_backup
    )
    settings.updated_by_user_id = current_teacher.id

    database.commit()
    database.refresh(settings)

    enforce_backup_retention(
        settings.backup_retention_count
    )

    return {
        "message": "System settings updated successfully.",
        "settings": serialize_settings(settings),
    }


@router.get("/audit-logs")
def get_audit_logs(
    search: str | None = Query(default=None, max_length=120),
    method: str | None = Query(default=None, max_length=10),
    result: str | None = Query(default=None, pattern="^(all|success|error)$"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=20),
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    if page_size not in ALLOWED_PAGE_SIZES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Page size must be 10, 20 or 50.",
        )

    statement = select(AuditLog)

    if search and search.strip():
        search_value = f"%{search.strip()}%"
        statement = statement.where(
            or_(
                AuditLog.actor_name.ilike(search_value),
                AuditLog.actor_email.ilike(search_value),
                AuditLog.path.ilike(search_value),
                AuditLog.description.ilike(search_value),
            )
        )

    if method:
        statement = statement.where(
            AuditLog.method == method.strip().upper()
        )

    if result == "success":
        statement = statement.where(
            AuditLog.status_code < 400
        )
    elif result == "error":
        statement = statement.where(
            AuditLog.status_code >= 400
        )

    total = database.scalar(
        select(func.count()).select_from(
            statement.subquery()
        )
    ) or 0

    total_pages = max(
        (total + page_size - 1) // page_size,
        1,
    )
    safe_page = min(page, total_pages)

    items = database.scalars(
        statement.order_by(
            AuditLog.created_at.desc()
        )
        .offset((safe_page - 1) * page_size)
        .limit(page_size)
    ).all()

    return {
        "total": total,
        "page": safe_page,
        "page_size": page_size,
        "total_pages": total_pages,
        "items": [
            {
                "id": item.id,
                "user_id": item.user_id,
                "actor_name": item.actor_name,
                "actor_email": item.actor_email,
                "actor_role": item.actor_role,
                "action": item.action,
                "method": item.method,
                "path": item.path,
                "query_string": item.query_string,
                "status_code": item.status_code,
                "resource_type": item.resource_type,
                "resource_id": item.resource_id,
                "description": item.description,
                "ip_address": item.ip_address,
                "duration_ms": item.duration_ms,
                "created_at": item.created_at.isoformat(),
            }
            for item in items
        ],
    }


@router.get("/backups")
def get_backups(
    _teacher: AppUser = Depends(require_teacher),
):
    items = list_backup_records()

    return {
        "total": len(items),
        "items": items,
    }


@router.post(
    "/backups",
    status_code=status.HTTP_201_CREATED,
)
def create_backup(
    payload: BackupCreatePayload,
    current_teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    settings = get_or_create_settings(database)
    include_face_images = (
        payload.include_face_images
        if payload.include_face_images is not None
        else settings.include_face_images_in_backup
    )

    backup_path = unique_backup_path()
    temporary_path = backup_path.with_suffix(".zip.part")

    table_counts: dict[str, int] = {}

    try:
        # Isolation: every table is read from ONE REPEATABLE READ snapshot,
        # so attendance marked while the backup runs can never produce a
        # backup where, e.g., a record exists but its session does not.
        with snapshot_session() as snapshot, zipfile.ZipFile(
            temporary_path,
            "w",
            compression=zipfile.ZIP_DEFLATED,
        ) as archive:
            snapshot_taken_at = snapshot.execute(
                select(func.now())
            ).scalar_one()

            for table in Base.metadata.sorted_tables:
                rows = serialize_table_rows(
                    snapshot,
                    table,
                )
                table_counts[table.name] = len(rows)

                archive.writestr(
                    f"tables/{table.name}.json",
                    json.dumps(
                        rows,
                        ensure_ascii=False,
                        indent=2,
                    ),
                )

            manifest = {
                "format": "smartface-portable-backup-v1",
                "created_at": datetime.now(
                    timezone.utc
                ).isoformat(),
                "snapshot_taken_at": snapshot_taken_at.isoformat(),
                "snapshot_isolation": "REPEATABLE READ",
                "created_by": {
                    "id": current_teacher.id,
                    "name": current_teacher.full_name,
                    "email": current_teacher.email,
                    "role": current_teacher.role,
                },
                "institution_name": settings.institution_name,
                "timezone_name": settings.timezone_name,
                "includes_face_images": include_face_images,
                "password_hashes_included": False,
                "secrets_included": False,
                "table_counts": table_counts,
            }

            archive.writestr(
                "manifest.json",
                json.dumps(
                    manifest,
                    ensure_ascii=False,
                    indent=2,
                ),
            )

            if include_face_images and FACE_STORAGE_ROOT.exists():
                for image_path in FACE_STORAGE_ROOT.rglob("*"):
                    if image_path.is_file():
                        archive.write(
                            image_path,
                            Path("face_images")
                            / image_path.relative_to(
                                FACE_STORAGE_ROOT
                            ),
                        )

        # Durability: flush the archive to disk before it becomes visible
        # under its final name, then publish it with an atomic rename.
        with open(temporary_path, "r+b") as written_file:
            os.fsync(written_file.fileno())
        temporary_path.replace(backup_path)
        enforce_backup_retention(
            settings.backup_retention_count
        )

    except Exception as exc:
        temporary_path.unlink(missing_ok=True)
        backup_path.unlink(missing_ok=True)

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail=(
                "The backup could not be created and no partial file was kept. "
                "Check that there is enough free disk space and try again."
            ),
        ) from exc

    return {
        "message": "Backup created successfully.",
        "backup": human_file_record(backup_path),
        "table_counts": table_counts,
    }


@router.get("/backups/{filename}/download")
def download_backup(
    filename: str,
    _teacher: AppUser = Depends(require_teacher),
):
    path = validate_backup_filename(filename)

    return FileResponse(
        path,
        media_type="application/zip",
        filename=path.name,
    )


@router.delete("/backups/{filename}")
def delete_backup(
    filename: str,
    _teacher: AppUser = Depends(require_teacher),
):
    path = validate_backup_filename(filename)
    path.unlink()

    return {
        "message": "Backup deleted successfully.",
    }
