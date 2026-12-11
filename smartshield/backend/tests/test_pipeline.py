"""Exercise the public data-preparation command and its output publication guarantees."""

import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest

import pandas as pd

from smartshield.backend.scripts.offline_pipeline import quality_counts
from test_data import write_fixture


class PipelineTests(unittest.TestCase):
    """Run the CLI with real CSV inputs, including reruns against existing output."""

    def test_holdout_counts_are_json_serializable(self) -> None:
        """Serialize real nullable Int8 labels including both observed validation classes."""
        summary = pd.DataFrame({"black_flag": pd.array([1, 0, None], dtype="Int8"),
                                "split": ["VAL", "VAL", "TEST"], "equal_in_out_10m_cnt": [1, 0, 2]})
        ledger = pd.DataFrame({"jyrq": ["2020-05-31"], "signed_cents": [100], "zhdh": ["a"], "ts": [1]})
        audit = json.loads(json.dumps(quality_counts(summary, ledger)))
        self.assertEqual(audit["validation_labels"], {"0": 1, "1": 1})

    def test_prepare_and_rerun_safety(self) -> None:
        """Prepare a two-account dataset and verify the prepared output survives a rejected rerun."""
        with TemporaryDirectory() as name:
            folder = Path(name)
            write_fixture(folder)
            dest = folder / "prepared"
            command = [sys.executable, "-m", "smartshield.backend.scripts.offline_pipeline",
                       "prepare", "--input", str(folder), "--output", str(dest)]
            run = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertEqual(run.returncode, 0, run.stderr)
            summary = pd.read_csv(dest / "account_features.csv", dtype={"zhdh": str}).set_index("zhdh")
            self.assertEqual(summary.loc["0001", "outgoing_abs_sum"], 2.50)
            self.assertEqual(summary.loc["0002", "tx_count"], 0)
            audit = json.loads((dest / "quality.json").read_text(encoding="utf-8"))
            self.assertEqual((audit["transactions"], audit["negative_amounts"], audit["same_second_extra_rows"]), (2, 1, 1))
            rerun = subprocess.run(command, capture_output=True, text=True, check=False)
            self.assertNotEqual(rerun.returncode, 0)
            self.assertIn("FileExistsError", rerun.stderr)
            self.assertEqual(audit, json.loads((dest / "quality.json").read_text(encoding="utf-8")))
