"""Prepare or score DCIC account data and publish checked artifacts to a new output directory."""

import argparse
import json
from pathlib import Path
from tempfile import TemporaryDirectory

import pandas as pd

from smartshield.backend.app.services.cohorts import SPLIT_SEED, assign_splits
from smartshield.backend.app.services.data import load_tables
from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS, extract_features


PROJECT_ROOT = Path(__file__).resolve().parents[3]


def quality_counts(summary: pd.DataFrame, ledger: pd.DataFrame) -> dict[str, object]:
    """Measure published-table counts, label isolation, tie frequency and pair prevalence by class."""
    paired = summary["equal_in_out_10m_cnt"].gt(0)
    labels = summary["black_flag"]
    return {
        "accounts": len(summary), "transactions": len(ledger), "features": len(FEATURE_COLUMNS),
        "date_start": ledger["jyrq"].min(), "date_end": ledger["jyrq"].max(),
        "active_dates": int(ledger["jyrq"].nunique()),
        "negative_amounts": int(ledger["signed_cents"].lt(0).sum()),
        "same_second_extra_rows": int(ledger.duplicated(["zhdh", "ts"]).sum()),
        "split_seed": SPLIT_SEED, "splits": summary["split"].value_counts().to_dict(),
        "validation_labels": {str(label): int(n) for label, n in
                              labels[summary["split"].eq("VAL")].value_counts().items()},
        "accounts_with_pairs_by_label": {str(label): int(paired[labels.eq(label)].sum()) for label in (0, 1)},
    }


def run_pipeline(input_dir: Path, output_dir: Path, mode: str) -> dict[str, object]:
    """Publish a complete run after checks, refusing to overwrite an earlier run."""
    if output_dir.exists():
        raise FileExistsError(f"Output already exists: {output_dir}. Choose a new run directory.")
    accounts, ledger = load_tables(input_dir)
    features, annotated = extract_features(accounts, ledger)
    summary = accounts.drop(columns="age").join(features, validate="one_to_one")
    summary["split"] = assign_splits(accounts["black_flag"])
    audit = quality_counts(summary, annotated)
    output_dir.parent.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(prefix=".smartshield-", dir=output_dir.parent) as name:
        staging = Path(name) / "artifacts"
        staging.mkdir()
        if mode == "build":
            from smartshield.backend.app.services.inference import publish_model

            audit["model"] = publish_model(staging, summary, annotated)
        elif mode == "prepare":
            csv_path = staging / "account_features.csv"
            summary.to_csv(csv_path, index=True)
            restored = pd.read_csv(csv_path, dtype={"zhdh": str}, usecols=["zhdh", "tx_count"])
            if restored.zhdh.tolist() != summary.index.tolist() or restored.tx_count.sum() != len(annotated):
                raise ValueError("prepared CSV account or transaction totals do not reconcile")
        else:
            raise ValueError(f"Unknown pipeline mode: {mode}")
        (staging / "quality.json").write_text(json.dumps(audit, indent=2, ensure_ascii=False), encoding="utf-8")
        staging.rename(output_dir)
    return audit


def main() -> None:
    """Parse CLI arguments and print machine-readable counts for the published run."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("mode", choices=["prepare", "build"])
    parser.add_argument("--input", type=Path, default=PROJECT_ROOT / "data" / "dcic2023")
    parser.add_argument("--output", type=Path, required=True, help="New destination directory")
    args = parser.parse_args()
    audit = run_pipeline(args.input, args.output, args.mode)
    print(json.dumps(audit, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
