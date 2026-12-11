<#
.SYNOPSIS
Start SmartShield for live classroom presentation on Windows.

.DESCRIPTION
Builds the frontend bundle if missing, validates local model artifacts,
starts the single-process FastAPI + static UI server (offline by default or
online with smartshield/backend/.env), optionally resets local demo actions
before going on stage, and opens the selected route in the default browser.

.EXAMPLE
.\smartshield\scripts\start_demo.ps1 -ResetActions -Open

.EXAMPLE
.\smartshield\scripts\start_demo.ps1 -Online -ResetActions -Open -Route showcase
#>
[CmdletBinding()]
param(
    [int]$Port = 8017,
    [ValidateSet("showcase", "dashboard", "investigation", "sandbox")]
    [string]$Route = "showcase",
    [switch]$Online,
    [switch]$ResetActions,
    [switch]$Rebuild,
    [switch]$Open
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$smartshieldDir = Join-Path $repoRoot "smartshield"
$frontendDir = Join-Path $smartshieldDir "frontend"
$distIndex = Join-Path $frontendDir "dist\index.html"
$modelFile = Join-Path $smartshieldDir "backend\data\model-v1\lgb_model.txt"
$envFile = Join-Path $smartshieldDir "backend\.env"
$baseUrl = "http://127.0.0.1:$Port"
$targetUrl = "$baseUrl/#$Route"

if (-not (Test-Path $modelFile)) {
    Write-Error "Missing model artifact: $modelFile`nRun: uv run --project smartshield/backend --no-sync python -m smartshield.backend.scripts.offline_pipeline build --output smartshield/backend/data/model-v1"
    exit 1
}

if ($Online -and -not (Test-Path $envFile)) {
    Write-Error "Online mode requested, but $envFile was not found.`nCopy smartshield/backend/.env.example to smartshield/backend/.env and configure credentials first, or omit -Online for offline mode."
    exit 1
}

function Test-SmartShieldHealth {
    param([string]$Url)
    try {
        return Invoke-RestMethod -Uri "$Url/api/v1/health" -Method Get -TimeoutSec 2
    } catch {
        return $null
    }
}

$existing = Test-SmartShieldHealth -Url $baseUrl
if ($null -ne $existing) {
    $modeLabel = if ($existing.mockLlm) { "OFFLINE (MOCK_LLM=true)" } else { "ONLINE (DeepSeek)" }
    Write-Host "[SmartShield] Server is already running on $baseUrl [$modeLabel]." -ForegroundColor Green
    if ($Rebuild) {
        Write-Host "[SmartShield] Rebuilding frontend bundle..." -ForegroundColor Cyan
        Push-Location $repoRoot
        try {
            & npm run build --prefix smartshield/frontend
            if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
        } finally {
            Pop-Location
        }
    }
    if ($ResetActions) {
        $reset = Invoke-RestMethod -Uri "$baseUrl/api/v1/demo/reset-actions" -Method Post -TimeoutSec 5
        Write-Host "[SmartShield] Reset local demo actions: $($reset.resetCount) cleared." -ForegroundColor Yellow
    }
    Write-Host "[SmartShield] Ready: $targetUrl" -ForegroundColor Green
    if ($Open) {
        Start-Process $targetUrl
    }
    exit 0
}

Push-Location $repoRoot
try {
    if ($Rebuild -or -not (Test-Path $distIndex)) {
        Write-Host "[SmartShield] Building frontend production bundle..." -ForegroundColor Cyan
        & npm run build --prefix smartshield/frontend
        if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    }

    $uvArgs = @("run", "--project", "smartshield/backend", "--no-sync")
    if ($Online) {
        $uvArgs += @("--env-file", "smartshield/backend/.env")
        Write-Host "[SmartShield] Starting server in ONLINE mode (smartshield/backend/.env)..." -ForegroundColor Cyan
    } else {
        Write-Host "[SmartShield] Starting server in OFFLINE mode (zero network dependency)..." -ForegroundColor Cyan
    }
    $uvArgs += @("python", "-m", "uvicorn", "smartshield.backend.app.main:app", "--host", "127.0.0.1", "--port", "$Port")

    $readyJob = $null
    if ($ResetActions -or $Open) {
        $readyJob = Start-Job -ArgumentList $baseUrl, $targetUrl, ([bool]$ResetActions), ([bool]$Open) -ScriptBlock {
            param($Base, $Target, $DoReset, $DoOpen)
            for ($i = 0; $i -lt 60; $i++) {
                try {
                    $null = Invoke-RestMethod -Uri "$Base/api/v1/health" -Method Get -TimeoutSec 2
                    if ($DoReset) {
                        $null = Invoke-RestMethod -Uri "$Base/api/v1/demo/reset-actions" -Method Post -TimeoutSec 5
                    }
                    if ($DoOpen) {
                        Start-Process $Target
                    }
                    break
                } catch {
                    Start-Sleep -Milliseconds 500
                }
            }
        }
    }

    Write-Host "[SmartShield] Presentation URL: $targetUrl (Press Ctrl+C to stop)" -ForegroundColor Green
    try {
        & uv @uvArgs
    } finally {
        if ($null -ne $readyJob) {
            Stop-Job $readyJob -ErrorAction SilentlyContinue | Out-Null
            Remove-Job $readyJob -Force -ErrorAction SilentlyContinue | Out-Null
        }
    }
} finally {
    Pop-Location
}
