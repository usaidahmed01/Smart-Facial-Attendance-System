# SmartFace in one container: the website (Next.js) is the public entry point
# on port 7860 and forwards /api requests to the backend (FastAPI) running
# next to it. Used for Hugging Face Spaces; the database is external (Neon).

# ---------- 1. Build the website ----------
FROM node:22-bookworm-slim AS web
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
# Empty API URL = call /api on the same address as the website.
ENV NEXT_PUBLIC_API_URL="" \
    NEXT_TELEMETRY_DISABLED=1
RUN rm -f .env .env.local && npm run build

# ---------- 2. Backend + AI models + built website ----------
FROM python:3.11-slim-bookworm

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 curl unzip ca-certificates \
 && rm -rf /var/lib/apt/lists/*

COPY --from=web /usr/local/bin/node /usr/local/bin/node

# Hugging Face runs Spaces as user 1000.
RUN useradd -m -u 1000 user
WORKDIR /app

# CPU-only PyTorch keeps the image much smaller (no GPU on the free tier).
COPY backend/requirements.txt backend/requirements.txt
RUN pip install --index-url https://download.pytorch.org/whl/cpu torch \
 && pip install -r backend/requirements.txt

# Official model files (same sources as backend/scripts/setup_*_models.ps1).
RUN set -eux; \
    B=backend/models/insightface/models/buffalo_m; L=backend/models/liveness; \
    mkdir -p "$B" "$L"; \
    curl -fsSL -o /tmp/buffalo_m.zip https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_m.zip; \
    unzip -j -o /tmp/buffalo_m.zip '*.onnx' -d "$B"; rm /tmp/buffalo_m.zip; \
    curl -fsSL -o "$L/face_landmarker.task" https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task; \
    R=https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/master/resources/anti_spoof_models; \
    curl -fsSL -o "$L/2.7_80x80_MiniFASNetV2.pth" "$R/2.7_80x80_MiniFASNetV2.pth"; \
    curl -fsSL -o "$L/4_0_0_80x80_MiniFASNetV1SE.pth" "$R/4_0_0_80x80_MiniFASNetV1SE.pth"; \
    ls -l "$B" "$L"

COPY backend/app backend/app
COPY --from=web /web/.next/standalone frontend/
COPY --from=web /web/.next/static frontend/.next/static
COPY deploy/start.sh start.sh

RUN mkdir -p backend/storage && chown -R user:user /app
USER user

ENV PORT=7860 \
    SMARTFACE_COOKIE_SECURE=true \
    SMARTFACE_FRONTEND_ORIGINS=http://localhost:7860
EXPOSE 7860
CMD ["bash", "start.sh"]
