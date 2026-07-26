"""SmartFace authentication helpers and global role enforcement."""

from __future__ import annotations

import os
import re
from time import perf_counter
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse
from jwt.exceptions import InvalidTokenError
from pwdlib import PasswordHash
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database import SessionLocal, get_db
from app.models import AppUser, AuditLog


SESSION_COOKIE_NAME = "smartface_session"
ROLE_COOKIE_NAME = "smartface_role"
JWT_ALGORITHM = "HS256"
SESSION_HOURS = int(os.getenv("SMARTFACE_SESSION_HOURS", "8"))
COOKIE_SECURE = os.getenv("SMARTFACE_COOKIE_SECURE", "false").lower() == "true"

password_hash = PasswordHash.recommended()
DUMMY_PASSWORD_HASH = password_hash.hash("smartface-dummy-password")

PUBLIC_API_PATHS = {
    "/api/health",
    "/api/auth/status",
    "/api/auth/bootstrap",
    "/api/auth/login",
}

VIEWER_WRITE_ALLOWLIST = {
    "/api/auth/logout",
    "/api/auth/password",
}

VIEWER_BLOCKED_GET_PREFIXES = (
    "/api/face-enrollment",
    "/api/face-recognition",
    "/api/liveness",
    "/api/recognition-calibration",
    "/api/auth/users",
    "/api/system",
)


def get_jwt_secret() -> str:
    secret = os.getenv("SMARTFACE_JWT_SECRET", "").strip()

    if len(secret) < 32:
        raise RuntimeError(
            "SMARTFACE_JWT_SECRET is missing or too short. "
            "Generate a strong secret and add it to backend/.env."
        )

    return secret


def hash_password(password: str) -> str:
    return password_hash.hash(password)


def verify_password(password: str, stored_hash: str | None) -> bool:
    candidate_hash = stored_hash or DUMMY_PASSWORD_HASH

    try:
        verified = password_hash.verify(password, candidate_hash)
    except Exception:
        verified = False

    return bool(stored_hash) and verified


def create_session_token(user: AppUser) -> str:
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(hours=SESSION_HOURS)

    payload = {
        "sub": str(user.id),
        "email": user.email,
        "name": user.full_name,
        "role": user.role,
        "iat": now,
        "exp": expires_at,
    }

    return jwt.encode(
        payload,
        get_jwt_secret(),
        algorithm=JWT_ALGORITHM,
    )


def decode_session_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(
            token,
            get_jwt_secret(),
            algorithms=[JWT_ALGORITHM],
        )
    except (InvalidTokenError, RuntimeError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your SmartFace session is invalid or has expired.",
        ) from exc

    if payload.get("role") not in {"teacher", "viewer"}:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The session role is invalid.",
        )

    try:
        int(payload.get("sub"))
    except (TypeError, ValueError) as exc:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="The session user is invalid.",
        ) from exc

    return payload


def try_decode_session_token(token: str | None) -> dict[str, Any] | None:
    if not token:
        return None

    try:
        return decode_session_token(token)
    except HTTPException:
        return None


def serialize_user(user: AppUser) -> dict[str, object]:
    return {
        "id": user.id,
        "full_name": user.full_name,
        "email": user.email,
        "role": user.role,
        "is_active": user.is_active,
        "last_login_at": (
            user.last_login_at.isoformat()
            if user.last_login_at
            else None
        ),
        "created_at": user.created_at.isoformat(),
        "updated_at": (
            user.updated_at.isoformat()
            if user.updated_at
            else None
        ),
    }


def set_auth_cookies(response, user: AppUser) -> None:
    token = create_session_token(user)
    max_age = SESSION_HOURS * 60 * 60

    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        max_age=max_age,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )

    # This cookie is only an optimistic frontend-routing hint.
    # Backend permissions always come from the signed session token.
    response.set_cookie(
        key=ROLE_COOKIE_NAME,
        value=user.role,
        max_age=max_age,
        httponly=False,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
    )


def clear_auth_cookies(response) -> None:
    response.delete_cookie(
        key=SESSION_COOKIE_NAME,
        path="/",
        secure=COOKIE_SECURE,
        samesite="lax",
    )
    response.delete_cookie(
        key=ROLE_COOKIE_NAME,
        path="/",
        secure=COOKIE_SECURE,
        samesite="lax",
    )


def get_current_user(
    request: Request,
    database: Session = Depends(get_db),
) -> AppUser:
    token = request.cookies.get(SESSION_COOKIE_NAME)
    payload = decode_session_token(token or "")

    user = database.scalar(
        select(AppUser).where(
            AppUser.id == int(payload["sub"])
        )
    )

    if user is None or not user.is_active:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="This SmartFace account is unavailable.",
        )

    if user.role not in {"teacher", "viewer"}:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This account has an unsupported role.",
        )

    return user


def require_teacher(
    current_user: AppUser = Depends(get_current_user),
) -> AppUser:
    if current_user.role != "teacher":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Teacher access is required for this action.",
        )

    return current_user



WRITE_METHODS = {"POST", "PUT", "PATCH", "DELETE"}
RESOURCE_ID_PATTERN = re.compile(r"^\d+$")


def audit_action(method: str, path: str) -> str:
    lower_path = path.lower()

    if lower_path.endswith("/close"):
        return "closed"
    if "finalize" in lower_path:
        return "finalized"
    if "apply" in lower_path:
        return "applied"
    if "reset" in lower_path:
        return "reset"

    return {
        "POST": "created",
        "PUT": "replaced",
        "PATCH": "updated",
        "DELETE": "deleted",
    }.get(method, "changed")


def audit_resource(path: str) -> tuple[str | None, int | None]:
    segments = [
        segment
        for segment in path.split("/")
        if segment and segment != "api"
    ]

    resource_type = segments[0] if segments else None
    resource_id = None

    for segment in segments[1:]:
        if RESOURCE_ID_PATTERN.fullmatch(segment):
            resource_id = int(segment)
            break

    return resource_type, resource_id


def save_audit_log(
    *,
    payload: dict[str, Any],
    request: Request,
    method: str,
    path: str,
    status_code: int,
    duration_ms: int,
) -> None:
    resource_type, resource_id = audit_resource(path)
    action = audit_action(method, path)

    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        user_id = None

    try:
        with SessionLocal() as database:
            database.add(
                AuditLog(
                    user_id=user_id,
                    actor_name=str(payload.get("name") or "Unknown user"),
                    actor_email=str(payload.get("email") or "Unknown email"),
                    actor_role=str(payload.get("role") or "unknown"),
                    action=action,
                    method=method,
                    path=path,
                    query_string=(
                        request.url.query[:500]
                        if request.url.query
                        else None
                    ),
                    status_code=status_code,
                    resource_type=resource_type,
                    resource_id=resource_id,
                    description=f"{method} {path}",
                    ip_address=(
                        request.client.host
                        if request.client
                        else None
                    ),
                    duration_ms=duration_ms,
                )
            )
            database.commit()
    except Exception:
        # Auditing must never break the requested application action.
        return


def viewer_can_read_path(path: str) -> bool:
    if path == "/api/attendance-sessions/summary":
        return True

    if path.startswith("/api/attendance-sessions"):
        return False

    return not path.startswith(VIEWER_BLOCKED_GET_PREFIXES)


async def enforce_authentication(request: Request, call_next):
    """Protect all current and future SmartFace API endpoints centrally."""

    path = request.url.path
    method = request.method.upper()

    if method == "OPTIONS":
        return await call_next(request)

    if not path.startswith("/api"):
        return await call_next(request)

    if path in PUBLIC_API_PATHS:
        return await call_next(request)

    payload = try_decode_session_token(
        request.cookies.get(SESSION_COOKIE_NAME)
    )

    if payload is None:
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={
                "detail": "Sign in to continue using SmartFace."
            },
        )

    try:
        user_id = int(payload["sub"])
    except (KeyError, TypeError, ValueError):
        return JSONResponse(
            status_code=status.HTTP_401_UNAUTHORIZED,
            content={"detail": "The SmartFace session user is invalid."},
        )

    with SessionLocal() as database:
        session_user = database.scalar(
            select(AppUser).where(AppUser.id == user_id)
        )

        if session_user is None or not session_user.is_active:
            response = JSONResponse(
                status_code=status.HTTP_401_UNAUTHORIZED,
                content={"detail": "This SmartFace account is unavailable."},
            )
            clear_auth_cookies(response)
            return response

        role = session_user.role
        payload["role"] = role
        payload["name"] = session_user.full_name
        payload["email"] = session_user.email

    request.state.auth_user = payload

    if role == "viewer":
        if method in {"GET", "HEAD"}:
            if not viewer_can_read_path(path):
                return JSONResponse(
                    status_code=status.HTTP_403_FORBIDDEN,
                    content={
                        "detail": (
                            "Viewer accounts cannot access this "
                            "operational module."
                        )
                    },
                )
        elif path not in VIEWER_WRITE_ALLOWLIST:
            return JSONResponse(
                status_code=status.HTTP_403_FORBIDDEN,
                content={
                    "detail": (
                        "Viewer accounts are read-only. "
                        "A teacher account is required."
                    )
                },
            )

    started_at = perf_counter()

    try:
        response = await call_next(request)
    except Exception:
        if method in WRITE_METHODS:
            save_audit_log(
                payload=payload,
                request=request,
                method=method,
                path=path,
                status_code=500,
                duration_ms=max(
                    round((perf_counter() - started_at) * 1000),
                    0,
                ),
            )
        raise

    if method in WRITE_METHODS:
        save_audit_log(
            payload=payload,
            request=request,
            method=method,
            path=path,
            status_code=response.status_code,
            duration_ms=max(
                round((perf_counter() - started_at) * 1000),
                0,
            ),
        )

    return response
