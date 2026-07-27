param(
    [string]$DatabaseName = "smartface_db",
    [string]$DatabaseUser = "postgres",
    [string]$OutputPath = (
        Join-Path $PSScriptRoot "smartface_current_database_backup.sql"
    )
)

$ErrorActionPreference = "Stop"

if (-not (Get-Command pg_dump -ErrorAction SilentlyContinue)) {
    throw @"
pg_dump was not found.

Add the PostgreSQL bin directory to PATH, for example:
C:\Program Files\PostgreSQL\16\bin
"@
}

Write-Host "Exporting PostgreSQL database..." -ForegroundColor Cyan

pg_dump `
    --username $DatabaseUser `
    --dbname $DatabaseName `
    --format plain `
    --no-owner `
    --no-privileges `
    --file $OutputPath

if ($LASTEXITCODE -ne 0) {
    throw "pg_dump failed with exit code $LASTEXITCODE."
}

Write-Host "Database export created:" -ForegroundColor Green
Write-Host $OutputPath
Write-Host ""
Write-Host "Treat this file as private when it contains student or biometric data." -ForegroundColor Yellow
