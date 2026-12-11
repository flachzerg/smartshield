"""Check deterministic account-level label isolation with the published class counts."""

import unittest

import pandas as pd

from smartshield.backend.app.services.cohorts import assign_splits


class CohortTests(unittest.TestCase):
    """Check stratification without depending on a particular pseudorandom permutation."""

    def test_real_class_sizes_and_row_order_invariance(self) -> None:
        """Keep all test labels missing and obtain 90 positives and 270 negatives in validation."""
        labels = pd.Series([1] * 300 + [0] * 900 + [pd.NA] * 4800, dtype="Int8",
                           index=pd.Index([f"{i:016d}" for i in range(6000)], name="zhdh"))
        split = assign_splits(labels)
        self.assertEqual(split.value_counts().to_dict(), {"TEST": 4800, "TRAIN": 840, "VAL": 360})
        self.assertEqual(labels[split == "VAL"].value_counts().to_dict(), {0: 270, 1: 90})
        self.assertTrue(labels[split == "TEST"].isna().all())
        pd.testing.assert_series_equal(split.sort_index(), assign_splits(labels.sample(frac=1, random_state=3)).sort_index())
