"""Replay the four- and five-entry classroom scenarios on every eligible labeled holdout account."""

import argparse
from collections import Counter
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any

from smartshield.backend.app.services.evidence import MEDIUM_THRESHOLD, risk_level
from smartshield.backend.app.services.scenarios import simulate
from smartshield.backend.app.services.workbench import Workbench, sweep_and_pairs


def check_cohort(book: Workbench) -> dict[str, Any]:
    """Score both funded sequences from the same original history and retain each account's result."""
    val = book.accounts.loc[book.accounts.split.eq("VAL")]
    normal = val.loc[val.black_flag.eq(0)]
    low = normal.loc[normal.risk_score.lt(MEDIUM_THRESHOLD)].sort_index()
    results = []
    for key, account in low.iterrows():
        history = book.history(key)
        balance = None if history.empty else float(history.iloc[-1].zhye)
        standard = swept = None
        if balance is not None and balance >= 0:
            rows = sweep_and_pairs(balance)
            standard = simulate(book, key, rows[1:])["newScore"]
            if balance > 0:
                swept = simulate(book, key, rows)["newScore"]
        results.append({"accountId": key, "historyRows": len(history), "closingBalance": balance,
                        "baseScore": float(account.risk_score), "fourEntryScore": standard, "fiveEntryScore": swept})
    bands = {}
    for field in ("fourEntryScore", "fiveEntryScore"):
        counts = Counter(risk_level(row[field]) for row in results if row[field] is not None)
        bands[field] = {"eligible": counts.total(), **{level: counts[level] for level in ("LOW", "MEDIUM", "HIGH")}}
    return {"validationAccounts": len(val), "labelZero": len(normal), "labelZeroLow": len(low),
            "noHistory": sum(row["historyRows"] == 0 for row in results),
            "zeroClosingBalance": sum(row["closingBalance"] == 0 for row in results),
            "bands": bands, "accounts": results}


def main() -> None:
    """Print band counts, including all account-level scores when --details is requested."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--model-dir", type=Path, default=Path(__file__).resolve().parents[1] / "data/model-v1")
    parser.add_argument("--details", action="store_true", help="Include all low-risk labeled holdout results.")
    args = parser.parse_args()
    with TemporaryDirectory() as directory:
        results = check_cohort(Workbench(args.model_dir, Path(directory) / "actions.json"))
    if not args.details:
        results.pop("accounts")
    print(json.dumps(results, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
