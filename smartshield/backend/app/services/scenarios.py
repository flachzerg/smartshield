"""Recompute an ephemeral account scenario using the offline features and the published booster."""

from __future__ import annotations

from datetime import time
from decimal import Decimal, InvalidOperation
from hashlib import sha256
import json
import re
from time import perf_counter
from typing import TYPE_CHECKING

import pandas as pd

from .evidence import FEATURE_METADATA, make_detail, risk_level
from .feature_eng import FEATURE_COLUMNS, extract_features

if TYPE_CHECKING:
    from .workbench import Workbench


def sweep_and_pairs(opening_balance: float) -> list[dict[str, str | float]]:
    """Transfer the available balance, then receive and forward each of two 5,000-yuan payments."""
    return [
        {"time": "03:09:00", "direction": "OUT", "amount": opening_balance, "counterpartyId": "SIM-SWEEP-01"},
        {"time": "03:10:00", "direction": "IN", "amount": 5000, "counterpartyId": "SIM-IN-01"},
        {"time": "03:10:57", "direction": "OUT", "amount": 5000, "counterpartyId": "SIM-OUT-01"},
        {"time": "03:11:00", "direction": "IN", "amount": 5000, "counterpartyId": "SIM-IN-02"},
        {"time": "03:12:00", "direction": "OUT", "amount": 5000, "counterpartyId": "SIM-OUT-02"},
    ]


def presets(workbench: Workbench, account_id: str) -> dict:
    """Build next-day editable scenarios from the selected visible account's actual closing balance."""
    history = workbench.history(account_id)
    if risk_level(workbench.accounts.at[account_id, "risk_score"]) != "LOW" or history.empty:
        raise ValueError("预设剧本需要具有历史流水的低风险账户。")
    last = history.iloc[-1]
    balance = float(last.zhye)
    sweep = sweep_and_pairs(balance)
    scenarios = [{"id": "night_equal_pairs", "name": "凌晨等额试探", "description": "两组 5,000 元先收后付。",
                  "transactions": sweep[1:]}]
    if balance > 0:
        scenarios.append({"id": "sweep_and_mule", "name": "清底后等额转出", "description": "先转出期末余额，再完成两组收付。",
                          "transactions": sweep})
    burst = [{"time": f"02:0{i}:00", "direction": "IN" if i < 4 else "OUT", "amount": 10000 if i < 4 else 40000,
              "counterpartyId": f"SIM-BURST-{i+1}"} for i in range(5)]
    scenarios.append({"id": "burst_round_split", "name": "整数分散归集", "description": "四个对手各转入一万元，再集中转出。",
                      "transactions": burst})
    return {"accountId": account_id, "closingBalance": balance, "anchorDate": (last.ts + pd.Timedelta(days=1)).date().isoformat(),
            "presets": scenarios}


def _validated_rows(transactions: list[dict]) -> list[tuple[str, str, int, str]]:
    """Validate the public manual-entry format and return chronologically ordered integer cents."""
    if not isinstance(transactions, list) or not 1 <= len(transactions) <= 5:
        raise ValueError("每次模拟须提交 1 至 5 笔交易。")
    rows = []
    for number, tx in enumerate(transactions, 1):
        if not isinstance(tx, dict):
            raise ValueError(f"第 {number} 笔交易格式无效。")
        clock = tx.get("time")
        if not isinstance(clock, str) or not re.fullmatch(r"(?:[01][0-9]|2[0-3]):[0-5][0-9]:[0-5][0-9]", clock):
            raise ValueError(f"第 {number} 笔交易时间须为有效的 HH:mm:ss。")
        direction = tx.get("direction")
        if direction not in ("IN", "OUT"):
            raise ValueError(f"第 {number} 笔交易方向须为 IN 或 OUT。")
        peer = tx.get("counterpartyId")
        if not isinstance(peer, str) or not peer.strip():
            raise ValueError(f"第 {number} 笔交易缺少对手账号。")
        try:
            amount = Decimal(str(tx.get("amount")))
        except InvalidOperation as exc:
            raise ValueError(f"第 {number} 笔交易金额无效。") from exc
        if not amount.is_finite() or not Decimal("0.01") <= amount < Decimal("92233720368547758.08"):
            raise ValueError(f"第 {number} 笔交易金额超出可表示的正金额范围。")
        cents = amount * 100
        if cents != cents.to_integral_value() or Decimal(str(float(amount))) != amount:
            raise ValueError(f"第 {number} 笔交易金额须能精确表示到分。")
        rows.append((clock, direction, int(cents), peer.strip()))
    return sorted(rows, key=lambda row: row[0])


def _injected_ledger(account_id: str, history: pd.DataFrame, rows: list[tuple[str, str, int, str]]) -> pd.DataFrame:
    """Construct uniquely citable hypothetical rows on the day after this account's final transaction."""
    if history.empty:
        raise ValueError("账户没有历史流水，无法确定次日日期和起始余额。")
    latest = history.iloc[-1]
    date = pd.Timestamp(latest["ts"]).normalize() + pd.Timedelta(days=1)
    balance = Decimal(str(latest["zhye"]))
    used = {str(key)[-6:] for key in history["jylsxh"]}
    seed = json.dumps([account_id, date.isoformat(), rows], ensure_ascii=False).encode("utf-8")
    injected = []
    for index, (clock, direction, cents, peer) in enumerate(rows):
        # Stable across independent /simulate and /analyze requests for the same scenario.
        attempt = 0
        while True:
            digest = sha256(seed + f"/{index}/{attempt}".encode("ascii")).hexdigest()
            tx_id = f"SIM{index}{digest[:28]}"
            if tx_id[-6:] not in used:
                break
            attempt += 1
        used.add(tx_id[-6:])
        amount = Decimal(cents) / 100
        balance += amount if direction == "IN" else -amount
        timestamp = pd.Timestamp.combine(date.date(), time.fromisoformat(clock))
        injected.append({"zhdh": account_id, "jylsxh": tx_id, "dfzh": peer, "jdbj": int(direction == "IN"),
                         "jyrq": date.date().isoformat(), "jysj": clock, "ts": timestamp, "jyje": float(amount),
                         "amount": float(amount), "signed_cents": cents, "zhye": float(balance),
                         "source_row": -(index + 1)})
    return pd.DataFrame(injected)


def simulate(workbench: Workbench, account_id: str, transactions: list[dict]) -> dict:
    """Score one low-risk account's isolated scenario and return refreshed SHAP, graph and ledger."""
    original = workbench.detail(account_id)
    if original["riskLevel"] != "LOW":
        raise ValueError("沙盒基准账户须为低风险。")
    rows = _validated_rows(transactions)
    history = workbench.history(account_id)
    started = perf_counter()
    injected = _injected_ledger(account_id, history, rows)
    # Historical rows are already clean and ordered. Missing synthetic metadata, including
    # channel, remains missing so it cannot manufacture model inputs or survey evidence.
    ledger = pd.concat([history, injected], ignore_index=True)
    account = workbench.accounts.loc[[account_id]]
    features, annotated = extract_features(account, ledger)
    matrix = features.loc[:, list(FEATURE_COLUMNS)]
    score = float(workbench.model.predict(matrix, num_threads=1)[0])
    contributions = workbench.model.predict(matrix, pred_contrib=True, num_threads=1)[0]
    shap_row = pd.Series(contributions, index=[*FEATURE_COLUMNS, "base_value"])
    updated = account.iloc[0].copy()
    updated.update(features.iloc[0])
    updated["risk_score"] = score
    elapsed = (perf_counter() - started) * 1000
    detail = make_detail(account_id, updated, shap_row, annotated, original["actionStatus"])
    old_shap = workbench.contributions(account_id)
    deltas = [{"featureKey": key, "displayName": FEATURE_METADATA[key][0], "oldRawValue": float(account.iloc[0][key]),
               "newRawValue": float(updated[key]), "oldShap": float(old_shap[key]), "newShap": float(shap_row[key]),
               "deltaShap": float(shap_row[key] - old_shap[key]), "isShortWindow": key.startswith(("last_24h_", "last_10_"))}
              for key in FEATURE_COLUMNS]
    deltas.sort(key=lambda item: abs(item["deltaShap"]), reverse=True)
    return {"shapDeltas": deltas[:6], "oldScore": original["riskScore"], "newScore": score, "computeMs": elapsed, "detail": detail}
