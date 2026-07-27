$ErrorActionPreference = "Stop"

$ProjectRoot = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendPath = Join-Path $ProjectRoot "backend"
$FrontendPath = Join-Path $ProjectRoot "frontend"

$BackendActivate = Join-Path $BackendPath "venv\Scripts\Activate.ps1"
$FrontendPackage = Join-Path $FrontendPath "package.json"

if (-not (Test-Path $BackendActivate)) {
    throw @"
Backend virtual environment was not found.

Complete the installation from README.md:
cd backend
py -3.11 -m venv venv
.\venv\Scripts\Activate.ps1
pip install -r requirements.txt
"@
}

if (-not (Test-Path $FrontendPackage)) {
    throw "frontend\package.json was not found."
}

$BackendCommand = @"
Set-Location '$BackendPath'
.\venv\Scripts\Activate.ps1
python -m uvicorn app.main:app --reload --host localhost --port 8000
"@

$FrontendCommand = @"
Set-Location '$FrontendPath'
npm run dev
"@

Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    $BackendCommand
)

Start-Sleep -Seconds 2

Start-Process powershell -ArgumentList @(
    "-NoExit",
    "-ExecutionPolicy",
    "Bypass",
    "-Command",
    $FrontendCommand
)

Write-Host "SmartFace backend and frontend terminals opened." -ForegroundColor Green
Write-Host "Open http://localhost:3000/login"
