"""Verify account-isolated scenario scoring against a real, signal-sensitive LightGBM booster."""

from copy import deepcopy
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import lightgbm as lgb
import numpy as np
import pandas as pd

from smartshield.backend.app.services.data import clean_transactions
from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS, extract_features
from smartshield.backend.app.services.scenarios import simulate
from smartshield.backend.app.services.workbench import Workbench


RELEASE = Path(__file__).resolve().parents[1] / "data" / "model-v1"


class ScenarioLedger:
    """Expose the Workbench inputs for one visible account and a real fitted binary model."""

    def __init__(self) -> None:
        """Create an ordered ledger whose original source positions differ from sorted positions."""
        profile = pd.DataFrame([{"age": 35, "khrq": pd.Timestamp("2010-01-01"), "khjgdh": "001",
                                 "xb": "1", "split": "VAL", "black_flag": 0}],
                               index=pd.Index(["AA"], name="zhdh"))
        raw = [{"zhdh": "AA", "jylsxh": "first-000002", "dfzh": "B", "jdbj": 1, "jyje": 100,
                "zhye": 300, "dfhh": "BR", "jyrq": "2020-04-15", "jysj": "11:00:00",
                "jyqd": "C", "zydh": "Z", "dfmccd": "2"},
               {"zhdh": "AA", "jylsxh": "prior-000001", "dfzh": "B", "jdbj": 1, "jyje": 100,
                "zhye": 200, "dfhh": "BR", "jyrq": "2020-04-14", "jysj": "10:00:00",
                "jyqd": "C", "zydh": "Z", "dfmccd": "2"}]
        features, self.ledger = extract_features(profile, clean_transactions(pd.DataFrame(raw)))
        self.accounts = profile.drop(columns="age").join(features)
        matrix = pd.concat([features[list(FEATURE_COLUMNS)]] * 40, ignore_index=True)
        matrix["last_24h_equal_10m_cnt"] = [0, 1] * 20
        self.model = lgb.train({"objective": "binary", "verbosity": -1, "min_data_in_leaf": 2,
                                "num_threads": 1}, lgb.Dataset(matrix, label=[0, 1] * 20), 12)
        self.accounts["risk_score"] = self.model.predict(features[list(FEATURE_COLUMNS)], num_threads=1)

    def history(self, account_id: str) -> pd.DataFrame:
        """Return the historical rows, deliberately sharing the fixture's original DataFrame."""
        self.accounts.loc[account_id]
        return self.ledger

    def contributions(self, account_id: str) -> pd.Series:
        """Compute baseline TreeSHAP with the same fitted fixture model used for simulation."""
        values = self.model.predict(self.accounts.loc[[account_id], list(FEATURE_COLUMNS)], pred_contrib=True, num_threads=1)[0]
        return pd.Series(values, index=[*FEATURE_COLUMNS, "base_value"])

    def detail(self, account_id: str) -> dict:
        """Return account visibility, baseline classification and an existing disposition."""
        score = float(self.accounts.loc[account_id, "risk_score"])
        return {"riskScore": score, "riskLevel": "LOW" if score < .35 else "HIGH", "actionStatus": "GRAYLIST"}


class ScenarioTests(unittest.TestCase):
    """Check manual field boundaries, reproducible citations, balances, and genuine model outputs."""

    def setUp(self) -> None:
        """Supply an out-of-order input where only its chronological pair can move the score."""
        self.book = ScenarioLedger()
        self.rows = [{"time": "03:12:00", "direction": "OUT", "amount": 510.01, "counterpartyId": "shop"},
                     {"time": "03:10:00", "direction": "IN", "amount": 510.01, "counterpartyId": "buyer"}]

    def test_anchor_and_original_evidence_survive_real_tree_inference(self) -> None:
        """The pair changes the trained split, attribution, graph and balances only inside the scenario."""
        original = self.book.ledger.copy(deep=True)
        initial = self.book.accounts.copy(deep=True)
        submitted = deepcopy(self.rows)
        result = simulate(self.book, "AA", self.rows)
        self.assertEqual(result["oldScore"], initial.loc["AA", "risk_score"])
        expected = initial[list(FEATURE_COLUMNS)].copy()
        expected["last_24h_equal_10m_cnt"] = 1
        self.assertAlmostEqual(result["newScore"], float(self.book.model.predict(expected, num_threads=1)[0]))
        self.assertGreater(result["newScore"], result["oldScore"])
        self.assertGreater(result["computeMs"], 0)
        detail = result["detail"]
        self.assertEqual(detail["riskScore"], result["newScore"])
        self.assertEqual(detail["actionStatus"], "GRAYLIST")
        first = detail["shapFeatures"][0]
        self.assertEqual(first["featureKey"], "last_24h_equal_10m_cnt")
        self.assertEqual(first["rawValue"], 1)
        contribution = self.book.model.predict(expected, pred_contrib=True, num_threads=1)[0]
        self.assertAlmostEqual(first["shapValue"], contribution[FEATURE_COLUMNS.index(first["featureKey"])])
        transactions = detail["transactions"]
        by_id = {tx["txId"]: tx for tx in transactions}
        self.assertEqual(len(by_id), 4)
        self.assertEqual(by_id["first-000002"]["sourceRow"], 0)
        self.assertEqual(by_id["prior-000001"]["sourceRow"], 1)
        injected = sorted((tx for tx in transactions if tx["isSimulated"]), key=lambda tx: tx["time"])
        self.assertEqual([tx["date"] for tx in injected], ["2020-04-16"] * 2)
        self.assertEqual([tx["balanceAfter"] for tx in injected], [810.01, 300.0])
        self.assertTrue(all("10分钟等额收付" in tx["anomalyTags"] for tx in injected))
        self.assertTrue(all(tx["sourceRow"] is None for tx in injected))
        self.assertEqual(sum(edge["txCount"] for edge in detail["fundGraph"]["edges"]), 4)
        self.assertEqual(by_id.keys(), {tx["txId"] for tx in simulate(self.book, "AA", self.rows)["detail"]["transactions"]})
        self.assertEqual(submitted, self.rows)
        pd.testing.assert_frame_equal(original, self.book.ledger)
        pd.testing.assert_frame_equal(initial, self.book.accounts)

    def test_same_second_five_rows_get_distinct_repeatable_ids(self) -> None:
        """Identical user inputs at one second still yield five independently addressable ledger rows."""
        result = simulate(self.book, "AA", [self.rows[1]] * 5)["detail"]
        new = [tx for tx in result["transactions"] if tx["isSimulated"]]
        self.assertEqual(len({tx["shortId"] for tx in new}), 5)
        np.testing.assert_allclose(sorted(tx["balanceAfter"] for tx in new),
                                   [810.01, 1320.02, 1830.03, 2340.04, 2850.05])

    def test_invalid_scenario_does_not_score(self) -> None:
        """Reject invalid count, currency, time, peer, direction and ineligible baselines."""
        bad = [[], [self.rows[0]] * 6, [{}]]
        for field, values in {"amount": [0, -1, 0.001, float("nan"), float("inf"), True, "oops", 1e30],
                              "time": ["25:00:00", "3:10:00", "03:60:00", "tomorrow"],
                              "direction": ["in", "CREDIT"], "counterpartyId": [" ", None]}.items():
            bad.extend([{**self.rows[0], field: value}] for value in values)
        for rows in bad:
            with self.subTest(rows=rows), self.assertRaises(ValueError):
                simulate(self.book, "AA", rows)
        with self.assertRaises(KeyError):
            simulate(self.book, "unknown", self.rows)
        self.book.accounts.loc["AA", "risk_score"] = .75
        with self.assertRaises(ValueError):
            simulate(self.book, "AA", self.rows)


@unittest.skipUnless((RELEASE / "lgb_model.txt").is_file(), "publish model-v1 for the demo scenario check")
class PublishedScenarioTests(unittest.TestCase):
    """Pin both same-account classroom scenarios to genuine inference by the published model."""

    def test_funded_fifth_row_changes_medium_to_high_on_the_same_baseline(self) -> None:
        """Reproduce both observed grades and preserve the known benign account's original evidence."""
        baseline = "FD3514FBFDA5B208"
        template = [
            {"time": "03:10:00", "direction": "IN", "amount": 5000, "counterpartyId": "SIM-IN-01"},
            {"time": "03:10:57", "direction": "OUT", "amount": 5000, "counterpartyId": "SIM-OUT-01"},
            {"time": "03:11:00", "direction": "IN", "amount": 5000, "counterpartyId": "SIM-IN-02"},
            {"time": "03:12:00", "direction": "OUT", "amount": 5000, "counterpartyId": "SIM-OUT-02"},
        ]
        with TemporaryDirectory() as directory:
            book = Workbench(RELEASE, Path(directory) / "actions.json")
            before = book.detail(baseline)
            result = simulate(book, baseline, template)
            preset = book.cases()["caseHighSandbox"]
            self.assertEqual(preset["accountId"], baseline)
            self.assertEqual(preset["transactions"][1:], template)
            self.assertEqual(preset["transactions"][0], {
                "time": "03:09:00", "direction": "OUT", "amount": 501.85, "counterpartyId": "SIM-SWEEP-01",
            })
            high = simulate(book, preset["accountId"], preset["transactions"])
            self.assertEqual(book.detail(baseline), before)
        self.assertEqual(before["trueLabel"], 0)
        self.assertEqual(len(before["transactions"]), 50)
        self.assertEqual(before["riskLevel"], "LOW")
        self.assertEqual(result["detail"]["riskLevel"], "MEDIUM")
        self.assertAlmostEqual(result["oldScore"], .12026073991037214, places=7)
        self.assertAlmostEqual(result["newScore"], .47612474621956397, places=7)
        injected = [tx for tx in result["detail"]["transactions"] if tx["isSimulated"]]
        self.assertEqual(len(injected), 4)
        self.assertTrue(all("10分钟等额收付" in tx["anomalyTags"] for tx in injected))
        self.assertEqual(high["oldScore"], result["oldScore"])
        self.assertAlmostEqual(high["newScore"], .6804964857997574, places=7)
        self.assertEqual(high["detail"]["riskLevel"], "HIGH")
        self.assertEqual(len(high["detail"]["transactions"]), 55)
        new_rows = sorted((tx for tx in high["detail"]["transactions"] if tx["isSimulated"]),
                          key=lambda tx: tx["time"])
        self.assertEqual([tx["balanceAfter"] for tx in new_rows], [0, 5000, 0, 5000, 0])
