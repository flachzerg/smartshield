"""Shared DCIC account features and row-level evidence for offline and interactive scoring."""

from collections import defaultdict, deque

import numpy as np
import pandas as pd


FEATURE_COLUMNS = (
    "equal_in_out_10m_cnt", "equal_in_out_10m_ratio", "bal_median", "bal_to_amt_ratio", "in_out_amt_ratio",
    "active_days", "tx_per_active_day", "night_tx_ratio", "night_amt_ratio", "tx_interval_median",
    "abs_amt_median", "abs_amt_sum_log", "round_amt_ratio", "small_test_cnt", "neg_amt_cnt",
    "counterparty_nunique", "counterparty_tx_ratio", "in_tx_ratio", "top1_counterparty_ratio", "channel_nunique",
    "last_24h_tx_cnt", "last_24h_night_ratio", "last_24h_equal_10m_cnt", "last_10_tx_bal_median",
    "last_10_tx_in_out_ratio", "age", "account_age_days",
)
REFERENCE_DATE = pd.Timestamp("2020-05-31")


def _pair_positions(ledger: pd.DataFrame) -> np.ndarray:
    """Match each outgoing positive amount to the latest eligible, unused incoming row in that account."""
    times = ledger["ts"].to_numpy(dtype="datetime64[s]").astype(np.int64)
    peers = ledger["dfzh"].to_numpy()
    matches = np.full(len(ledger), -1, dtype=np.int64)
    deposits: dict[int, deque[int]] = defaultdict(deque)
    previous = None
    for i, (account, direction, cents) in enumerate(zip(ledger.zhdh, ledger.jdbj, ledger.signed_cents, strict=True)):
        if account != previous:
            deposits.clear()
            previous = account
        if cents <= 0:
            continue
        if direction == 1:
            deposits[cents].append(i)
            continue
        candidates = deposits.get(cents)
        if not candidates:
            continue
        while candidates and times[i] - times[candidates[0]] > 600:
            candidates.popleft()
        match = next((j for j in reversed(candidates) if times[j] < times[i] and peers[j] != peers[i]), None)
        if match is not None:
            candidates.remove(match)
            matches[i] = match
            matches[match] = i
    return matches


def _ratio(numerator: pd.Series, denominator: pd.Series) -> pd.Series:
    """Divide aligned account series with a defined zero for empty or zero-denominator activity."""
    return numerator.div(denominator.where(denominator.ne(0))).fillna(0.0)


def extract_features(accounts: pd.DataFrame, transactions: pd.DataFrame) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Return account aggregates and annotated rows from a clean, ordered ledger, including idle accounts."""
    ledger = transactions.reset_index(drop=True).copy()
    mate = _pair_positions(ledger)
    matched = mate >= 0
    ledger["paired_tx_id"] = pd.Series(pd.NA, index=ledger.index, dtype="string")
    ledger.loc[matched, "paired_tx_id"] = ledger["jylsxh"].to_numpy()[mate[matched]]
    ledger["paired_source_row"] = pd.array(np.where(matched, mate, -1), dtype="Int64")
    ledger.loc[matched, "paired_source_row"] = ledger["source_row"].to_numpy()[mate[matched]]
    ledger.loc[~matched, "paired_source_row"] = pd.NA
    ledger["night"] = ledger.ts.dt.hour.lt(6)
    incoming = ledger.jdbj.eq(1)
    grouped = ledger.groupby("zhdh", sort=False, observed=True)
    count = grouped.size()
    within_day = ledger.ts.gt(grouped.ts.transform("max") - pd.Timedelta(hours=24))
    inside_pair = matched.copy()
    inside_pair[matched] = within_day.to_numpy()[mate[matched]]
    calc = pd.DataFrame({
        "zhdh": ledger.zhdh, "in_amount": ledger.amount.where(incoming, 0),
        "out_amount": ledger.amount.where(~incoming, 0), "night_amount": ledger.amount.where(ledger.night, 0),
        "pair_end": matched & ~incoming, "recent_pair": inside_pair & ~incoming & within_day,
        "negative": ledger.signed_cents.lt(0), "small": ledger.signed_cents.between(1, 1000),
        "round": ledger.signed_cents.ne(0) & ledger.signed_cents.mod(10000).eq(0),
        "seconds": grouped.ts.diff().dt.total_seconds(),
    })
    sums = calc.groupby("zhdh", sort=False).sum()
    amount = grouped.amount.sum()
    frame = pd.DataFrame(index=count.index)
    frame["equal_in_out_10m_cnt"] = sums.pair_end
    frame["equal_in_out_10m_ratio"] = _ratio(sums.pair_end * 2, count)
    frame["bal_median"] = grouped.zhye.median()
    frame["bal_to_amt_ratio"] = _ratio(grouped.zhye.sum(), amount)
    frame["in_out_amt_ratio"] = _ratio(sums.in_amount, sums.out_amount)
    frame["active_days"] = grouped.jyrq.nunique()
    frame["tx_per_active_day"] = _ratio(count, frame.active_days)
    frame["night_tx_ratio"] = grouped.night.mean()
    frame["night_amt_ratio"] = _ratio(sums.night_amount, amount)
    frame["tx_interval_median"] = calc.groupby("zhdh", sort=False).seconds.median().fillna(0.0)
    frame["abs_amt_median"] = grouped.amount.median()
    frame["abs_amt_sum_log"] = np.log1p(amount)
    frame["round_amt_ratio"] = _ratio(sums["round"], count)
    frame["small_test_cnt"] = sums.small
    frame["neg_amt_cnt"] = sums.negative
    frame["counterparty_nunique"] = grouped.dfzh.nunique()
    frame["counterparty_tx_ratio"] = _ratio(frame.counterparty_nunique, count)
    frame["in_tx_ratio"] = grouped.jdbj.mean()
    busiest_peer = ledger.groupby(["zhdh", "dfzh"], sort=False).size().groupby(level="zhdh").max()
    frame["top1_counterparty_ratio"] = _ratio(busiest_peer, count)
    frame["channel_nunique"] = grouped.jyqd.nunique()
    recent = ledger.loc[within_day].groupby("zhdh", sort=False)
    frame["last_24h_tx_cnt"] = recent.size()
    frame["last_24h_night_ratio"] = recent.night.mean()
    frame["last_24h_equal_10m_cnt"] = sums.recent_pair
    last_ten = grouped.tail(10)
    frame["last_10_tx_bal_median"] = last_ten.groupby("zhdh", sort=False).zhye.median()
    last_sums = calc.loc[last_ten.index].groupby("zhdh", sort=False)[["in_amount", "out_amount"]].sum()
    frame["last_10_tx_in_out_ratio"] = _ratio(last_sums.in_amount, last_sums.out_amount)
    frame["outgoing_abs_sum"] = sums.out_amount
    frame["tx_count"] = count
    frame = frame.reindex(accounts.index, fill_value=0)
    frame["age"] = accounts.age
    frame["account_age_days"] = (REFERENCE_DATE - accounts.khrq).dt.days
    return frame.loc[:, [*FEATURE_COLUMNS, "outgoing_abs_sum", "tx_count"]], ledger
