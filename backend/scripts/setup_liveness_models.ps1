$ErrorActionPreference = "Stop"

$BackendRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$ModelDirectory = Join-Path $BackendRoot "models\liveness"

New-Item -ItemType Directory -Force $ModelDirectory | Out-Null

$Files = @(
    @{
        Name = "face_landmarker.task"
        Url = "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/latest/face_landmarker.task"
    },
    @{
        Name = "2.7_80x80_MiniFASNetV2.pth"
        Url = "https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/master/resources/anti_spoof_models/2.7_80x80_MiniFASNetV2.pth"
    },
    @{
        Name = "4_0_0_80x80_MiniFASNetV1SE.pth"
        Url = "https://raw.githubusercontent.com/minivision-ai/Silent-Face-Anti-Spoofing/master/resources/anti_spoof_models/4_0_0_80x80_MiniFASNetV1SE.pth"
    }
)

foreach ($File in $Files) {
    $Destination = Join-Path $ModelDirectory $File.Name

    if (
        (Test-Path $Destination) -and
        (Get-Item $Destination).Length -gt 0
    ) {
        Write-Host "$($File.Name) is already installed." `
            -ForegroundColor DarkGreen
        continue
    }

    $TemporaryFile = "$Destination.download"

    try {
        Write-Host "Downloading $($File.Name)..." -ForegroundColor Cyan

        Invoke-WebRequest `
            -Uri $File.Url `
            -OutFile $TemporaryFile `
            -Headers @{ "User-Agent" = "SmartFace-Model-Setup" }

        if (-not (Test-Path $TemporaryFile)) {
            throw "Download did not create the expected file."
        }

        if ((Get-Item $TemporaryFile).Length -le 0) {
            throw "Downloaded file is empty."
        }

        Move-Item $TemporaryFile $Destination -Force
    }
    finally {
        if (Test-Path $TemporaryFile) {
            Remove-Item $TemporaryFile -Force
        }
    }
}

Write-Host "`nSmartFace liveness models are ready:" `
    -ForegroundColor Green

Get-ChildItem $ModelDirectory |
    Sort-Object Name |
    Select-Object Name, Length
