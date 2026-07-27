"""Portable AI model paths for SmartFace."""

from __future__ import annotations

import os
from pathlib import Path


BACKEND_ROOT = Path(__file__).resolve().parents[1]

INSIGHTFACE_ROOT = Path(
    os.getenv(
        "SMARTFACE_INSIGHTFACE_ROOT",
        str(BACKEND_ROOT / "models" / "insightface"),
    )
).expanduser().resolve()

MODEL_DIRECTORY = (
    INSIGHTFACE_ROOT
    / "models"
    / "buffalo_m"
)

LIVENESS_MODEL_ROOT = (
    BACKEND_ROOT
    / "models"
    / "liveness"
)
