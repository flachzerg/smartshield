"""Exercise account-level time windows, single-use evidence and financial denominators."""

import unittest

import numpy as np
import pandas as pd

from smartshield.backend.app.services.data import clean_transactions
from smartshield.backend.app.services.feature_eng import FEATURE_COLUMNS, extract_features
from test_data import ledger_row


def profiles(*keys: str) -> pd.DataFrame:
    """Build static input keyed by the same identifiers as the ledger rows."""
    return pd.DataFrame({"age": 30, "khrq": pd.Timestamp("2020-05-01")},
                        index=pd.Index(keys, name="zhdh"))


class FeatureTests(unittest.TestCase):
    """Exercise the same public batch interface used for single-account recomputation."""

    def test_pair_boundaries_and_signed_amounts(self) -> None:
        """Require distinct peers, positive cents, one use and an interval in (0, 600]."""
        times = ["03:00:00", "03:00:00", "03:01:00", "03:02:00", "03:10:00",
                 "03:10:01", "04:00:00", "04:10:01"]
        rows = [ledger_row(str(i), "2020-05-31", t, str(direction), amount, peer)
                for i, (t, direction, amount, peer) in enumerate(zip(
                    times, [1, 0, 0, 0, 0, 0, 1, 0],
                    ["10.01", "10.01", "10.01", "-10.01", "10.01", "10.01", "2", "2"],
                    ["a", "b", "a", "b", "b", "c", "b", "c"], strict=True))]
        frame, ledger = extract_features(profiles("0001"), clean_transactions(pd.DataFrame(rows[::-1])))
        account = frame.loc["0001"]
        self.assertEqual(account.equal_in_out_10m_cnt, 1)
        self.assertEqual(account.equal_in_out_10m_ratio, 2/8)
        self.assertEqual(account.neg_amt_cnt, 1)
        self.assertAlmostEqual(account.outgoing_abs_sum, 5 * 10.01 + 2)
        self.assertEqual(account.small_test_cnt, 2)
        self.assertEqual(account.account_age_days, 30)
        self.assertEqual(ledger.set_index("jylsxh").paired_tx_id.dropna().to_dict(), {"0": "4", "4": "0"})

    def test_per_account_windows_and_batch_parity(self) -> None:
        """Exclude the 24-hour left edge, preserve last-ten ordering, and isolate accounts."""
        rows = [ledger_row("00", "2020-05-01", "05:00:00", "1", "8", "a"),
                ledger_row("01", "2020-05-01", "05:01:00", "0", "8", "b")]
        rows.extend(ledger_row(str(i+10), "2020-05-02", "05:00:00", "1", "20", "z",
                               balance=str(i)) for i in range(10))
        rows.extend([ledger_row("z1", "2020-05-31", "01:00:00", "0", "100", "q", "0002")])
        ledger = clean_transactions(pd.DataFrame(rows[::-1]))
        full, _ = extract_features(profiles("0001", "0002", "empty"), ledger)
        single, _ = extract_features(profiles("0001"), ledger.loc[ledger.zhdh == "0001"])
        pd.testing.assert_series_equal(full.loc["0001"], single.loc["0001"], check_dtype=False)
        account = full.loc["0001"]
        self.assertEqual(account.last_24h_tx_cnt, 11)
        self.assertEqual(account.last_24h_equal_10m_cnt, 0)
        self.assertEqual(account.equal_in_out_10m_cnt, 1)
        self.assertEqual(account.last_10_tx_bal_median, 4.5)
        self.assertEqual(account.last_10_tx_in_out_ratio, 0)
        self.assertEqual(full.loc["0002", "equal_in_out_10m_cnt"], 0)
        self.assertEqual(full.loc["empty", "active_days"], 0)
        self.assertEqual(full.loc["empty", "age"], 30)
        self.assertEqual(len(FEATURE_COLUMNS), 27)
        self.assertTrue(np.isfinite(full.to_numpy()).all())

    def test_value_features_and_reanchor(self) -> None:
        """Check cash, time, peer and short-window definitions against one hand-calculated account."""
        rows = [ledger_row("01", "2020-05-01", "05:59:59", "1", "100", balance="30"),
                ledger_row("02", "2020-05-01", "06:00:00", "0", "5", "p2", balance="10"),
                ledger_row("03", "2020-05-02", "06:00:00", "0", "-5", balance="20")]
        actual, _ = extract_features(profiles("0001"), clean_transactions(pd.DataFrame(rows)))
        account = actual.loc["0001"]
        expected = dict(bal_median=20, bal_to_amt_ratio=60/110, in_out_amt_ratio=10,
                        active_days=2, tx_per_active_day=1.5, night_tx_ratio=1/3, night_amt_ratio=100/110,
                        tx_interval_median=(1+86400)/2, abs_amt_median=5, abs_amt_sum_log=np.log1p(110),
                        round_amt_ratio=1/3, small_test_cnt=1, counterparty_nunique=2, counterparty_tx_ratio=2/3,
                        in_tx_ratio=1/3, top1_counterparty_ratio=2/3, channel_nunique=1,
                        last_24h_tx_cnt=1, last_24h_night_ratio=0, last_10_tx_in_out_ratio=10)
        for name, value in expected.items():
            with self.subTest(feature=name):
                self.assertAlmostEqual(account[name], value)
