# SmartFace AI-Based Facial Attendance System

SmartFace is a university AI project that manages student registration, facial
enrollment, open-set face recognition, liveness analysis, attendance sessions,
reports, analytics, authentication, audit logs and backups.

The repository contains the complete application source code and setup scripts.
Large pretrained model binaries are downloaded after cloning the project and
are intentionally excluded from normal Git history.

---
Note: Video Link: https://drive.google.com/file/d/1U-1JS2JC3-0WwQnCZ0i4tRME7GHOTuYG/view?usp=sharing
---


## Project Team

### Usaid Ahmed

- **Seat Number:** B23110006177
- **Role:** Project Lead, AI/ML and Backend Integration Engineer

### Muhammad Usaid

- **Seat Number:** B23110006118
- **Role:** AI/ML and Frontend Integration Engineer

### Muzzamil Siddiqui

- **Seat Number:** B23110006109
- **Role:** AI/ML, Database and Quality Assurance Engineer

All group members understand the AI pipeline, including face detection,
ArcFace embeddings, cosine similarity, unknown-person rejection, liveness
analysis and recognition calibration.

---

## Objective

The objective is to reduce manual attendance work and discourage proxy
attendance through facial identity verification and a fast active-liveness
step.

Teachers manage the complete workflow. Viewer accounts can inspect students,
reports and analytics without modifying protected records.

---

## Main Features

- Teacher and Viewer authentication
- Role-based access control enforced by the backend
- Academic program, semester, section and course setup
- Student registration and course assignment
- Multi-sample facial enrollment
- Face-quality validation before enrollment
- SCRFD face detection
- ArcFace 512-dimensional embeddings
- Open-set facial recognition
- Unknown and ambiguous face rejection
- Multi-frame identity confirmation
- Recognition threshold calibration
- MediaPipe active-liveness analysis
- Separate MiniFASNet passive anti-spoofing lab
- Fast live attendance through natural head movement
- Course and section eligibility checks
- Duplicate-attendance prevention
- Automatic absent records after session closure
- Attendance corrections and audit history
- Reports, CSV exports and analytics
- System settings, audit logs and portable backups
- Red-and-white university interface

---

## Final AI Workflow

### Face Enrollment

```text
Webcam frame
→ SCRFD face detection
→ Quality validation
→ ArcFace embedding
→ L2 normalization
→ Student centroid profile
```

SmartFace accepts multiple valid samples per student. Each accepted face
produces a normalized 512-dimensional ArcFace embedding. The application
averages the accepted embeddings and normalizes the result to create the
student's centroid profile.

### Face Recognition

```text
Live frame
→ SCRFD detection
→ ArcFace embedding
→ Cosine similarity
→ Threshold and ambiguity checks
→ Multi-frame identity confirmation
```

Recognition is open-set. A detected face is not forced into a registered
identity when the best score is too low or the best and second-best candidates
are too close.

### Calibration

Calibration uses the same SCRFD and ArcFace models. It collects:

- genuine scores from known enrolled students;
- impostor scores from unknown persons.

The system then recommends a recognition threshold and ambiguity margin. This
process tunes the decision boundary; it does not retrain the neural networks.

### Live Attendance

```text
Identity confirmation
→ Look toward the camera
→ Move head slightly left or right
→ Eligibility and duplicate checks
→ Attendance marked
```

The final Live Attendance workflow uses MediaPipe Face Landmarker to verify a
natural center-to-side head movement after identity confirmation.

### Standalone Liveness Lab

The separate Liveness Lab can demonstrate:

- MediaPipe blink, smile, mouth-open and head-turn analysis;
- MiniFASNetV1SE and MiniFASNetV2 passive anti-spoofing.

MiniFASNet remains an experimental/demo component and is not used to block the
final fast attendance workflow.

---

## Attendance Rules (University of Karachi)

SmartFace follows the University of Karachi semester rules (Admissions Prospectus 2025, "Important Semester Rules"):

| Attendance in a course | Status shown | Meaning |
|---|---|---|
| 75% and above | **Eligible for exam** (90%+ is shown as *Excellent*) | Can sit the terminal examination |
| 60% to under 75% | **Needs condonation** | Only the Dean can condone this, on the recommendation of the Course Coordinator and Chairperson |
| Below 60% | **Detained** | Counts as failing the course |

- The 75% minimum applies to **each course**, so the analytics show how many of a student's courses need condonation or are detained.
- A student absent from every class for **15 consecutive days** is flagged, because KU rules cancel the admission of a student absent for 15 consecutive days without information.
- The required percentage can be changed on the analytics page. The condonation floor stays at 60%.

---

## Database Integrity (ACID)

Every SmartFace operation is ACID-compliant:

- **Atomicity:** each request is one all-or-nothing transaction (for example, closing a session together with all of its absent records).
- **Consistency:** 54 CHECK rules, 22 foreign keys and unique and partial-unique rules are enforced by PostgreSQL itself.
- **Isolation:** row locks, advisory locks and `INSERT ... ON CONFLICT` prevent duplicate or contradictory attendance under concurrent use. Backups read one REPEATABLE READ snapshot.
- **Durability:** `synchronous_commit = on`, fsync'd files and atomic file replacement.

Details: [`database/ACID_COMPLIANCE.md`](database/ACID_COMPLIANCE.md). Proof:

```powershell
cd backend
.\venv\Scripts\Activate.ps1
python scripts\verify_acid.py
```

---

## Technology Stack

### Frontend

- Next.js
- React
- JavaScript
- Tailwind CSS

### Backend

- Python
- FastAPI
- SQLAlchemy
- PostgreSQL
- OpenCV
- NumPy
- ONNX Runtime
- InsightFace
- MediaPipe
- PyTorch

### Security

- JWT authentication
- HttpOnly session cookie
- Argon2 password hashing
- Teacher and Viewer roles
- Backend authorization checks
- Audit logging

---

## AI Models

The project integrates pretrained models. These neural networks were not
trained from scratch by the project team.

| Model | File | Main purpose | Typical model input | Used in |
|---|---|---|---|---|
| SCRFD 2.5GF | `det_2.5g.onnx` | Face detection and facial keypoints | Detection canvas prepared at `640 × 640` | Enrollment, recognition, calibration, attendance |
| ArcFace ResNet-50 | `w600k_r50.onnx` | Generates a 512-dimensional face embedding | Internally aligned `112 × 112` face | Enrollment, recognition, calibration, attendance |
| MediaPipe Face Landmarker | `face_landmarker.task` | Facial landmarks, blendshapes and head transformation | Full RGB camera frame | Liveness Lab and Live Attendance |
| MiniFASNetV2 | `2.7_80x80_MiniFASNetV2.pth` | Passive presentation-attack analysis | `80 × 80` face crop | Standalone Liveness Lab |
| MiniFASNetV1SE | `4_0_0_80x80_MiniFASNetV1SE.pth` | Passive presentation-attack analysis | `80 × 80` face crop | Standalone Liveness Lab |

The project contribution includes model integration, image-quality validation,
embedding generation, centroid profiles, cosine matching, open-set rejection,
liveness workflows, threshold calibration, attendance rules, reports and
analytics.

> **Model license note:** InsightFace pretrained model packs are provided for
> non-commercial research use. SmartFace uses them for a university academic
> project.

---

## Dataset

SmartFace uses a locally collected operational dataset:

- multiple consenting webcam samples per enrolled student;
- independent known-person calibration probes;
- unknown-person calibration probes;
- attendance data generated by the application.

Read:

```text
dataset/DATASET_README.md
dataset/dataset_manifest.csv
```

Do not publish private biometric images or embeddings without consent.

---

## Prerequisites

Install:

- Windows 10 or Windows 11
- Git
- Python 3.11 recommended
- Node.js 20 or newer
- PostgreSQL
- pgAdmin or PostgreSQL `psql`
- PowerShell
- A working webcam
- Internet access during the one-time model download

A dedicated GPU is not required. SmartFace is configured for CPU inference.

---

## Project Structure

```text
SmartFace/
├── backend/
│   ├── app/
│   ├── models/
│   │   ├── insightface/
│   │   └── liveness/
│   ├── scripts/
│   │   ├── setup_ai_models.ps1
│   │   ├── setup_buffalo_models.ps1
│   │   └── setup_liveness_models.ps1
│   ├── storage/
│   ├── requirements.txt
│   └── .env.example
├── frontend/
│   ├── app/
│   ├── package.json
│   ├── package-lock.json
│   └── .env.example
├── database/
├── dataset/
├── documentation/
├── README.md
├── PROJECT_TEAM.md
└── start_smartface.ps1
```

The `frontend/public` directory is optional. It is only required when the
frontend uses static files such as a custom logo, favicon or images.

---

# Installation

## 1. Clone the Repository

```powershell
git clone YOUR_GITHUB_REPOSITORY_URL
cd SmartFace
```

Replace `YOUR_GITHUB_REPOSITORY_URL` with the actual repository URL.

---

## 2. Database Setup

### Using pgAdmin

1. Open pgAdmin.
2. Connect to the PostgreSQL server.
3. Right-click **Databases**.
4. Select **Create → Database**.
5. Create:

```text
smartface_db
```

6. Keep the database empty.
7. SmartFace creates its imported SQLAlchemy tables when the backend starts.

Read `database/README_DATABASE.md` for the optional `psql` method.

---

## 3. Backend Environment

Open PowerShell in the project folder:

```powershell
cd backend

py -3.11 -m venv venv

.\venv\Scripts\Activate.ps1

python -m pip install --upgrade pip

pip install -r requirements.txt
```

Copy the example environment:

```powershell
Copy-Item .env.example .env
```

Open `backend/.env` and update the PostgreSQL password:

```env
DATABASE_URL=postgresql+psycopg://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/smartface_db
```

Generate a JWT secret:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

Paste it into:

```env
SMARTFACE_JWT_SECRET=PASTE_GENERATED_VALUE_HERE
```

Keep local development settings similar to:

```env
SMARTFACE_COOKIE_SECURE=false
SMARTFACE_SESSION_HOURS=8
SMARTFACE_PUBLIC_DEMO=false
SMARTFACE_FRONTEND_ORIGINS=http://localhost:3000,http://127.0.0.1:3000
```

---

## 4. Download the AI Models

The repository does not need to contain the large pretrained model binaries.

From the `backend` folder, allow scripts for the current PowerShell window:

```powershell
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
```

Download every required model with one command:

```powershell
.\scripts\setup_ai_models.ps1
```

This runs both:

```powershell
.\scripts\setup_buffalo_models.ps1
.\scripts\setup_liveness_models.ps1
```

### What the Scripts Install

#### Buffalo-M

`setup_buffalo_models.ps1` downloads the official InsightFace Buffalo-M release
asset, verifies it when GitHub provides a SHA-256 digest, extracts it and copies
the required files to:

```text
backend/models/insightface/models/buffalo_m/
├── 1k3d68.onnx
├── 2d106det.onnx
├── det_2.5g.onnx
├── genderage.onnx
└── w600k_r50.onnx
```

The backend loads this directory through the project-relative configuration in:

```text
backend/app/model_paths.py
```

No personal `C:\`, `D:\` or `F:\` path is required.

#### Liveness Models

`setup_liveness_models.ps1` downloads:

```text
backend/models/liveness/
├── face_landmarker.task
├── 2.7_80x80_MiniFASNetV2.pth
└── 4_0_0_80x80_MiniFASNetV1SE.pth
```

### Manual Model Placement

When automatic downloading is unavailable, manually place the files in the
exact directories shown above.

Do not create this incorrect double nesting:

```text
backend/models/insightface/models/buffalo_m/buffalo_m/
```

The `.onnx` files must be directly inside the first `buffalo_m` directory.

---

## 5. Verify the Model Setup

Start with the filesystem check:

```powershell
Get-ChildItem ".\models\insightface\models\buffalo_m"
Get-ChildItem ".\models\liveness"
```

When the optional verification script is present, run:

```powershell
python .\scripts\verify_liveness_models.py
```

After starting the application, open **QA Diagnostics** and confirm:

```text
PostgreSQL Connection          Ready
SCRFD + ArcFace Models         Ready
Liveness Models                Ready
Face Enrollment Storage       Ready
```

---

## 6. Run the Backend

From `backend`:

```powershell
.\venv\Scripts\Activate.ps1

python -m uvicorn app.main:app --reload --host localhost --port 8000
```

Expected output:

```text
Application startup complete.
Uvicorn running on http://localhost:8000
```

Health endpoint:

```text
http://localhost:8000/api/health
```

---

## 7. Frontend Environment

Open another PowerShell terminal:

```powershell
cd frontend

npm install

Copy-Item .env.example .env.local

npm run dev
```

Confirm `frontend/.env.local` contains:

```env
NEXT_PUBLIC_API_URL=http://localhost:8000
```

Open:

```text
http://localhost:3000
```

Use `localhost` consistently for both frontend and backend.

---

## 8. First Run

Open:

```text
http://localhost:3000/login
```

When no user exists, SmartFace displays the one-time First Teacher setup form.

Create the first Teacher account. After that, additional Teacher or Viewer
accounts are created by an authenticated Teacher from:

```text
Teacher menu
→ Teacher & Viewer Accounts
```

There is intentionally no public signup page after the first account exists.

---

## 9. Quick Start After Installation

After the one-time installation:

```powershell
.\start_smartface.ps1
```

This opens separate backend and frontend terminals.

PostgreSQL must already be running.

---

## 10. Put It Online (Free Live Link)

SmartFace can run online for free on Hugging Face Spaces, with the database on
Neon. The `Dockerfile` and `deploy/` folder do the setup; follow
[deploy/DEPLOY_HUGGINGFACE.md](deploy/DEPLOY_HUGGINGFACE.md) step by step.

## Expected Output

After successful setup:

- the login page loads;
- the first Teacher can be created;
- Teacher and Viewer login works;
- dashboard statistics load;
- Academic Setup can create programs, courses and sections;
- students can be registered and assigned courses;
- webcam enrollment accepts valid face samples;
- recognition returns a registered identity, Unknown or Ambiguous;
- Calibration recommends and stores recognition settings;
- the Liveness Lab analyzes facial actions and passive model output;
- Live Attendance confirms identity and natural head movement;
- attendance sessions create present and absent records;
- duplicate attendance is prevented;
- reports, corrections, CSV exports and analytics work;
- System Center shows settings, audit logs and backups;
- QA Diagnostics reports the required services and model files as Ready.

---

## GitHub Model Policy

Large model binaries should normally remain outside standard Git history.

Add the following to `.gitignore`:

```gitignore
# SmartFace AI model binaries
backend/models/insightface/models/buffalo_m/*.onnx
backend/models/liveness/*.pth
backend/models/liveness/*.task

# Private biometric/runtime data
backend/storage/faces/
backend/storage/backups/

# Generated files and environments
backend/venv/
frontend/node_modules/
frontend/.next/
**/__pycache__/
*.pyc

# Secrets
backend/.env
frontend/.env.local
```

Commit the setup scripts and README, not the downloaded model binaries.

When model files were already added to Git tracking, remove only their tracked
copies while keeping the local files:

```powershell
git rm --cached backend/models/insightface/models/buffalo_m/*.onnx
git rm --cached backend/models/liveness/*.pth
git rm --cached backend/models/liveness/*.task

git add .gitignore
git commit -m "Use setup scripts for AI model installation"
git push
```

---

## Common Problems

### Database Connection Error

Confirm PostgreSQL is running and the password in `backend/.env` is correct.

### Buffalo-M Download Fails

Run only the Buffalo installer:

```powershell
cd backend
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\setup_buffalo_models.ps1
```

Also confirm that GitHub is reachable from the computer.

### Buffalo-M Model Missing

Confirm these two essential files exist:

```text
backend/models/insightface/models/buffalo_m/det_2.5g.onnx
backend/models/insightface/models/buffalo_m/w600k_r50.onnx
```

Make sure there is no extra nested `buffalo_m` folder.

### Liveness Download Fails

Run:

```powershell
cd backend
Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
.\scripts\setup_liveness_models.ps1
```

### Login Returns to the Login Page

Use:

```text
http://localhost:3000
http://localhost:8000
```

Do not mix `localhost` and `127.0.0.1`.

### Camera Does Not Open

- Allow browser camera permission.
- Close other applications using the webcam.
- Use `localhost` or HTTPS.
- Keep only one face visible.

### Live Attendance Does Not Complete

1. Look directly toward the camera until identity is confirmed.
2. Keep the complete face inside the frame.
3. Move the head slightly left or right.
4. Use even front lighting.

The final attendance flow does not require blink, smile, mouth-open or passive
MiniFASNet approval.

---

## Submission Privacy

Do not commit:

- `backend/.env`;
- `frontend/.env.local`;
- database passwords;
- JWT secrets;
- `backend/venv`;
- `frontend/node_modules`;
- `frontend/.next`;
- `__pycache__`;
- private face images without consent;
- private database backups;
- real biometric embeddings intended to remain confidential.

---

## Academic and Ethical Notice

SmartFace is an academic prototype. Recognition and liveness performance depend
on the camera, lighting, enrollment quality, subject variation and calibration.

The project does not claim:

- 100% recognition accuracy;
- unbreakable anti-spoofing;
- that pretrained models were trained from scratch by the team.

All AI-assisted code and documentation were reviewed, adapted, tested and
understood by the project team.
