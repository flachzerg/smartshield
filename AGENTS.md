# SmartShield — AI Agent & Contributor Guide

> Read this file first before modifying code or running commands. Detailed module specs live in `smartshield/AGENTS.md` and `smartshield/README.md`.

## 1. Repository Map

- `smartshield/backend/` — FastAPI + LightGBM + TreeSHAP + DeepSeek streaming investigation chat & multi-account network API (`app/main.py`, `app/services/`, `tests/`).
- `smartshield/frontend/` — React 18 + Vite + TypeScript workbench (`#dashboard`, `#investigation`, `#sandbox`) and full-screen presentation theater (`#showcase` with interactive `force-graph` multi-account financial knowledge graph + right-half AI chat).
- `smartshield/scripts/` — Bootstrap scripts (`setup_teammate.ps1` / `setup_teammate.sh`), local launcher (`start_demo.ps1`), and pre-release gate (`preflight_release.ps1`).
- `smartshield/openspec/` — OpenSpec proposals, specs, design docs, and tasks.
- **Gitignored local runtime paths** (never commit): `smartshield/backend/data/`, `smartshield/backend/state/`, `smartshield/backend/.env`, `smartshield/frontend/dist/`, `node_modules/`, `data/dcic2023/`, `tmp/`.

## 2. Bootstrap (Run from Repo Root)

Prerequisites: **Python 3.11 + `uv`**, **Node.js 20/24 + `npm`**.

- **Windows (PowerShell)**:
  ```powershell
  .\smartshield\scripts\setup_teammate.ps1
  .\smartshield\scripts\start_demo.ps1 -ResetActions -Open
  ```
- **macOS / Linux (Bash)**:
  ```bash
  bash smartshield/scripts/setup_teammate.sh
  uv run --project smartshield/backend --no-sync python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017
  ```

The setup script downloads the prebuilt `model-v1.zip` artifact from GitHub Release (`data-model-v1`) into `smartshield/backend/data/model-v1/`, syncs Python & npm dependencies, and builds `smartshield/frontend/dist/`.

- **Showcase URL**: `http://127.0.0.1:8017/#showcase`
- **Workbench URL**: `http://127.0.0.1:8017/#dashboard`
- **Offline vs Online LLM**: Works offline by default (`MOCK_LLM=true`). For real DeepSeek streaming, copy `smartshield/backend/.env.example` to `smartshield/backend/.env`, configure `DEEPSEEK_API_KEY` and `MOCK_LLM=false`, and pass `--env-file smartshield/backend/.env`.

## 3. Mandatory Verification Before Committing

Run from the repository root:

```powershell
uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests -v
npm test --prefix smartshield/frontend
npm run build --prefix smartshield/frontend
.\smartshield\scripts\preflight_release.ps1
```

## 4. Engineering Guardrails

1. **Branching**: Create a feature branch (`git checkout -b feat/<topic>`) before editing; pull latest `main` before merging.
2. **Preserve Contracts**: Keep default hash route `#dashboard`, preserve existing workbench pages (`#dashboard`, `#investigation`, `#sandbox`), and never break `InvestigationChat` or API schemas in `smartshield/backend/app/schemas.py`.
3. **Visual Style**: Strict **Warm Institutional Light Mode** (warm alabaster `#F6F4EE`/`#F6F5F1`, carbon ink `#161615`, crimson `#DC2626`, amber `#F59E0B`, emerald `#10B981`, teal `#0D9488`). Avoid generic blue-purple gradients; keep UI copy plain and jargon-free.
4. **No Secrets or Local Artifacts**: Never commit `.env`, API keys, local paths, personal data, `backend/data/`, `backend/state/`, `frontend/dist/`, `node_modules/`, or `tmp/`. Do not add new dependencies without explicit approval.
5. **Verified Baseline Metrics**: Validation split ROC AUC `0.9364`, AP `0.8738`, threshold `0.65` -> `62` alerts / `57` TP / `5` FP / `CNY 16,003,928.72` outflows; Case A `97.41%` vs Case B `11.34%`; Sandbox `12.03% -> 47.61% -> 68.05%`.
