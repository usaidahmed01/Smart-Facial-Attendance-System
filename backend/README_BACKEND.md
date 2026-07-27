# SmartFace Backend Setup

## Requirements

- Python 3.11 recommended
- PostgreSQL
- Webcam
- CPU supporting the installed ONNX Runtime and PyTorch packages

## Create virtual environment

```powershell
cd backend

py -3.11 -m venv venv

.\venv\Scripts\Activate.ps1

python -m pip install --upgrade pip

pip install -r requirements.txt
```

## Configure environment

```powershell
Copy-Item .env.example .env
```

Edit:

```env
DATABASE_URL=postgresql+psycopg://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/smartface_db
SMARTFACE_JWT_SECRET=GENERATE_A_LONG_RANDOM_SECRET
```

Generate the secret:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

## Model files

InsightFace:

```text
backend/models/insightface/models/buffalo_m/
```

Liveness:

```text
backend/models/liveness/
```

Complete the root `BUFFALO_MODEL_SETUP.md`.

## Start backend

```powershell
python -m uvicorn app.main:app --reload --host localhost --port 8000
```

## Health check

Open:

```text
http://localhost:8000/api/health
```

## Database behavior

`Base.metadata.create_all(bind=engine)` creates imported SQLAlchemy tables when
the backend starts. It does not create the PostgreSQL database itself, so create
`smartface_db` first.

## Do not submit

```text
venv/
.env
__pycache__/
*.pyc
storage/backups/*
```
