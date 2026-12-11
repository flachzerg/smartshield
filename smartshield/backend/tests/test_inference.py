"""Verify actual LightGBM fitting, holdout isolation, persisted inference and additive TreeSHAP."""

from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

import numpy as np
import pandas as pd

from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS
from smartshield.backend.app.services.inference import fit_and_explain, publish_model


class InferenceTests(unittest.TestCase):
    """Use signal-bearing synthetic features to detect leakage and invalid explanations."""

    def test_validation_labels_do_not_train_model(self) -> None:
        """Invert every validation target; only evaluation metrics may change."""
        rng = np.random.default_rng(6127)
        accounts = pd.DataFrame(rng.normal(size=(240, len(FEATURE_COLUMNS))), columns=FEATURE_COLUMNS,
                                index=pd.Index([f"{i:016d}" for i in range(240)], name="zhdh"))
        accounts["split"] = ["TRAIN"] * 150 + ["VAL"] * 70 + ["TEST"] * 20
        accounts["black_flag"] = pd.array((accounts["active_days"] > 0).astype(int), dtype="Int8")
        accounts.loc[accounts.split == "TEST", "black_flag"] = pd.NA
        accounts["outgoing_abs_sum"] = accounts.black_flag.fillna(0) * 1e9
        first = fit_and_explain(accounts)
        flipped = accounts.copy()
        val = flipped.split == "VAL"
        flipped.loc[val, "black_flag"] = 1 - flipped.loc[val, "black_flag"]
        second = fit_and_explain(flipped)
        self.assertEqual(first.model.feature_name(), list(FEATURE_COLUMNS))
        np.testing.assert_array_equal(first.scores, second.scores)
        self.assertGreater(first.metrics["roc_auc"], 0.85)
        self.assertLess(second.metrics["roc_auc"], 0.15)
        self.assertEqual(first.metrics["validation_accounts"], 70)
        raw = first.model.predict(accounts[list(FEATURE_COLUMNS)], raw_score=True)
        np.testing.assert_allclose(first.shap.sum(axis=1), raw, atol=1e-7)
        np.testing.assert_allclose(1 / (1 + np.exp(-raw)), first.scores, atol=1e-9)
        ledger = pd.DataFrame({"zhdh": accounts.index, "jylsxh": [f"T{i}" for i in range(240)]})
        with TemporaryDirectory() as name:
            output = Path(name)
            publish_model(output, accounts, ledger)
            saved = pd.read_parquet(output / "accounts_summary.parquet")
            self.assertEqual(saved.index.tolist(), accounts.index.tolist())
            np.testing.assert_allclose(saved.risk_score, first.scores)
            self.assertEqual(pd.read_parquet(output / "shap_values.parquet").shape, (240, 28))
            pd.testing.assert_frame_equal(pd.read_parquet(output / "transactions_clean.parquet"), ledger)
            self.assertTrue((output / "lgb_model.txt").is_file())
