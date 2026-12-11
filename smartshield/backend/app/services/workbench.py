"""Serve cached holdout metrics, reviewable account history and persistent analyst decisions."""

import json
import math
import os
from functools import cached_property
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import RLock
from typing import Any

import lightgbm as lgb
import numpy as np
import pandas as pd

from .evidence import HIGH_THRESHOLD, MEDIUM_THRESHOLD, headline_tags, make_detail, risk_level
from .scenarios import presets, simulate, sweep_and_pairs


STATUSES = frozenset({"PENDING", "FROZEN", "GRAYLIST", "FALSE_POSITIVE"})
SPLITS = frozenset({"VAL", "TEST"})
LEVELS = frozenset({"LOW", "MEDIUM", "HIGH"})
# Selected retrospectively for the fixed four-transaction template in the original release.
SANDBOX_DEMO_ACCOUNT = "FD3514FBFDA5B208"
SANDBOX_DEMO_CLOSING_BALANCE = 501.85


def _choice(name: str, value: str, choices: frozenset[str]) -> str:
    """Normalize a categorical filter and identify invalid input explicitly."""
    normalized = value.upper()
    if normalized not in choices:
        raise ValueError(f"Invalid {name} {value!r}; expected one of {sorted(choices)}")
    return normalized


def _distribution(validation: pd.DataFrame) -> list[dict[str, float | int]]:
    """Count each label in ten fixed probability bins, including probability one in the final bin."""
    bounds = np.arange(11) / 10
    pos = np.histogram(validation.loc[validation.black_flag.eq(1), "risk_score"], bins=bounds)[0]
    neg = np.histogram(validation.loc[validation.black_flag.eq(0), "risk_score"], bins=bounds)[0]
    return [{"lower": float(lo), "upper": float(hi), "positive": int(p), "negative": int(n)}
            for lo, hi, p, n in zip(bounds[:-1], bounds[1:], pos, neg, strict=True)]


class Workbench:
    """Own one local worker's loaded release, account-to-ledger index and action store."""

    def __init__(self, model_dir: Path, state_file: Path) -> None:
        """Load a published model exactly once and prepare immutable holdout and queue views."""
        self.accounts = pd.read_parquet(model_dir / "accounts_summary.parquet")
        self.model = lgb.Booster(model_file=str(model_dir / "lgb_model.txt"))
        self._shap = pd.read_parquet(model_dir / "shap_values.parquet")
        self._ledger = pd.read_parquet(model_dir / "transactions_clean.parquet")
        self._history_index = self._ledger.groupby("zhdh", sort=False).indices
        self._validation = self.accounts.loc[self.accounts.split.eq("VAL")]
        self._bins = _distribution(self._validation)
        visible = self.accounts.loc[self.accounts.split.isin(SPLITS)]
        self._queue = (
            visible[["split", "risk_score", "tx_count", "outgoing_abs_sum"]]
            .rename(columns={"risk_score": "riskScore", "tx_count": "txCount", "outgoing_abs_sum": "outgoingAmount"})
            .sort_index().sort_values("riskScore", ascending=False, kind="stable")
        )
        self._queue["txCount"] = self._queue["txCount"].astype(int)
        self._queue["riskLevel"] = self._queue["riskScore"].map(risk_level)
        self._state_file = state_file
        self._lock = RLock()
        self._actions: dict[str, str] = {}
        if state_file.exists():
            stored = json.loads(state_file.read_text(encoding="utf-8"))
            if not isinstance(stored, dict):
                raise ValueError(f"Expected a JSON account/status object in {state_file}")
            for account_id, status in stored.items():
                if account_id not in self._queue.index or not isinstance(status, str) or status not in STATUSES:
                    raise ValueError(f"Invalid saved disposition for {account_id!r} in {state_file}: {status!r}")
            self._actions = stored

    def roi(self, threshold: float = HIGH_THRESHOLD, unit_cost: float = 200) -> dict[str, Any]:
        """Evaluate the inclusive threshold against labeled holdout accounts and TP-only outgoing funds."""
        if not 0.1 <= threshold <= 0.9:
            raise ValueError(f"threshold must be within [0.10, 0.90], got {threshold!r}")
        if not math.isfinite(unit_cost) or unit_cost < 0:
            raise ValueError(f"unit_cost must be finite and nonnegative, got {unit_cost!r}")
        point = self._curve_points.get(threshold)
        if point is None:
            point = self._operating_point(threshold)
        selected = self._with_cost(point, unit_cost)
        cost = selected["reviewCost"]
        amount = selected["interceptedAmount"]
        ratio = amount / cost if cost else None
        if ratio is not None and not math.isfinite(ratio):
            raise ValueError("ROI ratio exceeds the supported numeric range")
        return {**selected, "unitCost": unit_cost, "sampleSize": len(self._validation),
                "positives": int(self._validation.black_flag.eq(1).sum()), "roiRatio": ratio, "netBenefit": amount - cost,
                "curve": [self._with_cost(p, unit_cost) for p in self._curve_points.values()],
                "bins": [item.copy() for item in self._bins]}

    def _operating_point(self, threshold: float) -> dict[str, Any]:
        """Measure a threshold on VAL, applying a common full-holdout P95 cap per intercepted account."""
        val = self._validation
        positive = val.black_flag.eq(1)
        flagged = val.risk_score.ge(threshold)
        amounts = val.loc[positive & flagged, "outgoing_abs_sum"]
        tp, alerts, positives = len(amounts), int(flagged.sum()), int(positive.sum())
        amount = round(float(amounts.sum()), 2)
        return {"threshold": threshold, "alerts": alerts, "tp": tp, "fp": alerts - tp,
                "precision": tp / alerts if alerts else 0.0, "recall": tp / positives if positives else 0.0,
                "interceptedAmount": amount, "top1InterceptedShare": float(amounts.max()) / amount if amount else 0.0,
                "trimmedInterceptedAmount": round(float(amounts.clip(upper=val.outgoing_abs_sum.quantile(.95)).sum()), 2)}

    @cached_property
    def _curve_points(self) -> dict[float, dict]:
        """Cache the 17 cost-independent points for this immutable model release."""
        return {n / 100: self._operating_point(n / 100) for n in range(10, 91, 5)}

    @staticmethod
    def _with_cost(point: dict, unit_cost: float) -> dict:
        """Apply caller-selected false-positive review cost without mutating the cached point."""
        cost = point["fp"] * unit_cost
        if not math.isfinite(cost):
            raise ValueError("Review cost exceeds the supported numeric range")
        return {**point, "reviewCost": cost}

    def queue(self, split: str | None = None, risk_level: str | None = None, action_status: str | None = None,
              q: str = "", page: int = 1, page_size: int = 20) -> dict[str, Any]:
        """Search the ranked VAL/TEST queue, applying every requested filter before pagination."""
        if page < 1 or not 1 <= page_size <= 100:
            raise ValueError(f"Expected page >= 1 and page_size within [1, 100], got {page=}, {page_size=}")
        frame = self._queue
        if split is not None:
            frame = frame.loc[frame.split.eq(_choice("split", split, SPLITS))]
        if risk_level is not None:
            frame = frame.loc[frame.riskLevel.eq(_choice("risk_level", risk_level, LEVELS))]
        if q:
            frame = frame.loc[frame.index.str.contains(q.strip(), regex=False, case=False)]
        with self._lock:
            statuses = self._actions
        if action_status is not None:
            selected = _choice("action_status", action_status, STATUSES)
            frame = frame.loc[[statuses.get(key, "PENDING") == selected for key in frame.index]]
        counts = {"bySplit": frame.split.value_counts(), "byRiskLevel": frame.riskLevel.value_counts(),
                  "byActionStatus": pd.Series([statuses.get(key, "PENDING") for key in frame.index], dtype=str).value_counts()}
        facets = {name: {key: int(counts[name].get(key, 0)) for key in sorted(keys)}
                  for name, keys in [("bySplit", SPLITS), ("byRiskLevel", LEVELS), ("byActionStatus", STATUSES)]}
        start = (page - 1) * page_size
        batch = frame.iloc[start:start + page_size].rename_axis("accountId").reset_index()
        batch["actionStatus"] = [statuses.get(key, "PENDING") for key in batch.accountId]
        return {"facets": facets, "items": batch.to_dict(orient="records"), "total": len(frame), "page": page, "pageSize": page_size}

    @cached_property
    def _sweep_reaches_high(self) -> bool:
        """Check the verified balance and actual model transition once per loaded release."""
        opening_balance = float(self.history(SANDBOX_DEMO_ACCOUNT).iloc[-1].zhye)
        if opening_balance != SANDBOX_DEMO_CLOSING_BALANCE:
            return False
        result = simulate(self, SANDBOX_DEMO_ACCOUNT, sweep_and_pairs(opening_balance))
        return result["newScore"] >= HIGH_THRESHOLD

    def cases(self) -> dict[str, Any]:
        """Select contrasting labeled examples and release-verified scenario presets."""
        val = self._validation
        fraud = val.loc[val.black_flag.eq(1) & val.risk_score.ge(HIGH_THRESHOLD)
                       & val.equal_in_out_10m_cnt.gt(0) & val.night_tx_ratio.gt(0)].sort_index()
        low_risk = val.loc[val.black_flag.eq(0) & val.risk_score.lt(MEDIUM_THRESHOLD)]
        normal = low_risk.loc[low_risk.equal_in_out_10m_cnt.eq(0) & low_risk.tx_count.gt(0)
                              & low_risk.night_tx_ratio.le(0.1) & low_risk.bal_median.gt(0)].sort_index()
        if fraud.empty or normal.empty:
            raise ValueError("Validation data lacks a high-risk night-pair example or a low-risk unpaired example")
        # Equal-weight percentile ranks use the observed cohort's scales for days, yuan and counts.
        fraud_rank = fraud[["equal_in_out_10m_cnt", "equal_in_out_10m_ratio", "night_tx_ratio"]].rank(pct=True).sum(axis=1)
        fraud_rank += fraud[["active_days", "bal_median"]].rank(pct=True, ascending=False).sum(axis=1)
        # A short burst or one large transaction cannot stand in for sustained high turnover.
        business = normal[["tx_count", "abs_amt_sum_log", "active_days"]].rank(pct=True)
        selection = pd.DataFrame({"weakest": business.min(axis=1), "activity": business.sum(axis=1),
                                  "night": normal.night_tx_ratio, "balance": normal.bal_median})
        best = selection.sort_values(["weakest", "activity", "night", "balance"],
                                     ascending=[False, False, True, False]).index[0]
        cases: dict[str, Any] = {"caseA": str(fraud_rank.idxmax()), "caseB": str(best), "caseSandbox": str(best)}
        if SANDBOX_DEMO_ACCOUNT in low_risk.index and SANDBOX_DEMO_ACCOUNT in self._history_index:
            cases["caseSandbox"] = SANDBOX_DEMO_ACCOUNT
            if self._sweep_reaches_high:
                cases["caseHighSandbox"] = {
                    "accountId": SANDBOX_DEMO_ACCOUNT, "transactions": sweep_and_pairs(SANDBOX_DEMO_CLOSING_BALANCE),
                }
        cases["caseSummaries"] = {key: self._case_summary(cases[key]) for key in ("caseA", "caseB")}
        cases["sandboxTargets"] = self._sandbox_targets
        return cases

    def contributions(self, account_id: str) -> pd.Series:
        """Read all original signed SHAP values for a visible account."""
        if account_id not in self._queue.index:
            raise KeyError(account_id)
        return self._shap.loc[account_id].copy()

    def _case_summary(self, account_id: str) -> dict:
        """Build headline measures from the same offline row and attribution as the detail view."""
        row = self.accounts.loc[account_id]
        tags = headline_tags(self.contributions(account_id))
        return {"accountId": account_id, "riskScore": float(row.risk_score), "riskLevel": risk_level(row.risk_score),
                "trueLabel": int(row.black_flag), "txCount": int(row.tx_count), "activeDays": int(row.active_days),
                "equalPairCount": int(row.equal_in_out_10m_cnt), "balMedian": float(row.bal_median),
                "nightTxRatio": float(row.night_tx_ratio), "outgoingAmount": float(row.outgoing_abs_sum), "headlineTags": tags}

    @cached_property
    def _sandbox_targets(self) -> list[dict]:
        """Measure up to four eligible examples once, spanning the candidate baseline distribution."""
        val = self._validation
        eligible = val.loc[val.black_flag.eq(0) & val.risk_score.lt(MEDIUM_THRESHOLD)
                           & val.index.isin(self._history_index)].sort_values("risk_score", kind="stable")
        if eligible.empty:
            return []
        ids = [SANDBOX_DEMO_ACCOUNT] if SANDBOX_DEMO_ACCOUNT in eligible.index else []
        ids.extend(eligible.index[np.linspace(0, len(eligible)-1, min(4, len(eligible)), dtype=int)])
        targets = []
        for key in list(dict.fromkeys(ids))[:4]:
            available = presets(self, key)
            script = next((p for p in available["presets"] if p["id"] == "sweep_and_mule"), available["presets"][0])
            result = simulate(self, key, script["transactions"])
            targets.append({"accountId": key, "baselineScore": result["oldScore"], "txCount": len(self._history_index[key]),
                            "closingBalance": available["closingBalance"], "projectedScore": result["newScore"], "presetId": script["id"]})
        return targets

    def history(self, account_id: str) -> pd.DataFrame:
        """Return an independent chronological ledger for a visible account, including idle accounts."""
        if account_id not in self._queue.index:
            raise KeyError(account_id)
        positions = self._history_index.get(account_id, [])
        return self._ledger.iloc[positions].copy()

    def detail(self, account_id: str) -> dict[str, Any]:
        """Combine precomputed contributions with the source rows and current analyst decision."""
        ledger = self.history(account_id)
        with self._lock:
            status = self._actions.get(account_id, "PENDING")
        return make_detail(account_id, self.accounts.loc[account_id], self._shap.loc[account_id], ledger, status)

    @cached_property
    def showcase_network(self) -> dict[str, Any]:
        """Select a real multi-account subgraph mixing high, medium and low risk accounts without buckets."""
        queue = self.accounts.loc[self._queue.index]
        visible_ids = set(queue.index)
        risk_map = {str(aid): risk_level(score) for aid, score in queue["risk_score"].items()}
        sub_tx = self._ledger.loc[self._ledger["zhdh"].isin(visible_ids) & self._ledger["zhdh"].ne(self._ledger["dfzh"])]

        cp_groups = sub_tx.groupby("dfzh")["zhdh"].unique()
        mids: dict[str, set[str]] = {
            str(cp): {str(a) for a in accts}
            for cp, accts in cp_groups.items()
            if 4 <= len(accts) <= 16
        }

        # Pick the strongest interlocked pair of shared counterparties with high real transfer volume & mixed risk.
        cp_vol = sub_tx.assign(abs_amt=sub_tx["jyje"].abs()).groupby("dfzh")["abs_amt"].sum().to_dict()
        candidates = sorted(
            [cp for cp, s in mids.items() if sum(risk_map[a] == "HIGH" for a in s) >= 3],
            key=lambda cp: (-sum(risk_map[a] == "HIGH" for a in mids[cp]), -cp_vol.get(cp, 0.0), cp),
        )[:80]

        best_pair: tuple[str, str] | None = None
        best_rank: tuple[int, int, float, int] = (-1, -1, -1.0, -1)
        for i, c1 in enumerate(candidates):
            for c2 in candidates[i + 1 :]:
                overlap = len(mids[c1] & mids[c2])
                if overlap < 2:
                    continue
                union = mids[c1] | mids[c2]
                high_n = sum(risk_map[a] == "HIGH" for a in union)
                med_n = sum(risk_map[a] == "MEDIUM" for a in union)
                low_n = sum(risk_map[a] == "LOW" for a in union)
                if high_n >= 4 and low_n >= 4:
                    vol = float(cp_vol.get(c1, 0.0) + cp_vol.get(c2, 0.0))
                    rank = (1 if overlap >= 4 else 0, overlap, vol, med_n)
                    if rank > best_rank:
                        best_rank = rank
                        best_pair = (c1, c2)

        if best_pair is not None:
            bridges = [best_pair[0], best_pair[1]]
            union_accts = set(mids[bridges[0]] | mids[bridges[1]])
            # Pull up to 10 additional overlapping counterparties to form a lush ~80-node real community.
            for _ in range(10):
                extras = [
                    (len(s & union_accts), float(cp_vol.get(cp, 0.0)), cp)
                    for cp, s in mids.items()
                    if cp not in bridges and len(s & union_accts) >= 2
                ]
                if not extras:
                    break
                extras.sort(key=lambda item: (-item[0], -item[1], item[2]))
                next_cp = extras[0][2]
                bridges.append(next_cp)
                union_accts |= mids[next_cp]
        else:
            # Graceful fallback for tiny synthetic test fixtures
            ranked_cps = sorted(mids.items(), key=lambda item: (-len(item[1]), item[0]))[:2]
            bridges = [cp for cp, _ in ranked_cps]
            union_accts = set().union(*(s for _, s in ranked_cps)) if ranked_cps else set(list(visible_ids)[:8])

        # Keep a lush, well-balanced batch (up to 26 HIGH, 12 MEDIUM, 30 LOW) — zero aggregated bucket nodes.
        edge_df = sub_tx.loc[sub_tx["zhdh"].isin(union_accts) & sub_tx["dfzh"].isin(bridges)].copy()
        edge_df["abs_amt"] = edge_df["jyje"].abs()
        acct_edge_amt = edge_df.groupby("zhdh")["abs_amt"].sum().to_dict()
        acct_edge_deg = edge_df.groupby("zhdh")["dfzh"].nunique().to_dict()

        def pick_tier(level: str, limit: int) -> list[str]:
            items = [a for a in union_accts if risk_map.get(a) == level]
            items.sort(
                key=lambda a: (
                    -acct_edge_deg.get(a, 0),
                    -acct_edge_amt.get(a, 0.0),
                    -float(queue.at[a, "outgoing_abs_sum"]),
                    a,
                )
            )
            return items[:limit]

        selected_accts = pick_tier("HIGH", 24) + pick_tier("MEDIUM", 10) + pick_tier("LOW", 26)
        selected_set = set(selected_accts)

        # Pull each heavy-volume key account's own real top counterparties (excluding mega clearing hubs > 300 accounts)
        # so large-volume circles never show only a tiny ¥11 coincidence bridge.
        cp_deg_all = sub_tx.groupby("dfzh")["zhdh"].nunique().to_dict()
        selected_tx = sub_tx.loc[sub_tx["zhdh"].isin(selected_set)].copy()
        selected_tx["abs_amt"] = selected_tx["jyje"].abs()

        extra_cps: set[str] = set()
        key_accounts = (
            sorted([a for a in selected_accts if risk_map[a] == "HIGH"], key=lambda a: -float(queue.at[a, "outgoing_abs_sum"]))[:8]
            + sorted([a for a in selected_accts if risk_map[a] == "MEDIUM"], key=lambda a: -float(queue.at[a, "outgoing_abs_sum"]))[:3]
            + sorted([a for a in selected_accts if risk_map[a] == "LOW"], key=lambda a: -float(queue.at[a, "outgoing_abs_sum"]))[:4]
        )
        for aid in key_accounts:
            cur_shown = float(edge_df.loc[edge_df["zhdh"] == aid, "abs_amt"].sum())
            total_out = float(queue.at[aid, "outgoing_abs_sum"])
            if total_out <= 0 or cur_shown >= total_out * 0.35:
                continue
            a_tx = selected_tx.loc[selected_tx["zhdh"] == aid]
            cp_rank = a_tx.groupby("dfzh")["abs_amt"].sum().sort_values(ascending=False)
            added = 0
            for cp_raw, amt in cp_rank.items():
                cp = str(cp_raw)
                if cp in bridges or cp in extra_cps:
                    continue
                if cp_deg_all.get(cp_raw, 0) > 300:
                    continue
                if float(amt) < 2000:
                    break
                extra_cps.add(cp)
                added += 1
                if added >= 2:
                    break

        all_bridges = list(dict.fromkeys([*bridges, *sorted(extra_cps)]))
        edge_df = selected_tx.loc[selected_tx["dfzh"].isin(all_bridges)].copy()

        # Prune tiny noise edges (< ¥500) for accounts that already have major edges (>= ¥5,000)
        # so a ¥270万 fraudster showcases its real major money arteries instead of an ¥11 coincidence link.
        pair_agg = (
            edge_df.groupby(["zhdh", "dfzh"])
            .agg(
                tot=("abs_amt", "sum"),
                in_amt=("jyje", lambda s: float(s.loc[s > 0].sum())),
                out_amt=("jyje", lambda s: float((-s.loc[s < 0]).sum())),
                cnt=("jyje", "count"),
            )
            .reset_index()
        )
        max_per_acct = pair_agg.groupby("zhdh")["tot"].transform("max")
        pair_agg = pair_agg.loc[(pair_agg["tot"] >= 500) | (max_per_acct < 5000)].copy()

        active_bridges = [b for b in all_bridges if (pair_agg["dfzh"] == b).any()]
        acct_edge_deg = pair_agg.groupby("zhdh")["dfzh"].nunique().to_dict()

        edges: list[dict[str, Any]] = []
        bridge_stats: dict[str, dict[str, Any]] = {
            b: {"vol": 0.0, "tx": 0, "high": 0, "total": 0} for b in active_bridges
        }
        for row in pair_agg.itertuples(index=False):
            aid_s, bid_s = str(row.zhdh), str(row.dfzh)
            in_amt = float(row.in_amt)
            out_amt = float(row.out_amt)
            tot_amt = float(row.tot)
            cnt = int(row.cnt)
            direction = "BOTH" if in_amt > 0 and out_amt > 0 else ("IN" if in_amt > 0 else "OUT")
            rl = risk_map[aid_s]
            edges.append({
                "id": f"{aid_s}__{bid_s}",
                "source": aid_s,
                "target": bid_s,
                "totalAmount": round(tot_amt, 2),
                "txCount": cnt,
                "inAmount": round(in_amt, 2),
                "outAmount": round(out_amt, 2),
                "direction": direction,
                "riskLevel": rl,
            })
            st = bridge_stats[bid_s]
            st["vol"] += tot_amt
            st["tx"] += cnt
            st["total"] += 1
            if rl == "HIGH":
                st["high"] += 1

        nodes: list[dict[str, Any]] = []
        for aid in selected_accts:
            row = queue.loc[aid]
            rl = risk_map[aid]
            nodes.append({
                "id": aid,
                "shortLabel": "…" + aid[-6:],
                "kind": "ACCOUNT",
                "riskLevel": rl,
                "riskScore": float(row.risk_score),
                "totalVolume": round(float(row.outgoing_abs_sum), 2),
                "txCount": int(row.tx_count),
                "equalPairCount": int(row.equal_in_out_10m_cnt),
                "nightTxRatio": round(float(row.night_tx_ratio), 4),
                "balMedian": round(float(row.bal_median), 2),
                "headlineTags": headline_tags(self.contributions(aid)),
                "connectedHighCount": 0,
                "connectedTotalCount": int(acct_edge_deg.get(aid, 0)),
            })

        for bid in active_bridges:
            st = bridge_stats[bid]
            nodes.append({
                "id": bid,
                "shortLabel": "…" + bid[-6:],
                "kind": "BRIDGE",
                "riskLevel": "BRIDGE",
                "riskScore": None,
                "totalVolume": round(float(st["vol"]), 2),
                "txCount": int(st["tx"]),
                "equalPairCount": 0,
                "nightTxRatio": 0.0,
                "balMedian": None,
                "headlineTags": [f"连接 {st['high']} 户高危" if st["high"] else "共享交易对手"],
                "connectedHighCount": int(st["high"]),
                "connectedTotalCount": int(st["total"]),
            })

        default_focus = selected_accts[0] if selected_accts else str(self.cases["caseA"])
        return {
            "defaultFocusId": default_focus,
            "highCount": sum(risk_map[a] == "HIGH" for a in selected_accts),
            "mediumCount": sum(risk_map[a] == "MEDIUM" for a in selected_accts),
            "lowCount": sum(risk_map[a] == "LOW" for a in selected_accts),
            "bridgeCount": len(active_bridges),
            "nodes": nodes,
            "edges": edges,
        }

    def action(self, account_id: str, status: str) -> dict[str, str]:
        """Commit a disposition through atomic replacement before exposing the new in-memory state."""
        if account_id not in self._queue.index:
            raise KeyError(account_id)
        status = _choice("status", status, STATUSES)
        with self._lock:
            changes = self._actions.copy()
            if status == "PENDING":
                changes.pop(account_id, None)
            else:
                changes[account_id] = status
            if changes != self._actions:
                self._save_actions(changes)
        return {"accountId": account_id, "actionStatus": status}

    def reset_actions(self) -> dict[str, int]:
        """Atomically clear saved dispositions and report how many were changed."""
        with self._lock:
            count = len(self._actions)
            if count:
                self._save_actions({})
            return {"resetCount": count}

    def _save_actions(self, changes: dict[str, str]) -> None:
        """Publish disk state before memory while the caller holds the action lock."""
        folder = self._state_file.parent
        folder.mkdir(parents=True, exist_ok=True)
        with TemporaryDirectory(dir=folder, prefix=".action-") as temporary:
            candidate = Path(temporary) / "actions.json"
            with candidate.open("w", encoding="utf-8") as handle:
                json.dump(changes, handle, ensure_ascii=False)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(candidate, self._state_file)
        self._actions = changes
