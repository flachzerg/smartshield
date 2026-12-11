"""Verify DCIC account reconciliation, split archive integrity and ledger normalization."""

from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from zipfile import ZIP_STORED, ZipFile

import pandas as pd

from smartshield.backend.app.services.data import clean_transactions, load_tables, read_split_csv


def ledger_row(tx: str, day: str, time: str, direction: str, amount: str,
               peer: str = "p1", account: str = "0001", balance: str = "7.00") -> dict[str, str]:
    """Build one published-schema transaction, including identifier-like numeric codes."""
    return dict(jylsxh=tx, zhdh=account, jyrq=day, jysj=time, jdbj=direction,
                jyje=amount, dfzh=peer, zhye=balance, dfhh="0009", jyqd="01", zydh="02", dfmccd="3")


def write_fixture(folder: Path) -> None:
    """Write a minimal valid copy of the four input tables."""
    (folder / "账户静态信息.csv").write_text(
        "zhdh,khrq,khjgdh,xb,年龄\n0001,2019-05-31,007,0,28\n0002,2020-05-01,007,1,36\n",
        encoding="utf-8")
    (folder / "训练集标签.csv").write_text("zhdh,black_flag\n0001,1\n", encoding="utf-8")
    (folder / "test_dataset.csv").write_text("zhdh\n0002\n", encoding="utf-8")
    pd.DataFrame([ledger_row("010", "2020-05-01", "03:30:00", "0", "-2.50"),
                  ledger_row("001", "2020-05-01", "03:30:00", "1", "4.00")]
                 ).to_csv(folder / "账户交易信息.csv", index=False)


class InputTests(unittest.TestCase):
    """Exercise actual CSV reads and the original release's stored split-ZIP layout."""

    def test_keys_amount_and_tie_order(self) -> None:
        """Read source tables without stripping leading zeros or reversing cash direction."""
        with TemporaryDirectory() as name:
            folder = Path(name)
            write_fixture(folder)
            accounts, transactions = load_tables(folder)
        self.assertEqual(accounts.loc["0001", "age"], 28)
        self.assertTrue(pd.isna(accounts.loc["0002", "black_flag"]))
        self.assertEqual(accounts.loc["0001", "khjgdh"], "007")
        self.assertEqual(transactions.jylsxh.tolist(), ["001", "010"])
        self.assertEqual(transactions.jyje.tolist(), [4.00, -2.50])
        self.assertEqual(transactions.amount.tolist(), [4.0, 2.5])
        self.assertEqual(transactions.jyqd.tolist(), ["01", "01"])

    def test_invalid_direction(self) -> None:
        """Reject a transaction whose original direction code is unrecognized."""
        row = ledger_row("t", "2020-05-31", "12:00:00", "2", "1.00")
        with self.assertRaisesRegex(ValueError, "jdbj"):
            clean_transactions(pd.DataFrame([row]))

    def test_account_key_contract(self) -> None:
        """Reject duplicates, cross-split accounts and ledger foreign keys outside the roster."""
        with TemporaryDirectory() as name:
            folder = Path(name)
            for filename, value, reason in [
                ("test_dataset.csv", "zhdh\n0002\n0002\n", "duplicate"),
                ("test_dataset.csv", "zhdh\n0001\n0002\n", "overlap"),
                ("test_dataset.csv", "zhdh\n0003\n", "coverage"),
                ("训练集标签.csv", "zhdh,black_flag\n0001,2\n", "black_flag"),
            ]:
                with self.subTest(reason=reason):
                    write_fixture(folder)
                    (folder / filename).write_text(value, encoding="utf-8")
                    with self.assertRaisesRegex(ValueError, reason):
                        load_tables(folder)
            write_fixture(folder)
            path = folder / "账户交易信息.csv"
            path.write_text(path.read_text(encoding="utf-8").replace("0001", "9999"), encoding="utf-8")
            with self.assertRaisesRegex(ValueError, "9999"):
                load_tables(folder)

    def test_archive_crc(self) -> None:
        """Verify that three stored parts decode and tampering with the payload is rejected."""
        stream = BytesIO()
        with ZipFile(stream, "w", ZIP_STORED) as archive:
            archive.writestr("ledger.csv", b"zhdh,jyqd\n0001,009\n")
        raw = b"PK\x07\x08" + stream.getvalue()
        content = raw.index(b"0001")
        with TemporaryDirectory() as name:
            stem = Path(name) / "ledger"
            for ext, part in zip((".z01", ".z02", ".zip"),
                                 (raw[:content], raw[content:content+3], raw[content+3:]), strict=True):
                stem.with_suffix(ext).write_bytes(part)
            self.assertEqual(read_split_csv(stem).iloc[0].tolist(), ["0001", "009"])
            stem.with_suffix(".z02").write_bytes(b"bad")
            with self.assertRaisesRegex(ValueError, "CRC"):
                read_split_csv(stem)
