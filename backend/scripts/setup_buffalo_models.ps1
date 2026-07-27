$ErrorActionPreference = "Stop"

$BackendRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TargetDirectory = Join-Path $BackendRoot "models\insightface\models\buffalo_m"

$RequiredFiles = @(
    "1k3d68.onnx",
    "2d106det.onnx",
    "det_2.5g.onnx",
    "genderage.onnx",
    "w600k_r50.onnx"
)

function Test-ModelPack {
    foreach ($Name in $RequiredFiles) {
        $Path = Join-Path $TargetDirectory $Name

        if (-not (Test-Path $Path)) {
            return $false
        }

        if ((Get-Item $Path).Length -le 0) {
            return $false
        }
    }

    return $true
}

if (Test-ModelPack) {
    Write-Host "Buffalo-M is already installed:" -ForegroundColor Green
    Get-ChildItem $TargetDirectory |
        Where-Object { $_.Name -in $RequiredFiles } |
        Select-Object Name, Length
    exit 0
}

New-Item -ItemType Directory -Force $TargetDirectory | Out-Null

$TemporaryRoot = Join-Path $env:TEMP (
    "smartface-buffalo-m-" + [Guid]::NewGuid().ToString("N")
)
$ArchivePath = Join-Path $TemporaryRoot "buffalo_m.zip"
$ExtractPath = Join-Path $TemporaryRoot "extracted"

New-Item -ItemType Directory -Force $TemporaryRoot | Out-Null
New-Item -ItemType Directory -Force $ExtractPath | Out-Null

$ReleaseApi = "https://api.github.com/repos/deepinsight/insightface/releases/tags/v0.7"
$FallbackUrl = "https://github.com/deepinsight/insightface/releases/download/v0.7/buffalo_m.zip"
$DownloadUrl = $FallbackUrl
$ExpectedDigest = $null

try {
    Write-Host "Finding the official Buffalo-M release asset..." -ForegroundColor Cyan

    $Headers = @{
        "User-Agent" = "SmartFace-Model-Setup"
        "Accept" = "application/vnd.github+json"
    }

    $Release = Invoke-RestMethod `
        -Uri $ReleaseApi `
        -Headers $Headers `
        -Method Get

    $Asset = $Release.assets |
        Where-Object { $_.name -eq "buffalo_m.zip" } |
        Select-Object -First 1

    if ($null -ne $Asset) {
        $DownloadUrl = $Asset.browser_download_url

        if ($Asset.PSObject.Properties.Name -contains "digest") {
            $ExpectedDigest = $Asset.digest
        }
    }
}
catch {
    Write-Warning (
        "GitHub release metadata could not be read. " +
        "Using the official direct release URL."
    )
}

try {
    Write-Host "Downloading Buffalo-M. This file is about 263 MB..." `
        -ForegroundColor Cyan

    Invoke-WebRequest `
        -Uri $DownloadUrl `
        -OutFile $ArchivePath `
        -Headers @{ "User-Agent" = "SmartFace-Model-Setup" }

    if (-not (Test-Path $ArchivePath)) {
        throw "Buffalo-M archive was not downloaded."
    }

    if ((Get-Item $ArchivePath).Length -le 0) {
        throw "Downloaded Buffalo-M archive is empty."
    }

    if (
        $ExpectedDigest -and
        $ExpectedDigest.StartsWith(
            "sha256:",
            [System.StringComparison]::OrdinalIgnoreCase
        )
    ) {
        $ExpectedHash = $ExpectedDigest.Substring(7).ToLowerInvariant()
        $ActualHash = (
            Get-FileHash $ArchivePath -Algorithm SHA256
        ).Hash.ToLowerInvariant()

        if ($ActualHash -ne $ExpectedHash) {
            throw (
                "Buffalo-M SHA-256 verification failed. " +
                "Expected $ExpectedHash but received $ActualHash."
            )
        }

        Write-Host "Buffalo-M SHA-256 verified." -ForegroundColor Green
    }

    Write-Host "Extracting Buffalo-M..." -ForegroundColor Cyan
    Expand-Archive `
        -Path $ArchivePath `
        -DestinationPath $ExtractPath `
        -Force

    $DetectorFile = Get-ChildItem `
        -Path $ExtractPath `
        -Recurse `
        -File `
        -Filter "det_2.5g.onnx" |
        Select-Object -First 1

    if ($null -eq $DetectorFile) {
        throw (
            "The extracted archive did not contain det_2.5g.onnx. " +
            "The model archive structure may have changed."
        )
    }

    $ExtractedModelDirectory = $DetectorFile.Directory.FullName

    foreach ($Name in $RequiredFiles) {
        $Source = Join-Path $ExtractedModelDirectory $Name
        $Destination = Join-Path $TargetDirectory $Name

        if (-not (Test-Path $Source)) {
            throw "Required Buffalo-M file is missing from the archive: $Name"
        }

        Copy-Item $Source $Destination -Force
    }

    if (-not (Test-ModelPack)) {
        throw "Buffalo-M installation verification failed."
    }

    Write-Host "`nSmartFace Buffalo-M models are ready:" `
        -ForegroundColor Green

    Get-ChildItem $TargetDirectory |
        Where-Object { $_.Name -in $RequiredFiles } |
        Sort-Object Name |
        Select-Object Name, Length
}
finally {
    if (Test-Path $TemporaryRoot) {
        Remove-Item $TemporaryRoot -Recurse -Force
    }
}
