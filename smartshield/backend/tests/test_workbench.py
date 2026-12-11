"""Exercise policy metrics, account isolation, saved actions and representative cases."""

from concurrent.futures import ThreadPoolExecutor
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import lightgbm as lgb
import numpy as np
import pandas as pd

from smartshield.backend.app.services.data import clean_transactions
from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS, extract_features
from smartshield.backend.app.services.workbench import Workbench
from test_data import ledger_row


def publish_fixture(directory: Path) -> None:
    """Create small on-disk artifacts with hand-checkable predictions and holdout labels."""
    keys = ["TR", "A-01", "A-02", "B-01", "B-02", "T-01"]
    accounts = pd.DataFrame(
        {"age": 30, "khrq": pd.Timestamp("2019-01-01"), "khjgdh": "007", "xb": "1"},
        index=pd.Index(keys, name="zhdh"),
    )
    rows = [
        ledger_row("A000001", "2020-01-01", "02:00:00", "1", "100", "payer", "A-01"),
        ledger_row("A000002", "2020-01-01", "02:05:00", "0", "100", "payee", "A-01"),
        ledger_row("B000003", "2020-01-01", "11:00:00", "1", "999", "payer", "B-01"),
        ledger_row("B000004", "2020-01-02", "11:00:00", "0", "-777", "payee", "B-01"),
    ]
    features, ledger = extract_features(accounts, clean_transactions(pd.DataFrame(rows)))
    accounts = accounts.drop(columns="age").join(features)
    accounts["split"] = ["TRAIN", "VAL", "VAL", "VAL", "VAL", "TEST"]
    accounts["black_flag"] = pd.array([1, 1, 1, 0, 0, pd.NA], dtype="Int8")
    accounts["risk_score"] = [0.99, 0.65, 0.35, 0.1, 0.8, 0.88]
    accounts.to_parquet(directory / "accounts_summary.parquet")
    ledger.to_parquet(directory / "transactions_clean.parquet", index=False)
    shap = pd.DataFrame(0.0, index=accounts.index, columns=[*FEATURE_COLUMNS, "base_value"])
    shap.to_parquet(directory / "shap_values.parquet")
    data = lgb.Dataset(accounts[list(FEATURE_COLUMNS)], label=[1, 1, 1, 0, 0, 0])
    model = lgb.train({"objective": "binary", "verbosity": -1, "num_threads": 1}, data, 1)
    model.save_model(str(directory / "lgb_model.txt"))


class WorkbenchTests(unittest.TestCase):
    """Keep train, validation, test and simulated decisions independent on disk and in memory."""

    def setUp(self) -> None:
        """Load a new review session over valid miniature LightGBM and Parquet artifacts."""
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.directory = Path(temp.name)
        self.state = self.directory / "session" / "actions.json"
        publish_fixture(self.directory)
        self.workbench = Workbench(self.directory, self.state)

    def test_roi_is_holdout_only_and_threshold_inclusive(self) -> None:
        """Count a positive exactly at threshold, exclude test/train, and charge only false alarms."""
        roi = self.workbench.roi(0.65, 12.5)
        expected = dict(threshold=0.65, unitCost=12.5, sampleSize=4, positives=2, alerts=2,
                        tp=1, fp=1, precision=0.5, recall=0.5, interceptedAmount=100, reviewCost=12.5)
        self.assertEqual({key: roi[key] for key in expected}, expected)
        bins = roi["bins"]
        self.assertEqual(sum(item["positive"] for item in bins), 2)
        self.assertEqual(sum(item["negative"] for item in bins), 2)
        self.assertEqual((bins[0]["lower"], bins[-1]["upper"]), (0, 1))
        self.assertEqual(self.workbench.roi(0.9, 0)["bins"], bins)
        self.assertEqual(self.workbench.roi(0.9, 0)["precision"], 0)
        self.assertEqual(self.workbench.roi(0.1, 0)["reviewCost"], 0)
        for threshold, cost in [(0.099, 0), (0.901, 0), (np.nan, 1), (0.5, -1), (0.5, np.inf), (0.1, 1e308)]:
            with self.subTest(threshold=threshold, cost=cost), self.assertRaises(ValueError):
                self.workbench.roi(threshold, cost)

    def test_search_pagination_risk_bands_and_train_isolation(self) -> None:
        """Filter before pagination and reject direct access to training rows through every public read."""
        queue = self.workbench.queue(None, None, None, "", 2, 2)
        self.assertEqual((queue["total"], queue["page"], queue["pageSize"]), (5, 2, 2))
        self.assertEqual([(item["accountId"], item["riskLevel"]) for item in queue["items"]],
                         [("A-01", "HIGH"), ("A-02", "MEDIUM")])
        found = self.workbench.queue("val", "high", "pending", "a-", 1, 10)
        self.assertEqual([row["accountId"] for row in found["items"]], ["A-01"])
        self.assertEqual(found["items"][0]["outgoingAmount"], 100)
        self.assertEqual(self.workbench.queue(None, None, None, ".", 1, 10)["total"], 0)
        self.assertNotIn("trueLabel", self.workbench.detail("T-01"))
        self.assertEqual(self.workbench.detail("A-01")["trueLabel"], 1)
        for key in ["TR", "missing"]:
            for read in [self.workbench.history, self.workbench.detail]:
                with self.subTest(key=key, read=read.__name__), self.assertRaises(KeyError):
                    read(key)
            with self.assertRaises(KeyError):
                self.workbench.action(key, "FROZEN")
        for query in [("TRAIN", None, None, "", 1, 10), (None, "bad", None, "", 1, 10),
                      (None, None, None, "", 0, 10), (None, None, "bad", "", 1, 10)]:
            with self.subTest(query=query), self.assertRaises(ValueError):
                self.workbench.queue(*query)

    def test_cases_and_history_use_observed_behaviors(self) -> None:
        """Find a labeled positive with a matched pair and a labeled busy daytime low-risk example."""
        cases = self.workbench.cases()
        self.assertEqual({k: cases[k] for k in ("caseA", "caseB", "caseSandbox")}, {"caseA": "A-01", "caseB": "B-01", "caseSandbox": "B-01"})
        history = self.workbench.history("A-01")
        self.assertEqual(history["jylsxh"].tolist(), ["A000001", "A000002"])
        history.loc[:, "zhye"] = 99
        self.assertEqual(self.workbench.history("A-01")["zhye"].tolist(), [7, 7])
        self.assertTrue(self.workbench.history("T-01").empty)

    def test_sandbox_demo_requires_labeled_low_risk_and_actual_history(self) -> None:
        """Offer the evaluated scenario only while its eligibility still holds in the loaded release."""
        demo = "FD3514FBFDA5B208"
        summary_path = self.directory / "accounts_summary.parquet"
        summary = pd.read_parquet(summary_path).rename(index={"B-02": demo})
        shap_path = self.directory / "shap_values.parquet"
        pd.read_parquet(shap_path).rename(index={"B-02": demo}).to_parquet(shap_path)
        ledger_path = self.directory / "transactions_clean.parquet"
        ledger = pd.read_parquet(ledger_path)
        demo_tx = ledger.loc[ledger.zhdh.eq("B-01")].iloc[[0]].assign(
            zhdh=demo, source_row=100, jylsxh="DEMO0001", zhye=501.85,
        )
        for split, label, score, has_history, want in [
            ("VAL", 0, 0.34, True, demo), ("VAL", 0, 0.35, True, "B-01"),
            ("VAL", 1, 0.1, True, "B-01"), ("TEST", pd.NA, 0.1, True, "B-01"),
            ("VAL", 0, 0.1, False, "B-01"),
        ]:
            with self.subTest(split=split, label=label, score=score, history=has_history):
                summary.loc[demo, ["split", "black_flag", "risk_score"]] = [split, label, score]
                summary.to_parquet(summary_path)
                history = pd.concat([ledger, demo_tx]) if has_history else ledger
                history.to_parquet(ledger_path, index=False)
                cases = Workbench(self.directory, self.state).cases()
                self.assertEqual(cases["caseSandbox"], want)
                # This fixture's model stays below HIGH even on the eligible, fully funded account.
                self.assertNotIn("caseHighSandbox", cases)

    def test_normal_demonstration_case_requires_high_volume_and_turnover(self) -> None:
        """An idle but cash-rich account cannot outrank sustained high-volume daytime business."""
        summary_path = self.directory / "accounts_summary.parquet"
        summary = pd.read_parquet(summary_path)
        fields = ["tx_count", "abs_amt_sum_log", "active_days", "bal_median", "night_tx_ratio"]
        summary.loc["B-01", fields] = [139, 8, 90, 50000, 0]
        summary.loc["B-02", "risk_score"] = 0.1
        summary.loc["B-02", fields] = [992, 15, 88, 5000, 0.01]
        summary.loc["A-02", ["black_flag", "risk_score"]] = [0, 0.1]
        summary.loc["A-02", fields] = [1200, 18, 5, 900000, 0.0]
        summary.loc["T-01", ["split", "black_flag", "risk_score"]] = ["VAL", 0, 0.15]
        summary.loc["T-01", fields] = [1500, 19, 91, 7000, 0.35]
        summary.to_parquet(summary_path)
        book = Workbench(self.directory, self.state)
        self.assertEqual(book.cases()["caseB"], "B-02")

    def test_concurrent_actions_survive_restart(self) -> None:
        """Persist both concurrent writes and expose the same action in detail and filtered queue."""
        def freeze(key: str) -> dict[str, str]:
            """Freeze one account in the shared session."""
            return self.workbench.action(key, "FROZEN")

        with ThreadPoolExecutor(max_workers=2) as pool:
            responses = list(pool.map(freeze, ["A-01", "T-01"]))
        self.assertEqual(responses[1], {"accountId": "T-01", "actionStatus": "FROZEN"})
        restored = Workbench(self.directory, self.state)
        self.assertEqual(restored.detail("A-01")["actionStatus"], "FROZEN")
        self.assertEqual(restored.queue(None, None, "FROZEN", "", 1, 10)["total"], 2)
        restored.action("A-01", "PENDING")
        self.assertEqual(restored.queue(None, None, "FROZEN", "", 1, 10)["total"], 1)
        with self.assertRaises(ValueError):
            restored.action("A-01", "UNKNOWN")
        self.assertIsInstance(json.loads(self.state.read_text(encoding="utf-8")), dict)
