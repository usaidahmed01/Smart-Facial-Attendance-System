$ErrorActionPreference = "Stop"

$BuffaloScript = Join-Path $PSScriptRoot "setup_buffalo_models.ps1"
$LivenessScript = Join-Path $PSScriptRoot "setup_liveness_models.ps1"

if (-not (Test-Path $BuffaloScript)) {
    throw "setup_buffalo_models.ps1 was not found."
}

if (-not (Test-Path $LivenessScript)) {
    throw "setup_liveness_models.ps1 was not found."
}

Write-Host "Installing SmartFace AI model files..." -ForegroundColor Cyan
Write-Host ""

& $BuffaloScript

Write-Host ""
& $LivenessScript

Write-Host ""
Write-Host "All SmartFace AI model files are ready." -ForegroundColor Green
