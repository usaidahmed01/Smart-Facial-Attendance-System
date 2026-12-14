<#
Uploads SmartFace to your Hugging Face Space.

Usage (from the project folder):
  powershell -ExecutionPolicy Bypass -File deploy\push_to_huggingface.ps1 -Space yourname/smartface

When Git asks you to sign in, use your Hugging Face username and an access
token with "Write" permission as the password.
#>
param(
    [Parameter(Mandatory = $true)]
    [string]$Space
)

$ErrorActionPreference = "Stop"
$Root = Resolve-Path (Join-Path $PSScriptRoot "..")
$Work = Join-Path $env:TEMP ("smartface-space-" + [Guid]::NewGuid().ToString("N"))

Write-Host "Downloading your Space ($Space)..." -ForegroundColor Cyan
git clone "https://huggingface.co/spaces/$Space" $Work
if ($LASTEXITCODE -ne 0) { throw "Could not open the Space. Check the name, e.g. yourname/smartface." }

# Start from an empty Space (keep only its git history).
Get-ChildItem $Work -Force | Where-Object { $_.Name -ne ".git" } | Remove-Item -Recurse -Force

Write-Host "Copying project files..." -ForegroundColor Cyan
Copy-Item (Join-Path $Root "Dockerfile") $Work
Copy-Item (Join-Path $Root ".dockerignore") $Work
Copy-Item (Join-Path $Root "deploy\huggingface\README.md") (Join-Path $Work "README.md")
New-Item -ItemType Directory -Force (Join-Path $Work "deploy") | Out-Null
Copy-Item (Join-Path $Root "deploy\start.sh") (Join-Path $Work "deploy\start.sh")
New-Item -ItemType Directory -Force (Join-Path $Work "backend") | Out-Null
Copy-Item (Join-Path $Root "backend\requirements.txt") (Join-Path $Work "backend\requirements.txt")

robocopy (Join-Path $Root "backend\app") (Join-Path $Work "backend\app") /E /NFL /NDL /NJH /NJS /XD __pycache__ /XF *.pyc | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying backend failed." }
robocopy (Join-Path $Root "frontend") (Join-Path $Work "frontend") /E /NFL /NDL /NJH /NJS /XD node_modules .next /XF .env .env.local .env.*.local *.pdf | Out-Null
if ($LASTEXITCODE -ge 8) { throw "Copying frontend failed." }
$global:LASTEXITCODE = 0

Push-Location $Work
try {
    git add -A
    git -c user.name="SmartFace" -c user.email="smartface@users.noreply.huggingface.co" commit -q -m "Deploy SmartFace"
    Write-Host "Uploading to Hugging Face (sign in if asked)..." -ForegroundColor Cyan
    git push
    if ($LASTEXITCODE -ne 0) { throw "Upload failed. Use your Hugging Face username and a Write access token." }
}
finally {
    Pop-Location
}

Remove-Item $Work -Recurse -Force
$Host_ = ($Space -replace "/", "-").ToLower()
Write-Host ""
Write-Host "Done. Hugging Face is now building the app (about 10-15 minutes)." -ForegroundColor Green
Write-Host "Your live link: https://$Host_.hf.space" -ForegroundColor Green
