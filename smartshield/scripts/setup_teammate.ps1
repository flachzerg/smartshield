<#
.SYNOPSIS
Zero-experience one-command setup for SmartShield teammates and AI agents on Windows.

.DESCRIPTION
Downloads the prebuilt model-v1.zip bundle from GitHub Release (if missing),
syncs Python 3.11 dependencies via uv, installs frontend npm dependencies,
and builds the production frontend bundle so the Demo runs immediately.

.EXAMPLE
.\smartshield\scripts\setup_teammate.ps1
#>
[CmdletBinding()]
param(
    [string]$ReleaseUrl = "https://github.com/flachzerg/smartshield/releases/download/data-model-v1/model-v1.zip",
    [switch]$ForceDownload
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$smartshieldDir = Join-Path $repoRoot "smartshield"
$modelDir = Join-Path $smartshieldDir "backend\data\model-v1"
$requiredModelFiles = @(
    "accounts_summary.parquet",
    "shap_values.parquet",
    "transactions_clean.parquet",
    "lgb_model.txt",
    "quality.json",
    "metrics.json"
)

function Assert-Tool {
    param([string]$Name, [string]$Hint)
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        Write-Error "Missing required tool '$Name'. $Hint"
        exit 1
    }
}

Assert-Tool "uv" "Install uv: https://docs.astral.sh/uv/getting-started/installation/"
Assert-Tool "node" "Install Node.js 20/24 LTS: https://nodejs.org/"
Assert-Tool "npm" "Install Node.js 20/24 LTS: https://nodejs.org/"

Push-Location $repoRoot
try {
    # 1. Ensure prebuilt model-v1 artifacts exist
    $missing = @($requiredModelFiles | Where-Object { -not (Test-Path (Join-Path $modelDir $_)) })
    if ($ForceDownload -or $missing.Count -gt 0) {
        Write-Host "[1/4] Downloading prebuilt model-v1.zip from GitHub Release..." -ForegroundColor Cyan
        New-Item -ItemType Directory -Force -Path $modelDir | Out-Null
        $tmpZip = Join-Path ([System.IO.Path]::GetTempPath()) "smartshield-model-v1.zip"
        Invoke-WebRequest -Uri $ReleaseUrl -OutFile $tmpZip -UseBasicParsing
        Expand-Archive -Path $tmpZip -DestinationPath $modelDir -Force
        Remove-Item $tmpZip -Force -ErrorAction SilentlyContinue

        $stillMissing = @($requiredModelFiles | Where-Object { -not (Test-Path (Join-Path $modelDir $_)) })
        if ($stillMissing.Count -gt 0) {
            Write-Error ("Downloaded archive is missing files: " + ($stillMissing -join ", "))
            exit 1
        }
        Write-Host "      Model bundle ready in smartshield/backend/data/model-v1" -ForegroundColor Green
    } else {
        Write-Host "[1/4] Model bundle already present in smartshield/backend/data/model-v1 (skipped)" -ForegroundColor Green
    }

    # 2. Sync Python backend dependencies
    Write-Host "[2/4] Syncing Python 3.11 backend environment via uv..." -ForegroundColor Cyan
    & uv sync --project smartshield/backend --locked --python 3.11
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    # 3. Install frontend npm dependencies
    Write-Host "[3/4] Installing frontend dependencies (npm ci)..." -ForegroundColor Cyan
    & npm ci --prefix smartshield/frontend
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    # 4. Build frontend production bundle
    Write-Host "[4/4] Building frontend production bundle..." -ForegroundColor Cyan
    & npm run build --prefix smartshield/frontend
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

    Write-Host "`nSetup complete!" -ForegroundColor Green
    Write-Host "Start the classroom showcase with:" -ForegroundColor White
    Write-Host "  .\smartshield\scripts\start_demo.ps1 -ResetActions -Open" -ForegroundColor Yellow
} finally {
    Pop-Location
}
