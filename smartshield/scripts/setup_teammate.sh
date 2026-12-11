#!/usr/bin/env bash
# Zero-experience one-command setup for SmartShield teammates and AI agents on macOS/Linux.
set -euo pipefail

RELEASE_URL="${SMARTSHIELD_MODEL_URL:-https://github.com/flachzerg/smartshield/releases/download/data-model-v1/model-v1.zip}"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
MODEL_DIR="$REPO_ROOT/smartshield/backend/data/model-v1"

REQUIRED_FILES=(
  "accounts_summary.parquet"
  "shap_values.parquet"
  "transactions_clean.parquet"
  "lgb_model.txt"
  "quality.json"
  "metrics.json"
)

for tool in uv node npm curl unzip; do
  if ! command -v "$tool" >/dev/null 2>&1; then
    echo "Error: missing required tool '$tool'. Please install it first." >&2
    exit 1
  fi
done

cd "$REPO_ROOT"

missing=0
for f in "${REQUIRED_FILES[@]}"; do
  if [[ ! -f "$MODEL_DIR/$f" ]]; then
    missing=1
    break
  fi
done

if [[ "$missing" -eq 1 || "${1:-}" == "--force" ]]; then
  echo "[1/4] Downloading prebuilt model-v1.zip from GitHub Release..."
  mkdir -p "$MODEL_DIR"
  TMP_ZIP="$(mktemp /tmp/smartshield-model-v1.XXXXXX.zip)"
  trap 'rm -f "$TMP_ZIP"' EXIT
  curl -fsSL "$RELEASE_URL" -o "$TMP_ZIP"
  unzip -qo "$TMP_ZIP" -d "$MODEL_DIR"
  echo "      Model bundle ready in smartshield/backend/data/model-v1"
else
  echo "[1/4] Model bundle already present in smartshield/backend/data/model-v1 (skipped)"
fi

echo "[2/4] Syncing Python 3.11 backend environment via uv..."
uv sync --project smartshield/backend --locked --python 3.11

echo "[3/4] Installing frontend dependencies (npm ci)..."
npm ci --prefix smartshield/frontend

echo "[4/4] Building frontend production bundle..."
npm run build --prefix smartshield/frontend

echo ""
echo "Setup complete! Start SmartShield with:"
echo "  uv run --project smartshield/backend --no-sync python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017"
echo "Then open: http://127.0.0.1:8017/#showcase"
