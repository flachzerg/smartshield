# SmartShield (智盾)

Explainable transaction-flow anti-fraud detection and AI investigation workbench evaluated on the DCIC 2023 simulated bank transaction dataset (6,000 accounts, 816,270 transactions).

## Key Capabilities

- **Risk Threshold & Portfolio Dashboard (`#dashboard`)**: Interactive threshold backtesting on the 360-account validation split (ROC AUC `0.9364`, AP `0.8738`), real-time alert counts, precision/recall trade-offs, and review cost framing.
- **Account Evidence & Ledger (`#investigation`)**: 27 account-level behavioral features, signed TreeSHAP feature attributions, rapid 10-minute equal-value pass-through pairing, and full transaction ledger filtering.
- **Multi-Account Financial Knowledge Graph & Presentation Theater (`#showcase`)**: Interactive 2D Canvas transaction network (`force-graph`, 102 real accounts & major counterparties, 119 major edges) with Radial / Constellation / 3-Column layouts, hover directional cash-flow animation, and click-to-attach AI investigation context.
- **Citation-Grounded Investigation Assistant**: Streaming Q&A and structured report generation grounded in backend ledger citations; runs offline by default (`MOCK_LLM=true`) with optional DeepSeek OpenAI-compatible integration.
- **Counterfactual Stress Sandbox (`#sandbox`)**: Live LightGBM + TreeSHAP rescoring with temporary injected transfers without mutating historical records.

## Quick Start

Prerequisites: **Python 3.11 + [`uv`](https://docs.astral.sh/uv/)**, **Node.js 20/24 + `npm`**.

### Windows (PowerShell)

```powershell
git clone https://github.com/flachzerg/smartshield.git
cd smartshield

# Download prebuilt model-v1 bundle from GitHub Release, install dependencies, and build frontend
.\smartshield\scripts\setup_teammate.ps1

# Launch local server and open the showcase view
.\smartshield\scripts\start_demo.ps1 -ResetActions -Open
```

### macOS / Linux (Bash)

```bash
git clone https://github.com/flachzerg/smartshield.git
cd smartshield

bash smartshield/scripts/setup_teammate.sh
uv run --project smartshield/backend --no-sync python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017
```

Once running:
- Presentation view: `http://127.0.0.1:8017/#showcase`
- Full risk workbench: `http://127.0.0.1:8017/#dashboard`

### Optional Online LLM Mode

By default the app runs fully offline (`MOCK_LLM=true`). To enable live DeepSeek streaming, copy `smartshield/backend/.env.example` to `smartshield/backend/.env`, set your own `DEEPSEEK_API_KEY` and `MOCK_LLM=false`, and launch with:

```powershell
uv run --project smartshield/backend --no-sync --env-file smartshield/backend/.env python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017
```

## Repository Structure

| Path | Description |
| :--- | :--- |
| [smartshield/](smartshield/README.md) | FastAPI backend, React/Vite frontend, PRD & TDD, OpenSpec specifications, tests, and launch scripts. |
| [AGENTS.md](AGENTS.md) | Coding conventions, verification commands, and AI agent workflow guidelines. |
| Release [`data-model-v1`](https://github.com/flachzerg/smartshield/releases/tag/data-model-v1) | Prebuilt model and validation parquet bundle (`model-v1.zip`, 45.85 MB). |

## Verification

```powershell
# Backend unit tests
uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests -v

# Frontend unit tests & production build
npm test --prefix smartshield/frontend
npm run build --prefix smartshield/frontend

# Full Windows preflight check (tests, build, OpenSpec, leak guard)
.\smartshield\scripts\preflight_release.ps1
```
