"""Verify account explanations, row-level provenance and directional graph reconciliation."""

import json
from pathlib import Path
import unittest

import pandas as pd

from smartshield.backend.app.services.data import clean_transactions
from smartshield.backend.app.services.evidence import make_detail
from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS, extract_features
from test_data import ledger_row


RELEASE = Path(__file__).resolve().parents[1] / "data" / "model-v1"


class EvidenceTests(unittest.TestCase):
    """Present real offline annotations through the public account detail contract."""

    def setUp(self) -> None:
        """Construct a night pair, a reversal and enough incoming peers to force aggregation."""
        accounts = pd.DataFrame({"khrq": [pd.Timestamp("2019-05-01")], "age": [36]},
                                index=pd.Index(["0001"], name="zhdh"))
        rows = [
            ledger_row("UP-123456", "2020-05-01", "01:00:00", "1", "10000", "dual"),
            ledger_row("DN-123456", "2020-05-01", "01:07:00", "0", "10000", "paired-out"),
            ledger_row("TX-000003", "2020-05-01", "06:00:00", "0", "-5", "dual"),
            ledger_row("TX-000004", "2020-05-01", "05:59:59", "1", "0.49", "night-only"),
        ]
        rows.extend(ledger_row(f"TX-{i + 5:06}", "2020-05-01", "10:00:00", "1",
                               str(10 * (i + 1)), f"peer-{i}") for i in range(6))
        features, self.ledger = extract_features(accounts, clean_transactions(pd.DataFrame(rows)))
        self.row = features.loc["0001"].astype(object)
        for key, value in dict(split="VAL", khrq=pd.Timestamp("2019-05-01"), khjgdh="003", xb="0",
                               black_flag=1, risk_score=0.65).items():
            self.row[key] = value
        self.shap = pd.Series(0.0, index=[*FEATURE_COLUMNS, "base_value"])

    def test_detail_explains_all_features_and_selects_positive_tags_independently(self) -> None:
        """Eight large protective effects must not displace three smaller risk-increasing tags."""
        self.shap.iloc[:8] = [-10, -20, -30, -40, -50, -60, -70, -80]
        self.shap.iloc[8:11] = [1, 2, 3]
        detail = make_detail("0001", self.row, self.shap, self.ledger, "PENDING")
        self.assertEqual(detail["profile"], {"age": 36, "openDate": "2019-05-01", "branchId": "003", "gender": "M"})
        self.assertEqual(detail["riskLevel"], "HIGH")
        self.assertEqual([f["shapValue"] for f in detail["shapFeatures"]], [-80, -70, -60, -50, -40, -30, -20, -10])
        self.assertEqual(len(set(detail["riskTags"])), 3)
        for feature in FEATURE_COLUMNS:
            self.shap[:] = 0
            self.shap[feature] = 1
            detail = make_detail("0001", self.row, self.shap, self.ledger, "PENDING")
            first = detail["shapFeatures"][0]
            self.assertEqual(first["featureKey"], feature)
            self.assertRegex(first["displayName"], "[\u4e00-\u9fff]")
            self.assertEqual(detail["riskTags"], [first["riskTag"]])
            self.assertEqual(first["rawValue"], self.row[feature])
        json.dumps(detail, allow_nan=False)

    def test_source_rows_and_anomaly_boundaries(self) -> None:
        """Keep colliding short IDs traceable, both sides of the pair and signed reversal intact."""
        self.ledger.loc[self.ledger.jylsxh.eq("TX-000003"), "source_row"] = -1
        detail = make_detail("0001", self.row, self.shap, self.ledger, "GRAYLIST")
        records = {row["txId"]: row for row in detail["transactions"]}
        a, b = records["UP-123456"], records["DN-123456"]
        self.assertEqual((a["shortId"], b["shortId"]), ("123456", "123456"))
        self.assertEqual((a["sourceRow"], b["sourceRow"]), (0, 1))
        self.assertIn("10分钟等额收付", a["anomalyTags"])
        self.assertIn("凌晨大额交易", b["anomalyTags"])
        ordinary = records["TX-000003"]
        self.assertEqual((ordinary["rawAmount"], ordinary["amount"], ordinary["direction"]), (-5, 5, "OUT"))
        self.assertTrue(ordinary["isSimulated"])
        self.assertIsNone(ordinary["sourceRow"])
        self.assertEqual(ordinary["anomalyTags"], [])
        self.assertNotIn("凌晨大额交易", records["TX-000004"]["anomalyTags"])

    def test_pair_legs_use_source_rows_and_allow_scenario_ids(self) -> None:
        """Equal full IDs still resolve distinct source rows; synthetic legs have their own full IDs."""
        pair = self.ledger.paired_tx_id.notna()
        self.ledger.loc[pair, ["jylsxh", "paired_tx_id"]] = "DUPLICATE-ID"
        detail = make_detail("0001", self.row, self.shap, self.ledger, "PENDING")
        self.assertEqual(detail["equalPairEvidence"]["pairs"], [{
            "incoming": {"txId": "DUPLICATE-ID", "sourceRow": 0},
            "outgoing": {"txId": "DUPLICATE-ID", "sourceRow": 1},
            "amount": 10000, "elapsedSeconds": 420,
        }])
        self.ledger.loc[self.ledger.source_row.eq(0), ["source_row", "jylsxh", "paired_tx_id", "paired_source_row"]] = [
            -1, "SIM-IN", "SIM-OUT", -2]
        self.ledger.loc[self.ledger.source_row.eq(1), ["source_row", "jylsxh", "paired_tx_id", "paired_source_row"]] = [
            -2, "SIM-OUT", "SIM-IN", -1]
        signal = make_detail("0001", self.row, self.shap, self.ledger, "PENDING")["equalPairEvidence"]
        self.assertEqual(signal["pairs"][0]["incoming"], {"txId": "SIM-IN", "sourceRow": None})
        self.assertEqual(signal["pairs"][0]["outgoing"], {"txId": "SIM-OUT", "sourceRow": None})

    def test_inconsistent_pair_metadata_rejected(self) -> None:
        """Fail on a broken backlink instead of presenting an unrelated transaction as a matched leg."""
        self.ledger.loc[self.ledger.jdbj.eq(0) & self.ledger.paired_tx_id.notna(), "paired_tx_id"] = "WRONG"
        with self.assertRaisesRegex(ValueError, "pair"):
            make_detail("0001", self.row, self.shap, self.ledger, "PENDING")

    @unittest.skipUnless((RELEASE / "transactions_clean.parquet").is_file(), "requires model-v1")
    def test_published_pair_behavior_and_full_attribution(self) -> None:
        """Independently verify A/B pair keys, provenance, elapsed seconds and full saved SHAP ranking."""
        accounts = pd.read_parquet(RELEASE / "accounts_summary.parquet")
        shap = pd.read_parquet(RELEASE / "shap_values.parquet")
        for account, count in [("9DFE1B47BB0533A2", 19), ("5A7670A750159F2B", 0)]:
            with self.subTest(account=account):
                ledger = pd.read_parquet(RELEASE / "transactions_clean.parquet", filters=[("zhdh", "=", account)])
                detail = make_detail(account, accounts.loc[account], shap.loc[account], ledger, "PENDING")
                signal = detail["equalPairEvidence"]
                ranking = shap.loc[account, list(FEATURE_COLUMNS)].abs().sort_values(ascending=False, kind="stable").index
                self.assertEqual([item["featureKey"] for item in detail["shapFeatures"]], list(ranking[:8]))
                key = "equal_in_out_10m_cnt"
                self.assertEqual((signal["absoluteRank"], signal["featureCount"]), (ranking.get_loc(key) + 1, 27))
                self.assertEqual(signal["shapValue"], shap.loc[account, key])
                self.assertEqual((len(signal["pairs"]), signal["count"]), (count, count))
                by_source = ledger.set_index("source_row")
                sources = set()
                for pair in signal["pairs"]:
                    a, b = (by_source.loc[pair[side]["sourceRow"]] for side in ("incoming", "outgoing"))
                    self.assertEqual((a.jdbj, b.jdbj), (1, 0))
                    self.assertNotEqual(a.dfzh, b.dfzh)
                    self.assertEqual((a.jylsxh, b.jylsxh), (pair["incoming"]["txId"], pair["outgoing"]["txId"]))
                    self.assertEqual((a.paired_source_row, b.paired_source_row), (b.name, a.name))
                    self.assertEqual(a.signed_cents, b.signed_cents)
                    self.assertGreater(a.signed_cents, 0)
                    self.assertEqual(round(pair["amount"] * 100), a.signed_cents)
                    self.assertEqual(pair["elapsedSeconds"], (b.ts - a.ts).total_seconds())
                    self.assertTrue(0 < pair["elapsedSeconds"] <= 600)
                    sources.update([a.name, b.name])
                self.assertEqual(len(sources), count * 2)
                if count:
                    self.assertTrue(any("50%" in tag and "72" in tag for tag in detail["riskTags"]))
                    self.assertTrue(any("余额" in tag and "单笔" in tag for tag in detail["riskTags"]))

    def test_graph_separates_directions_and_conserves_tail(self) -> None:
        """An anomalous tiny peer outranks volume, with exact counts and cents on both sides."""
        detail = make_detail("0001", self.row, self.shap, self.ledger, "PENDING")
        graph = detail["fundGraph"]
        nodes = {node["id"]: node for node in graph["nodes"]}
        center = next(n for n in nodes.values() if n["role"] == "CENTER")
        incoming = [edge for edge in graph["edges"] if edge["target"] == center["id"]]
        outgoing = [edge for edge in graph["edges"] if edge["source"] == center["id"]]
        self.assertEqual(len(incoming), 6)
        self.assertEqual(sum(e["txCount"] for e in incoming), 8)
        self.assertAlmostEqual(sum(e["totalAmount"] for e in incoming), 10210.49)
        self.assertEqual(sum(e["txCount"] for e in outgoing), 2)
        self.assertEqual(sum(e["totalAmount"] for e in outgoing), 10005)
        self.assertEqual(center["txCount"], 10)
        self.assertAlmostEqual(center["totalAmount"], 20215.49)
        peers = [n for n in nodes.values() if n["label"] == "dual"]
        self.assertEqual({n["role"] for n in peers}, {"IN_PEER", "OUT_PEER"})
        tiny = next(e for e in incoming if nodes[e["source"]]["label"] == "night-only")
        self.assertTrue(tiny["isAnomaly"])
        self.assertFalse(next(e for e in outgoing if nodes[e["target"]]["label"] == "dual")["isAnomaly"])
        tail = next(n for n in nodes.values() if n["role"] == "OTHER_AGG")
        self.assertEqual((tail["txCount"], tail["totalAmount"]), (3, 60))
        self.assertIn("3", tail["label"])
