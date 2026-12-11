<#
.SYNOPSIS
Run SmartShield pre-release verification gates without tagging or building a release ZIP.

.DESCRIPTION
Validates git hygiene, secret/runtime leak guards, model artifacts, backend unit tests,
frontend tests & production build, OpenSpec strict validation, optional live latency
benchmark, and source archive dry-run file count.

.EXAMPLE
.\smartshield\scripts\preflight_release.ps1

.EXAMPLE
.\smartshield\scripts\preflight_release.ps1 -SkipBuild -BaseUrl http://127.0.0.1:8017
#>
[CmdletBinding()]
param(
    [string]$BaseUrl = "http://127.0.0.1:8017",
    [switch]$SkipBuild,
    [switch]$SkipLiveBench
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$smartshieldDir = Join-Path $repoRoot "smartshield"
$modelDir = Join-Path $smartshieldDir "backend\data\model-v1"
$results = New-Object System.Collections.Generic.List[object]

function Add-Check {
    param([string]$Name, [string]$Status, [string]$Detail)
    $results.Add([PSCustomObject]@{ Check = $Name; Status = $Status; Detail = $Detail })
    $color = switch ($Status) {
        "PASS" { "Green" }
        "WARN" { "Yellow" }
        "SKIP" { "Cyan" }
        default { "Red" }
    }
    Write-Host ("[{0}] {1}: {2}" -f $Status, $Name, $Detail) -ForegroundColor $color
}

Push-Location $repoRoot
try {
    # 1. Git state & branch info (informational during polish)
    $branch = (& git rev-parse --abbrev-ref HEAD).Trim()
    $head = (& git rev-parse --short HEAD).Trim()
    $statusLines = @(& git status --porcelain)
    if ($statusLines.Count -eq 0) {
        Add-Check "Git working tree" "PASS" "Clean ($branch @ $head)"
    } else {
        Add-Check "Git working tree" "WARN" "$($statusLines.Count) uncommitted/untracked item(s) on $branch @ $head (review before final tag)"
    }

    # 2. Secret & runtime artifact leak guard in git index
    $tracked = @(& git ls-files)
    $leaked = @(
        $tracked | Where-Object {
            ($_ -match '(^|/)\.env(\.|$)' -and $_ -notmatch '\.env\.example$') -or
            ($_ -match '^smartshield/backend/state/') -or
            ($_ -match '^smartshield/backend/data/') -or
            ($_ -match '^smartshield/frontend/dist/') -or
            ($_ -match '(^|/)node_modules/') -or
            ($_ -match '^tmp/')
        }
    )
    if ($leaked.Count -eq 0) {
        Add-Check "Git leak guard" "PASS" "No .env secrets, runtime state, dist, or node_modules tracked"
    } else {
        Add-Check "Git leak guard" "FAIL" ("Unexpected tracked paths: " + ($leaked -join ", "))
    }

    # 3. Local model artifacts required for classroom demo
    $requiredModelFiles = @(
        "accounts_summary.parquet",
        "shap_values.parquet",
        "transactions_clean.parquet",
        "lgb_model.txt",
        "quality.json",
        "metrics.json"
    )
    $missingModel = @($requiredModelFiles | Where-Object { -not (Test-Path (Join-Path $modelDir $_)) })
    if ($missingModel.Count -eq 0) {
        Add-Check "Model artifacts (model-v1)" "PASS" "All 6 required files present"
    } else {
        Add-Check "Model artifacts (model-v1)" "FAIL" ("Missing: " + ($missingModel -join ", "))
    }

    # 4. Required documentation & release prep files
    $requiredDocs = @(
        "smartshield/README.md",
        "smartshield/PRD & TDD.md",
        "smartshield/RELEASE_CHECKLIST.md",
        "smartshield/backend/.env.example",
        "smartshield/scripts/start_demo.ps1"
    )
    $missingDocs = @($requiredDocs | Where-Object { -not (Test-Path (Join-Path $repoRoot $_)) })
    if ($missingDocs.Count -eq 0) {
        Add-Check "Classroom & release docs" "PASS" "README, PRD & TDD, RELEASE_CHECKLIST, .env.example, start_demo.ps1 present"
    } else {
        Add-Check "Classroom & release docs" "FAIL" ("Missing: " + ($missingDocs -join ", "))
    }

    # 5. Backend unit tests
    Write-Host "`n--- Running backend unit tests ---" -ForegroundColor DarkGray
    & uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests
    if ($LASTEXITCODE -eq 0) {
        Add-Check "Backend unit tests" "PASS" "unittest suite passed"
    } else {
        Add-Check "Backend unit tests" "FAIL" "unittest exited with code $LASTEXITCODE"
    }

    # 6. Frontend unit tests
    Write-Host "`n--- Running frontend unit tests ---" -ForegroundColor DarkGray
    & npm test --prefix smartshield/frontend
    if ($LASTEXITCODE -eq 0) {
        Add-Check "Frontend unit tests" "PASS" "node --test suite passed"
    } else {
        Add-Check "Frontend unit tests" "FAIL" "npm test exited with code $LASTEXITCODE"
    }

    # 7. Frontend production build
    if ($SkipBuild) {
        Add-Check "Frontend production build" "SKIP" "Skipped by -SkipBuild"
    } else {
        Write-Host "`n--- Building frontend production bundle ---" -ForegroundColor DarkGray
        & npm run build --prefix smartshield/frontend
        if ($LASTEXITCODE -eq 0) {
            Add-Check "Frontend production build" "PASS" "tsc --noEmit && vite build succeeded"
        } else {
            Add-Check "Frontend production build" "FAIL" "npm run build exited with code $LASTEXITCODE"
        }
    }

    # 8. OpenSpec strict validation
    Write-Host "`n--- Validating OpenSpec ---" -ForegroundColor DarkGray
    Push-Location $smartshieldDir
    try {
        & openspec validate --all --strict
        $specExit = $LASTEXITCODE
    } finally {
        Pop-Location
    }
    if ($specExit -eq 0) {
        Add-Check "OpenSpec strict validation" "PASS" "All specs and changes valid"
    } else {
        Add-Check "OpenSpec strict validation" "FAIL" "openspec validate exited with code $specExit"
    }

    # 9. Optional live server benchmark
    if ($SkipLiveBench) {
        Add-Check "Live API benchmark" "SKIP" "Skipped by -SkipLiveBench"
    } else {
        $health = $null
        try {
            $health = Invoke-RestMethod -Uri "$BaseUrl/api/v1/health" -Method Get -TimeoutSec 2
        } catch {
            $health = $null
        }
        if ($null -eq $health) {
            Add-Check "Live API benchmark" "SKIP" "No running server at $BaseUrl (run smartshield/scripts/start_demo.ps1 to include)"
        } else {
            $benchJson = & uv run --project smartshield/backend --no-sync python -m smartshield.backend.scripts.verify_workbench --base-url $BaseUrl --samples 5
            if ($LASTEXITCODE -eq 0) {
                $bench = $benchJson | ConvertFrom-Json
                $coreP95 = $bench.timings.core.p95Ms
                $mode = if ($health.mockLlm) { "offline" } else { "online" }
                Add-Check "Live API benchmark" "PASS" "core p95=$($coreP95)ms, mode=$mode, base=$($bench.baseRows)->$($bench.simulatedRows) rows"
            } else {
                Add-Check "Live API benchmark" "FAIL" "verify_workbench exited with code $LASTEXITCODE"
            }
        }
    }

    # 10. Source archive dry-run preview (does NOT write any ZIP or git tag)
    $smartshieldTracked = @(& git ls-files smartshield)
    Add-Check "Source ZIP dry-run preview" "PASS" "$($smartshieldTracked.Count) tracked files under smartshield/ ready for future git archive (no ZIP created)"

    Write-Host "`n=== Preflight Summary ===" -ForegroundColor White
    $results | Format-Table -AutoSize

    $failures = @($results | Where-Object { $_.Status -eq "FAIL" })
    if ($failures.Count -gt 0) {
        Write-Error "$($failures.Count) pre-release gate(s) failed."
        exit 1
    }
    Write-Host "All automated pre-release gates passed (pre-release check only; no tag or ZIP created)." -ForegroundColor Green
} finally {
    Pop-Location
}
