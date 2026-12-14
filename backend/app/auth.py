"""Teacher and read-only Viewer authentication APIs."""

from __future__ import annotations

from datetime import datetime, timezone
from threading import Lock
from time import monotonic
from typing import Literal

from fastapi import (
    APIRouter,
    Depends,
    HTTPException,
    Request,
    Response,
    status,
)
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.auth_security import (
    clear_auth_cookies,
    get_current_user,
    hash_password,
    require_teacher,
    serialize_user,
    set_auth_cookies,
    verify_password,
)
from app.database import advisory_lock, get_db
from app.models import AppUser


router = APIRouter(prefix="/api/auth", tags=["Authentication"])

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_SECONDS = 5 * 60
FAILED_LOGINS: dict[str, dict[str, float | int]] = {}
FAILED_LOGIN_LOCK = Lock()


class LoginPayload(BaseModel):
    email: str = Field(min_length=5, max_length=150)
    password: str = Field(min_length=8, max_length=200)


class BootstrapPayload(LoginPayload):
    full_name: str = Field(min_length=2, max_length=120)


class UserCreatePayload(BootstrapPayload):
    role: Literal["teacher", "viewer"] = "viewer"


class UserStatusPayload(BaseModel):
    is_active: bool


class PasswordChangePayload(BaseModel):
    current_password: str = Field(min_length=8, max_length=200)
    new_password: str = Field(min_length=8, max_length=200)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def normalize_name(name: str) -> str:
    return " ".join(name.strip().split())


def validate_email(email: str) -> str:
    normalized = normalize_email(email)

    if (
        "@" not in normalized
        or normalized.startswith("@")
        or normalized.endswith("@")
        or "." not in normalized.split("@")[-1]
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Enter a valid email address.",
        )

    return normalized


def login_key(request: Request, email: str) -> str:
    client_ip = request.client.host if request.client else "unknown"
    return f"{client_ip}:{email}"


def ensure_not_locked(key: str) -> None:
    now = monotonic()

    with FAILED_LOGIN_LOCK:
        record = FAILED_LOGINS.get(key)

        if not record:
            return

        locked_until = float(record.get("locked_until", 0))

        if locked_until > now:
            remaining = max(int(locked_until - now), 1)
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail=(
                    "Too many failed login attempts. "
                    f"Try again in about {remaining} seconds."
                ),
            )

        if locked_until:
            FAILED_LOGINS.pop(key, None)


def record_failed_login(key: str) -> None:
    now = monotonic()

    with FAILED_LOGIN_LOCK:
        record = FAILED_LOGINS.setdefault(
            key,
            {"attempts": 0, "locked_until": 0},
        )
        record["attempts"] = int(record["attempts"]) + 1

        if int(record["attempts"]) >= MAX_FAILED_ATTEMPTS:
            record["locked_until"] = now + LOCKOUT_SECONDS


def clear_failed_login(key: str) -> None:
    with FAILED_LOGIN_LOCK:
        FAILED_LOGINS.pop(key, None)


def create_account(
    database: Session,
    *,
    full_name: str,
    email: str,
    password: str,
    role: Literal["teacher", "viewer"],
) -> AppUser:
    normalized_email = validate_email(email)

    existing = database.scalar(
        select(AppUser).where(
            func.lower(AppUser.email) == normalized_email
        )
    )

    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An account with this email already exists.",
        )

    user = AppUser(
        full_name=normalize_name(full_name),
        email=normalized_email,
        password_hash=hash_password(password),
        role=role,
        is_active=True,
    )
    database.add(user)
    # Flush (not commit): the caller decides when the whole operation is
    # complete. A duplicate email raced in by another request is rejected
    # here by the uq_app_users_email constraint.
    database.flush()

    return user


@router.get("/status")
def get_auth_status(
    request: Request,
    database: Session = Depends(get_db),
):
    total_users = database.scalar(
        select(func.count(AppUser.id))
    ) or 0

    return {
        "bootstrap_required": total_users == 0,
        "has_session_cookie": bool(
            request.cookies.get("smartface_session")
        ),
    }


@router.post(
    "/bootstrap",
    status_code=status.HTTP_201_CREATED,
)
def bootstrap_first_teacher(
    payload: BootstrapPayload,
    response: Response,
    database: Session = Depends(get_db),
):
    # Isolation: only one first-teacher request can run this check-and-create
    # at a time. A second simultaneous request waits, then sees the account
    # created by the first and is refused.
    advisory_lock(database, "bootstrap-first-teacher")

    total_users = database.scalar(
        select(func.count(AppUser.id))
    ) or 0

    if total_users > 0:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=(
                "SmartFace has already been initialized. "
                "Sign in with an existing teacher account."
            ),
        )

    teacher = create_account(
        database,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        role="teacher",
    )
    teacher.last_login_at = datetime.now(timezone.utc)
    # Atomicity: the account and its first sign-in are saved together.
    database.commit()
    database.refresh(teacher)

    set_auth_cookies(response, teacher)

    return {
        "message": "First teacher account created successfully.",
        "user": serialize_user(teacher),
    }


@router.post("/login")
def login(
    payload: LoginPayload,
    request: Request,
    response: Response,
    database: Session = Depends(get_db),
):
    email = validate_email(payload.email)
    key = login_key(request, email)
    ensure_not_locked(key)

    user = database.scalar(
        select(AppUser).where(
            func.lower(AppUser.email) == email
        )
    )

    verified = verify_password(
        payload.password,
        user.password_hash if user else None,
    )

    if user is None or not verified:
        record_failed_login(key)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Email or password is incorrect.",
        )

    if not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has been deactivated.",
        )

    clear_failed_login(key)

    user.last_login_at = datetime.now(timezone.utc)
    database.commit()
    database.refresh(user)

    set_auth_cookies(response, user)

    return {
        "message": "Signed in successfully.",
        "user": serialize_user(user),
    }


@router.post("/logout")
def logout(response: Response):
    clear_auth_cookies(response)

    return {
        "message": "Signed out successfully.",
    }


@router.get("/me")
def get_me(
    current_user: AppUser = Depends(get_current_user),
):
    return {
        "user": serialize_user(current_user),
    }


@router.patch("/password")
def change_password(
    payload: PasswordChangePayload,
    current_user: AppUser = Depends(get_current_user),
    database: Session = Depends(get_db),
):
    if not verify_password(
        payload.current_password,
        current_user.password_hash,
    ):
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Current password is incorrect.",
        )

    if payload.current_password == payload.new_password:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="New password must be different.",
        )

    current_user.password_hash = hash_password(
        payload.new_password
    )
    database.commit()

    return {
        "message": "Password changed successfully.",
    }


@router.get("/users")
def list_users(
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    users = database.scalars(
        select(AppUser).order_by(
            AppUser.role,
            AppUser.full_name,
        )
    ).all()

    return {
        "total": len(users),
        "teachers": sum(
            1 for user in users if user.role == "teacher"
        ),
        "viewers": sum(
            1 for user in users if user.role == "viewer"
        ),
        "items": [
            serialize_user(user)
            for user in users
        ],
    }


@router.post(
    "/users",
    status_code=status.HTTP_201_CREATED,
)
def create_user(
    payload: UserCreatePayload,
    _teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    user = create_account(
        database,
        full_name=payload.full_name,
        email=payload.email,
        password=payload.password,
        role=payload.role,
    )
    database.commit()
    database.refresh(user)

    return {
        "message": (
            f"{payload.role.title()} account created successfully."
        ),
        "user": serialize_user(user),
    }


@router.patch("/users/{user_id}/status")
def update_user_status(
    user_id: int,
    payload: UserStatusPayload,
    current_teacher: AppUser = Depends(require_teacher),
    database: Session = Depends(get_db),
):
    # Isolation: serialize account activation changes so two teachers who
    # deactivate each other at the same moment cannot leave SmartFace with
    # zero active teachers (a classic "write skew" anomaly).
    advisory_lock(database, "account-status-change")

    target = database.scalar(
        select(AppUser)
        .where(AppUser.id == user_id)
        .execution_options(populate_existing=True)
    )

    if target is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Account was not found.",
        )

    if target.id == current_teacher.id and not payload.is_active:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="You cannot deactivate your own account.",
        )

    if (
        target.role == "teacher"
        and target.is_active
        and not payload.is_active
    ):
        active_teacher_count = database.scalar(
            select(func.count(AppUser.id)).where(
                AppUser.role == "teacher",
                AppUser.is_active.is_(True),
            )
        ) or 0

        if active_teacher_count <= 1:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=(
                    "At least one active teacher account is required."
                ),
            )

    target.is_active = payload.is_active
    database.commit()
    database.refresh(target)

    return {
        "message": (
            "Account activated successfully."
            if target.is_active
            else "Account deactivated successfully."
        ),
        "user": serialize_user(target),
    }
