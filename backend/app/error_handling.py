"""Request IDs and safe fallback errors for SmartFace."""

from __future__ import annotations

import traceback
from uuid import uuid4

from fastapi import Request, status
from fastapi.responses import JSONResponse


async def request_context_middleware(request: Request, call_next):
    """Attach a request ID and safely handle unexpected server failures."""

    request_id = uuid4().hex[:12]
    request.state.request_id = request_id

    try:
        response = await call_next(request)
    except Exception:
        traceback.print_exc()

        return JSONResponse(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            content={
                "detail": (
                    "An unexpected SmartFace server error occurred. "
                    "Check the backend terminal using the request ID."
                ),
                "request_id": request_id,
            },
            headers={
                "X-Request-ID": request_id,
            },
        )

    response.headers["X-Request-ID"] = request_id
    return response
