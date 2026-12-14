"""Passive anti-spoofing and active liveness verification for SmartFace."""


from __future__ import annotations

import re
import threading
import time
from collections import OrderedDict
from pathlib import Path

import cv2
import mediapipe as mp
import numpy as np
import torch
import torch.nn.functional as F
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from sqlalchemy.orm import Session

from app.database import get_db
from app.face_recognition import MAX_UPLOAD_BYTES, decode_upload, recognize_image
from app.mini_fasnet import MiniFASNetV1SE, MiniFASNetV2


router = APIRouter(prefix="/api/liveness", tags=["Liveness Verification"])

BACKEND_ROOT = Path(__file__).resolve().parents[1]
MODEL_ROOT = BACKEND_ROOT / "models" / "liveness"
FACE_LANDMARKER_PATH = MODEL_ROOT / "face_landmarker.task"
PASSIVE_MODEL_PATHS = [
    MODEL_ROOT / "2.7_80x80_MiniFASNetV2.pth",
    MODEL_ROOT / "4_0_0_80x80_MiniFASNetV1SE.pth",
]

# The official Silent-Face-Anti-Spoofing demo fuses the two model
# predictions and treats class index 1 as the live-face class. SmartFace keeps
# this value for reporting, but does not add an extra 0.65 hard gate because
# that caused genuine webcam faces to be rejected even when the ensemble's
# winning class was 'real'.
PASSIVE_REAL_THRESHOLD = 0.0
BLINK_CLOSED_THRESHOLD = 0.45
EYES_OPEN_THRESHOLD = 0.20
SMILE_THRESHOLD = 0.50
SMILE_NEUTRAL_THRESHOLD = 0.25
MOUTH_OPEN_THRESHOLD = 0.45
MOUTH_CLOSED_THRESHOLD = 0.20
TURN_THRESHOLD_DEGREES = 13.0

_landmarker = None
_landmarker_lock = threading.Lock()
_passive_models = None
_passive_models_lock = threading.Lock()


def parse_model_name(model_path: Path) -> tuple[int, int, str, float | None]:
    name = model_path.name
    information = name.split("_")[:-1]
    height_text, width_text = information[-1].split("x")
    model_type = name.split(".pth")[0].split("_")[-1]
    scale = None if information[0] == "org" else float(information[0])
    return int(height_text), int(width_text), model_type, scale


def get_kernel(height: int, width: int) -> tuple[int, int]:
    return (height + 15) // 16, (width + 15) // 16


def load_state_dict(path: Path):
    try:
        state_dict = torch.load(path, map_location="cpu", weights_only=True)
    except TypeError:
        state_dict = torch.load(path, map_location="cpu")

    if state_dict and next(iter(state_dict)).startswith("module."):
        state_dict = OrderedDict(
            (key[7:], value) for key, value in state_dict.items()
        )
    return state_dict


def get_passive_models():
    global _passive_models
    if _passive_models is not None:
        return _passive_models

    with _passive_models_lock:
        if _passive_models is not None:
            return _passive_models

        missing = [str(path) for path in PASSIVE_MODEL_PATHS if not path.exists()]
        if missing:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Photo/screen spoof detection is not installed on this "
                    "computer yet. Ask your administrator to run the AI model "
                    "setup and restart SmartFace."
                ),
            )

        loaded = []
        for path in PASSIVE_MODEL_PATHS:
            height, width, model_type, scale = parse_model_name(path)
            kernel = get_kernel(height, width)
            if model_type == "MiniFASNetV2":
                model = MiniFASNetV2(conv6_kernel=kernel)
            elif model_type == "MiniFASNetV1SE":
                model = MiniFASNetV1SE(conv6_kernel=kernel)
            else:
                raise RuntimeError(f"Unsupported passive model: {model_type}")

            model.load_state_dict(load_state_dict(path))
            model.eval()
            loaded.append(
                {
                    "model": model,
                    "height": height,
                    "width": width,
                    "scale": scale,
                    "name": path.name,
                }
            )

        _passive_models = loaded
        return _passive_models


def get_face_landmarker():
    global _landmarker
    if _landmarker is not None:
        return _landmarker

    with _landmarker_lock:
        if _landmarker is not None:
            return _landmarker

        if not FACE_LANDMARKER_PATH.exists():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Head-movement checking is not installed on this computer "
                    "yet. Ask your administrator to run the AI model setup and "
                    "restart SmartFace."
                ),
            )

        options = mp.tasks.vision.FaceLandmarkerOptions(
            base_options=mp.tasks.BaseOptions(
                model_asset_path=str(FACE_LANDMARKER_PATH)
            ),
            running_mode=mp.tasks.vision.RunningMode.IMAGE,
            num_faces=1,
            min_face_detection_confidence=0.5,
            min_face_presence_confidence=0.5,
            min_tracking_confidence=0.5,
            output_face_blendshapes=True,
            output_facial_transformation_matrixes=True,
        )
        _landmarker = mp.tasks.vision.FaceLandmarker.create_from_options(options)
        return _landmarker


def crop_with_scale(
    image: np.ndarray,
    bbox_xyxy: list[int],
    scale: float,
    output_width: int,
    output_height: int,
) -> np.ndarray:
    image_height, image_width = image.shape[:2]
    x1, y1, x2, y2 = bbox_xyxy
    box_width = max(1, x2 - x1)
    box_height = max(1, y2 - y1)
    scale = min(
        (image_height - 1) / box_height,
        (image_width - 1) / box_width,
        scale,
    )

    new_width = box_width * scale
    new_height = box_height * scale
    center_x = x1 + box_width / 2
    center_y = y1 + box_height / 2
    left = max(0, int(center_x - new_width / 2))
    top = max(0, int(center_y - new_height / 2))
    right = min(image_width - 1, int(center_x + new_width / 2))
    bottom = min(image_height - 1, int(center_y + new_height / 2))
    crop = image[top : bottom + 1, left : right + 1]
    return cv2.resize(crop, (output_width, output_height))


def run_passive_anti_spoofing(
    image: np.ndarray,
    bbox_xyxy: list[int],
) -> dict[str, object]:
    started_at = time.perf_counter()
    prediction = np.zeros((1, 3), dtype=np.float32)
    model_details = []

    for model_item in get_passive_models():
        crop = crop_with_scale(
            image,
            bbox_xyxy,
            model_item["scale"],
            model_item["width"],
            model_item["height"],
        )
        tensor = torch.from_numpy(
            np.transpose(crop.astype(np.float32) / 255.0, (2, 0, 1))
        ).unsqueeze(0)

        with torch.inference_mode():
            probability = F.softmax(model_item["model"](tensor), dim=1).numpy()
        prediction += probability
        model_details.append(
            {
                "model": model_item["name"],
                "real_score": round(float(probability[0][1]), 4),
            }
        )

    loaded_models = get_passive_models()
    averaged = prediction / len(loaded_models)
    label = int(np.argmax(averaged))
    real_score = float(averaged[0][1])
    fake_score = float(max(averaged[0][0], averaged[0][2]))

    # Class index 1 is the live-face class used by the supplied MiniFASNet
    # checkpoints. The official ensemble decision is based on the winning
    # fused class rather than an additional fixed 0.65 confidence gate.
    passed = label == 1

    return {
        "status": "real" if passed else "fake",
        "passed": passed,
        "real_score": round(real_score, 4),
        "fake_score": round(fake_score, 4),
        "threshold": None,
        "decision_rule": "ensemble_argmax_class_1_is_real",
        "predicted_label": label,
        "processing_ms": round((time.perf_counter() - started_at) * 1000, 1),
        "models": model_details,
        "message": (
            "Live face confirmed - no photo or screen detected."
            if passed
            else (
                "This looks like a photo or screen rather than a live face. "
                "Keep your full face visible, look toward the camera and "
                "improve the lighting."
            )
        ),
    }


def category_scores(result) -> dict[str, float]:
    if not result.face_blendshapes:
        return {}
    return {
        category.category_name: float(category.score)
        for category in result.face_blendshapes[0]
    }


def calculate_yaw(result) -> float:
    if result.facial_transformation_matrixes:
        matrix = np.asarray(
            result.facial_transformation_matrixes[0], dtype=np.float64
        )
        if matrix.shape == (4, 4):
            angles = cv2.RQDecomp3x3(matrix[:3, :3])[0]
            return float(angles[1])

    if result.face_landmarks:
        landmarks = result.face_landmarks[0]
        left_eye = landmarks[33]
        right_eye = landmarks[263]
        nose = landmarks[1]
        eye_distance = max(abs(right_eye.x - left_eye.x), 1e-6)
        return float(((nose.x - ((left_eye.x + right_eye.x) / 2)) / eye_distance) * 30)
    return 0.0


def run_active_analysis(image: np.ndarray) -> dict[str, object]:
    started_at = time.perf_counter()
    rgb = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
    mp_image = mp.Image(image_format=mp.ImageFormat.SRGB, data=rgb)
    result = get_face_landmarker().detect(mp_image)

    if not result.face_landmarks:
        return {
            "face_found": False,
            "message": "Facial movement could not be tracked in this frame. Keep your whole face visible.",
            "processing_ms": round((time.perf_counter() - started_at) * 1000, 1),
        }

    scores = category_scores(result)
    blink_left = scores.get("eyeBlinkLeft", 0.0)
    blink_right = scores.get("eyeBlinkRight", 0.0)
    smile_left = scores.get("mouthSmileLeft", 0.0)
    smile_right = scores.get("mouthSmileRight", 0.0)
    jaw_open = scores.get("jawOpen", 0.0)
    yaw = calculate_yaw(result)

    blink_score = min(blink_left, blink_right)
    eyes_open_score = max(blink_left, blink_right)
    smile_score = (smile_left + smile_right) / 2

    return {
        "face_found": True,
        "blink_score": round(blink_score, 4),
        "eyes_open": eyes_open_score <= EYES_OPEN_THRESHOLD,
        "blink_detected": blink_score >= BLINK_CLOSED_THRESHOLD,
        "smile_score": round(smile_score, 4),
        "smile_neutral": smile_score <= SMILE_NEUTRAL_THRESHOLD,
        "smile_detected": smile_score >= SMILE_THRESHOLD,
        "mouth_open_score": round(jaw_open, 4),
        "mouth_closed": jaw_open <= MOUTH_CLOSED_THRESHOLD,
        "mouth_open_detected": jaw_open >= MOUTH_OPEN_THRESHOLD,
        "yaw_degrees": round(yaw, 2),
        "turn_left_detected": yaw >= TURN_THRESHOLD_DEGREES,
        "turn_right_detected": yaw <= -TURN_THRESHOLD_DEGREES,
        "processing_ms": round((time.perf_counter() - started_at) * 1000, 1),
        "thresholds": {
            "blink": BLINK_CLOSED_THRESHOLD,
            "smile": SMILE_THRESHOLD,
            "mouth_open": MOUTH_OPEN_THRESHOLD,
            "turn": TURN_THRESHOLD_DEGREES,
        },
    }


@router.get("/status")
def liveness_status():
    missing = []
    if not FACE_LANDMARKER_PATH.exists():
        missing.append(FACE_LANDMARKER_PATH.name)
    missing.extend(path.name for path in PASSIVE_MODEL_PATHS if not path.exists())
    return {
        "ready": len(missing) == 0,
        "active_model_ready": FACE_LANDMARKER_PATH.exists(),
        "passive_models_ready": all(path.exists() for path in PASSIVE_MODEL_PATHS),
        "missing_files": missing,
        "passive_threshold": PASSIVE_REAL_THRESHOLD,
        "identity_confirmation_frames": 3,
        "challenge_confirmation_frames": 2,
        "supported_challenges": [
            "blink",
            "smile",
            "mouth_open",
            "turn_left",
            "turn_right",
        ],
    }


@router.post("/analyze")
async def analyze_liveness(
    file: UploadFile = File(...),
    run_passive: bool = Form(False),
    database: Session = Depends(get_db),
):
    started_at = time.perf_counter()
    if file.content_type not in {"image/jpeg", "image/png", "image/webp"}:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="Upload a JPEG, PNG or WebP camera image.",
        )

    file_bytes = await file.read()
    if not file_bytes:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="The camera image is empty.",
        )
    if len(file_bytes) > MAX_UPLOAD_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="The camera image is larger than 6 MB.",
        )

    image = decode_upload(file_bytes)
    recognition = recognize_image(image, database)
    active = None
    passive = {"status": "not_run", "passed": None}

    if recognition["status"] == "recognized":
        active = run_active_analysis(image)
        if run_passive:
            bbox = recognition.get("face", {}).get("bbox")
            if not bbox:
                raise HTTPException(
                    status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                    detail="A face bounding box was not available for passive verification.",
                )
            passive = run_passive_anti_spoofing(image, bbox)

    return {
        "recognition": recognition,
        "active": active,
        "passive": passive,
        "processing_ms": round((time.perf_counter() - started_at) * 1000, 1),
    }