"""Translate model contributions and annotated transactions into traceable account evidence."""

from collections import defaultdict
from dataclasses import dataclass
from typing import Any

import pandas as pd

from .feature_eng import FEATURE_COLUMNS


HIGH_THRESHOLD = 0.65
MEDIUM_THRESHOLD = 0.35

# Display names and units follow the definitions used by the shared feature extractor.
FEATURE_METADATA = {
    "equal_in_out_10m_cnt": ("10分钟等额收付组数", "组"),
    "equal_in_out_10m_ratio": ("10分钟等额收付流水占比", "%"),
    "bal_median": ("交易后余额中位数", "元"),
    "bal_to_amt_ratio": ("余额与交易金额之比", "倍"),
    "in_out_amt_ratio": ("收款与付款金额之比", "倍"),
    "active_days": ("交易活跃天数", "天"),
    "tx_per_active_day": ("活跃日平均交易笔数", "笔"),
    "night_tx_ratio": ("凌晨交易笔数占比", "%"),
    "night_amt_ratio": ("凌晨交易金额占比", "%"),
    "tx_interval_median": ("相邻交易间隔中位数", "秒"),
    "abs_amt_median": ("绝对交易金额中位数", "元"),
    "abs_amt_sum_log": ("绝对交易总额对数", ""),
    "round_amt_ratio": ("整百金额交易占比", "%"),
    "small_test_cnt": ("十元以内正金额交易笔数", "笔"),
    "neg_amt_cnt": ("负金额交易笔数", "笔"),
    "counterparty_nunique": ("交易对手数", "户"),
    "counterparty_tx_ratio": ("对手数与交易笔数之比", "%"),
    "in_tx_ratio": ("转入流水占比", "%"),
    "top1_counterparty_ratio": ("最常往来对手交易占比", "%"),
    "channel_nunique": ("交易渠道数", "个"),
    "last_24h_tx_cnt": ("末24小时交易笔数", "笔"),
    "last_24h_night_ratio": ("末24小时凌晨交易占比", "%"),
    "last_24h_equal_10m_cnt": ("末24小时10分钟等额收付组数", "组"),
    "last_10_tx_bal_median": ("末10笔交易余额中位数", "元"),
    "last_10_tx_in_out_ratio": ("末10笔收付款金额之比", "倍"),
    "age": ("开户人年龄", "岁"),
    "account_age_days": ("账户存续天数", "天"),
}


SHORT_TAGS = {
    "equal_in_out_10m_cnt": "等额收付组数", "equal_in_out_10m_ratio": "等额收付占比",
    "bal_median": "交易后余额", "bal_to_amt_ratio": "余额金额比", "in_out_amt_ratio": "收付金额比",
    "active_days": "交易活跃天数", "tx_per_active_day": "日均交易笔数", "night_tx_ratio": "凌晨笔数占比",
    "night_amt_ratio": "凌晨金额占比", "tx_interval_median": "交易间隔", "abs_amt_median": "单笔交易金额",
    "abs_amt_sum_log": "交易总额对数", "round_amt_ratio": "整百交易占比", "small_test_cnt": "小额交易笔数",
    "neg_amt_cnt": "负额交易笔数", "counterparty_nunique": "交易对手数", "counterparty_tx_ratio": "对手笔数比",
    "in_tx_ratio": "转入流水占比", "top1_counterparty_ratio": "首要对手占比", "channel_nunique": "交易渠道数",
    "last_24h_tx_cnt": "末日交易笔数", "last_24h_night_ratio": "末日凌晨占比", "last_24h_equal_10m_cnt": "末日等额组数",
    "last_10_tx_bal_median": "末十笔余额", "last_10_tx_in_out_ratio": "末十笔收付比", "age": "开户人年龄",
    "account_age_days": "账户存续天数",
}


def risk_level(score: float) -> str:
    """Classify the model probability on the fixed inclusive queue boundaries."""
    if score >= HIGH_THRESHOLD:
        return "HIGH"
    return "MEDIUM" if score >= MEDIUM_THRESHOLD else "LOW"


def _risk_tag(key: str, row: pd.Series) -> str:
    """Describe a positive model effect using observable behavior and the actual business units."""
    raw = float(row[key])
    name, unit = FEATURE_METADATA[key]
    displayed = raw * 100 if unit == "%" else raw
    value = f"{displayed:,.2f}".rstrip("0").rstrip(".")
    if key == "equal_in_out_10m_cnt" and raw > 0:
        return f"10分钟内等额转手 {value} 组"
    if key == "tx_per_active_day" and raw > 0:
        return f"{int(row['active_days'])} 个活跃日内日均交易 {value} 笔"
    if key == "last_24h_tx_cnt" and raw > 0:
        fraction = raw / row["tx_count"]
        share = f"{fraction:.1%}".replace(".0%", "%")
        if fraction >= 0.5 and row["active_days"] > 1:
            return f"交易集中在末24小时（{value} 笔，占全部流水 {share}）"
        return f"末24小时发生 {value} 笔，占全部流水 {share}"
    if key == "bal_median" and raw < row["abs_amt_median"]:
        return f"余额中位数 {value} 元，低于单笔交易额中位数"
    if key == "tx_interval_median" and raw > 0:
        return f"相邻两笔交易间隔中位数 {value} 秒"
    return f"{name} {value}{unit}"


def _explanation(row: pd.Series, shap_row: pd.Series) -> tuple[list[dict[str, Any]], list[str]]:
    """Rank all signed effects by magnitude and select positive risk tags independently."""
    features = []
    for key in FEATURE_COLUMNS:
        name, unit = FEATURE_METADATA[key]
        raw = float(row[key])
        contribution = float(shap_row[key])
        feature = {"featureKey": key, "displayName": name, "rawValue": raw, "shapValue": contribution}
        display = raw * 100 if unit == "%" else raw
        feature["formattedValue"] = f"{display:,.2f}".rstrip("0").rstrip(".") + (unit or "（对数）")
        if contribution > 0:
            feature["shortTag"] = SHORT_TAGS[key]
            feature["riskTag"] = _risk_tag(key, row)
        features.append(feature)
    by_magnitude = sorted(features, key=lambda item: abs(item["shapValue"]), reverse=True)
    by_risk = sorted((f for f in features if f["shapValue"] > 0), key=lambda f: -f["shapValue"])
    return by_magnitude, [f["riskTag"] for f in by_risk[:3]]


def headline_tags(shap_row: pd.Series) -> list[str]:
    """Select the three strongest distinct positive feature labels in stable model-column order."""
    ranked = sorted(FEATURE_COLUMNS, key=lambda key: -shap_row[key])
    return list(dict.fromkeys(SHORT_TAGS[key] for key in ranked if shap_row[key] > 0))[:3]


def _equal_pair_evidence(ledger: pd.DataFrame, features: list[dict[str, Any]]) -> dict[str, Any]:
    """Resolve the saved reciprocal row annotations and reconcile the result with the model input."""
    key = "equal_in_out_10m_cnt"
    rank = next(i for i, feature in enumerate(features, 1) if feature["featureKey"] == key)
    feature = features[rank - 1]
    matched = ledger.loc[ledger["paired_source_row"].notna() | ledger["paired_tx_id"].notna()]
    by_source = {int(tx.source_row): tx for tx in matched.itertuples(index=False)}
    if len(by_source) != len(matched):
        raise ValueError("Duplicate source row in equal pair annotations")
    pairs = []
    used: set[int] = set()
    for out_source, outgoing in by_source.items():
        if outgoing.jdbj != 0:
            continue
        if pd.isna(outgoing.paired_source_row):
            raise ValueError(f"Missing incoming source row for pair at {out_source}")
        in_source = int(outgoing.paired_source_row)
        incoming = by_source.get(in_source)
        if (incoming is None or incoming.jdbj != 1 or pd.isna(incoming.paired_source_row)
                or int(incoming.paired_source_row) != out_source
                or str(incoming.paired_tx_id) != str(outgoing.jylsxh)
                or str(outgoing.paired_tx_id) != str(incoming.jylsxh)):
            raise ValueError(f"Inconsistent equal pair links at source rows {in_source}, {out_source}")
        seconds = int((outgoing.ts - incoming.ts).total_seconds())
        if (in_source in used or out_source in used or not 0 < seconds <= 600
                or incoming.dfzh == outgoing.dfzh or incoming.signed_cents != outgoing.signed_cents
                or incoming.signed_cents <= 0):
            raise ValueError(f"Invalid equal pair at source rows {in_source}, {out_source}")
        used.update((in_source, out_source))
        pairs.append({
            "incoming": {"txId": str(incoming.jylsxh), "sourceRow": in_source if in_source >= 0 else None},
            "outgoing": {"txId": str(outgoing.jylsxh), "sourceRow": out_source if out_source >= 0 else None},
            "amount": int(outgoing.signed_cents) / 100, "elapsedSeconds": seconds,
        })
    if len(used) != len(matched) or len(pairs) != feature["rawValue"]:
        raise ValueError(f"Equal pair annotations and model input disagree: {len(matched)} annotated rows, "
                         f"{len(pairs)} verified pairs and {feature['rawValue']} model count")
    return {"count": len(pairs), "absoluteRank": rank, "shapValue": feature["shapValue"],
            "featureCount": len(features), "pairs": pairs}


@dataclass
class PeerFlow:
    """Accumulate unsigned integer cents, transaction counts and graph anomaly flags."""

    cents: int = 0
    count: int = 0
    anomaly_count: int = 0
    night_count: int = 0
    paired_count: int = 0

    def add(self, cents: int, count: int, anomaly_count: int, night_count: int, paired_count: int) -> None:
        """Include one transaction or a group of peer transactions in this total."""
        self.cents += cents
        self.count += count
        self.anomaly_count += anomaly_count
        self.night_count += night_count
        self.paired_count += paired_count

    def totals(self) -> dict[str, Any]:
        """Return reconciled counters and the observed reasons for this directional flow."""
        reasons = []
        if self.paired_count:
            reasons.append("10分钟等额收付")
        if self.night_count:
            reasons.append("凌晨交易")
        return {"totalAmount": self.cents / 100, "txCount": self.count, "anomalyTxCount": self.anomaly_count,
                "nightTxCount": self.night_count, "equalPairCount": self.paired_count, "anomalyReasons": reasons}

    def merge(self, other: "PeerFlow") -> None:
        """Include a complete peer or folded tail exactly once."""
        self.add(other.cents, other.count, other.anomaly_count, other.night_count, other.paired_count)


def _graph(account_id: str, flows: dict[str, dict[str, PeerFlow]], closing_balance: float | None) -> dict[str, list[dict[str, Any]]]:
    """Keep five anomaly-first peers on each side and fold remaining flows without losing cents."""
    center = f"center:{account_id}"
    center_flow = PeerFlow()
    nodes = []
    edges = []
    for direction, peers in flows.items():
        ranked = sorted(peers.items(), key=lambda peer: (not peer[1].anomaly_count, -peer[1].cents, peer[0]))
        displayed = [(f"{direction}:{peer}", peer, f"{direction}_PEER", flow) for peer, flow in ranked[:5]]
        if len(ranked) > 5:
            tail = PeerFlow()
            for _, flow in ranked[5:]:
                tail.merge(flow)
            side = "转入" if direction == "IN" else "转出"
            displayed.append((f"other:{direction}", f"其他 {len(ranked) - 5} 个{side}账户", "OTHER_AGG", tail))
        for node_id, label, role, flow in displayed:
            center_flow.merge(flow)
            totals = flow.totals()
            nodes.append({"id": node_id, "label": label, "role": role, **totals})
            source, target = (node_id, center) if direction == "IN" else (center, node_id)
            edges.append({"id": f"edge:{node_id}", "source": source, "target": target,
                          "isAnomaly": bool(flow.anomaly_count), **totals})
    nodes.insert(0, {"id": center, "label": account_id, "role": "CENTER",
                     "closingBalance": closing_balance, **center_flow.totals()})
    return {"nodes": nodes, "edges": edges}


def make_detail(account_id: str, row: pd.Series, shap_row: pd.Series, ledger: pd.DataFrame,
                status: str) -> dict[str, Any]:
    """Build the same account detail payload for a saved score or an isolated scenario."""
    if row["split"] not in {"VAL", "TEST"}:
        raise KeyError(account_id)
    features, tags = _explanation(row, shap_row)
    transactions = []
    flows: dict[str, dict[str, PeerFlow]] = {"IN": defaultdict(PeerFlow), "OUT": defaultdict(PeerFlow)}
    for tx in ledger.itertuples(index=False):
        direction = "IN" if tx.jdbj == 1 else "OUT"
        cents = abs(int(tx.signed_cents))
        paired = pd.notna(tx.paired_tx_id)
        anomaly_tags = []
        if paired:
            anomaly_tags.append("10分钟等额收付")
        if tx.night and cents >= 1_000_000:
            anomaly_tags.append("凌晨大额交易")
        source = int(tx.source_row)
        tx_id = str(tx.jylsxh)
        peer = str(tx.dfzh)
        transactions.append({
            "txId": tx_id, "shortId": tx_id[-6:], "sourceRow": source if source >= 0 else None,
            "isSimulated": source < 0, "date": str(tx.jyrq), "time": str(tx.jysj),
            "amount": cents / 100, "rawAmount": float(tx.jyje), "balanceAfter": float(tx.zhye),
            "direction": direction, "counterpartyId": peer, "anomalyTags": anomaly_tags,
        })
        flows[direction][peer].add(cents, 1, int(tx.night or paired), int(tx.night), int(paired))
    score = float(row["risk_score"])
    detail = {
        "accountId": account_id, "split": row["split"], "riskScore": score, "riskLevel": risk_level(score),
        "actionStatus": status, "riskTags": tags, "shapFeatures": features[:8],
        "equalPairEvidence": _equal_pair_evidence(ledger, features),
        "profile": {"openDate": pd.Timestamp(row["khrq"]).date().isoformat(), "branchId": str(row["khjgdh"]),
                    "gender": {"0": "M", "1": "F"}[str(row["xb"])], "age": int(row["age"])},
        "headlineTags": headline_tags(shap_row),
        "fundGraph": _graph(account_id, flows, float(ledger.iloc[-1].zhye) if len(ledger) else None), "transactions": transactions,
    }
    if row["split"] == "VAL":
        detail["trueLabel"] = int(row["black_flag"])
    return detail
