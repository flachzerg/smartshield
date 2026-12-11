"""Read the published DCIC tables and normalize transactions for batch or single-account use."""

from io import BytesIO
from pathlib import Path
import struct
import zlib

import numpy as np
import pandas as pd


LEDGER_FIELDS = ("jylsxh", "zhdh", "dfzh", "jdbj", "jyje", "zhye", "dfhh",
                 "jyrq", "jysj", "jyqd", "zydh", "dfmccd")
LOCAL_HEADER = struct.Struct("<4s5H3I2H")


def read_split_csv(stem: Path) -> pd.DataFrame:
    """Read the single stored CSV from the three DCIC volumes and verify its original CRC32."""
    parts = [stem.with_suffix(suffix) for suffix in (".z01", ".z02", ".zip")]
    raw = b"".join(part.read_bytes() for part in parts)
    if len(raw) < 4 + LOCAL_HEADER.size or not raw.startswith(b"PK\x07\x08"):
        raise ValueError(f"{parts[0]}: missing split ZIP marker or local header")
    signature, _, flags, method, _, _, crc, size, full_size, name_len, extra_len = LOCAL_HEADER.unpack_from(raw, 4)
    if signature != b"PK\x03\x04" or flags & 9 or method != 0 or size != full_size:
        raise ValueError(f"{parts[0]}: unsupported DCIC stored ZIP layout ({flags=}, {method=}, {size=})")
    start = 4 + LOCAL_HEADER.size + name_len + extra_len
    payload = memoryview(raw)[start:start + size]
    if len(payload) != full_size or zlib.crc32(payload) != crc:
        raise ValueError(f"{stem}: transaction CSV size/CRC mismatch across {parts}")
    return pd.read_csv(BytesIO(payload), dtype=str, keep_default_na=False)


def require_fields(frame: pd.DataFrame, fields: tuple[str, ...], source: str) -> None:
    """Reject missing headers and empty source cells, including their field and row context."""
    missing = set(fields).difference(frame.columns)
    if missing:
        raise ValueError(f"{source}: missing columns {sorted(missing)}")
    for column in fields:
        values = frame[column]
        empty = values.isna() | values.eq("")
        if empty.any():
            raise ValueError(f"{source}: blank {column} at rows {frame.index[empty][:5].tolist()}")


def clean_transactions(raw: pd.DataFrame) -> pd.DataFrame:
    """Preserve source rows and signed amounts while deriving stable order, timestamp and cents."""
    require_fields(raw, LEDGER_FIELDS, "transactions")
    ledger = raw.loc[:, list(LEDGER_FIELDS)].copy()
    ledger["source_row"] = np.arange(len(raw), dtype=np.int64)
    directions = pd.to_numeric(ledger["jdbj"], errors="raise")
    bad = ~directions.isin([0, 1])
    if bad.any():
        raise ValueError(f"transactions: invalid jdbj {ledger.loc[bad, ['jylsxh', 'jdbj']].head().to_dict('records')}")
    ledger["jdbj"] = directions.astype("int8")
    for field in ("jyje", "zhye"):
        values = pd.to_numeric(ledger[field], errors="raise")
        if not np.isfinite(values).all():
            raise ValueError(f"transactions: nonfinite {field}")
        ledger[field] = values
    scaled = ledger["jyje"].to_numpy(dtype=float) * 100
    rounded = np.rint(scaled)
    invalid = ~np.isclose(scaled, rounded, rtol=0, atol=1e-5) | (np.abs(rounded) >= 2**63)
    if invalid.any():
        raise ValueError(f"transactions: jyje cannot be expressed in cents: {ledger.loc[invalid, 'jyje'].head().tolist()}")
    ledger["signed_cents"] = rounded.astype(np.int64)
    ledger["amount"] = ledger["jyje"].abs()
    ledger["ts"] = pd.to_datetime(ledger["jyrq"] + " " + ledger["jysj"], format="%Y-%m-%d %H:%M:%S")
    return ledger.sort_values(["zhdh", "ts", "jylsxh"], kind="stable", ignore_index=True)


def _account_table(path: Path, fields: tuple[str, ...]) -> pd.DataFrame:
    """Read a roster with unique string account identifiers and the specified nonempty columns."""
    frame = pd.read_csv(path, dtype=str, keep_default_na=False)
    require_fields(frame, fields, path.name)
    duplicate = frame["zhdh"].duplicated()
    if duplicate.any():
        raise ValueError(f"{path}: duplicate zhdh {frame.loc[duplicate, 'zhdh'].head().tolist()}")
    return frame.set_index("zhdh")


def load_tables(folder: Path) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Reconcile the static roster, labels and test list and return accounts and ordered ledger."""
    accounts = _account_table(folder / "账户静态信息.csv", ("zhdh", "khrq", "khjgdh", "xb", "年龄"))
    labels = _account_table(folder / "训练集标签.csv", ("zhdh", "black_flag"))
    test = _account_table(folder / "test_dataset.csv", ("zhdh",))
    overlap = labels.index.intersection(test.index)
    if len(overlap):
        raise ValueError(f"label/test zhdh overlap: {overlap[:5].tolist()}")
    difference = accounts.index.symmetric_difference(labels.index.union(test.index))
    if len(difference):
        raise ValueError(f"account roster coverage mismatch: {difference[:5].tolist()}")
    bad = ~labels.black_flag.isin(["0", "1"])
    if bad.any():
        raise ValueError(f"invalid black_flag: {labels.loc[bad].head().to_dict()}")
    accounts = accounts.rename(columns={"年龄": "age"})
    accounts["age"] = pd.to_numeric(accounts["age"], errors="raise")
    accounts["khrq"] = pd.to_datetime(accounts["khrq"], format="%Y-%m-%d")
    accounts["black_flag"] = labels["black_flag"].astype("Int8")
    stem = folder / "账户交易信息"
    csv = stem.with_suffix(".csv")
    raw = pd.read_csv(csv, dtype=str, keep_default_na=False) if csv.is_file() else read_split_csv(stem)
    transactions = clean_transactions(raw)
    unknown = pd.Index(transactions["zhdh"].unique()).difference(accounts.index)
    if len(unknown):
        raise ValueError(f"transaction zhdh outside static roster: {unknown[:5].tolist()}")
    return accounts, transactions
