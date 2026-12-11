"""Verify the classroom accounts' real SHAP chart and every equal-payment link in a local browser."""

import argparse
from datetime import datetime
import json
from pathlib import Path
import re
from typing import Any
from urllib.parse import urlsplit

from playwright.sync_api import Page, expect, sync_playwright


def verify_case(page: Page, letter: str, detail: dict[str, Any], folder: Path | None) -> dict[str, Any]:
    """Compare the rendered count, rank, positive tags and eight signed bars with the account response."""
    page.get_by_role("button", name=re.compile(f"案例 {letter}")).click()
    panel = page.get_by_role("region", name="10 分钟等额收付证据")
    expect(page.locator(".ac-id")).to_have_text(detail["accountId"])
    signal = detail["equalPairEvidence"]
    count = 19 if letter == "A" else 0
    assert signal["count"] == len(signal["pairs"]) == count, signal
    expect(panel.locator(".ac-pair-count")).to_have_text(f"{count} 组")
    shap = signal["shapValue"]
    signed = f"{shap:+.4f}" if shap > 0 else f"{shap:.4f}"
    expect(panel).to_contain_text(f"SHAP 贡献 {signed}")
    assert float(panel.locator(".ac-pair-attribution strong").get_attribute("title")) == shap
    expect(panel).to_contain_text(f"第 {signal['absoluteRank']} / 27 名")
    features = detail["shapFeatures"]
    assert len(features) == 8 and signal["absoluteRank"] > 8, (features, signal)
    bars = page.locator(".recharts-bar-rectangle path")
    expect(bars).to_have_count(8)
    for i, feature in enumerate(features):
        bars.nth(i).hover()
        tooltip = page.locator(".ac-tooltip")
        expect(tooltip).to_contain_text(feature["displayName"])
        value = feature["shapValue"]
        expect(tooltip).to_contain_text(f"{value:+.4f}" if value > 0 else f"{value:.4f}")
    expect(page.locator(".ac-risk-tags span")).to_have_text(detail["riskTags"])
    result = {"case": letter, "accountId": detail["accountId"], "count": count, "absoluteRank": signal["absoluteRank"],
              "shapValue": shap, "top8": features, "positiveTags": detail["riskTags"], "checkedLegs": []}
    if count:
        panel.get_by_text(f"查看 {count} 组配对流水").click()
        expect(panel.get_by_role("table").locator("tbody tr")).to_have_count(count)
    else:
        expect(panel).to_contain_text("未发现")
        expect(panel.get_by_role("table")).to_have_count(0)
        expect(panel.locator("summary")).to_have_count(0)
    if folder:
        panel.screenshot(path=folder / f"case-{letter}-pair-evidence.png", animations="disabled")
    return result


def verify_legs(page: Page, detail: dict[str, Any], folder: Path | None) -> list[dict[str, Any]]:
    """Locate all 38 original records from filtered or paged views and cross-check the two actual transactions."""
    panel = page.get_by_role("region", name="10 分钟等额收付证据")
    ledger = page.get_by_role("region", name="交易流水明细")
    by_source = {row["sourceRow"]: row for row in detail["transactions"]}
    seen: set[int] = set()
    checks = []
    for index, pair in enumerate(detail["equalPairEvidence"]["pairs"], 1):
        group = panel.get_by_role("table").locator("tbody tr").nth(index - 1)
        expect(group).to_contain_text(f"{pair['elapsedSeconds']} 秒")
        expect(group.get_by_role("cell").first).to_contain_text(f"{pair['amount']:,.2f}")
        times: list[datetime] = []
        peers: list[str] = []
        for side, label, direction, filter_name in [("incoming", "收款", "IN", "转出"), ("outgoing", "付款", "OUT", "异常流水")]:
            leg = pair[side]
            source = leg["sourceRow"]
            row = by_source[source]
            assert source not in seen and row["txId"] == leg["txId"] and row["direction"] == direction, (index, leg, row)
            assert row["rawAmount"] == pair["amount"] > 0 and "10分钟等额收付" in row["anomalyTags"], row
            times.append(datetime.fromisoformat(row["date"] + "T" + row["time"]))
            peers.append(row["counterpartyId"])
            seen.add(source)
            ledger.get_by_role("button", name=filter_name, exact=True).click()
            group.get_by_role("button", name=f"定位第 {index} 组{label}流水 {row['txId']}", exact=True).click()
            highlighted = ledger.locator("tr[data-highlighted]")
            expect(highlighted).to_have_count(1)
            expect(highlighted).to_be_focused()
            expect(highlighted).to_have_attribute("data-source-row", str(source))
            expect(highlighted).to_have_attribute("data-tx-id", row["txId"])
            for value in [row["date"], row["time"], "转入" if direction == "IN" else "转出",
                          f"{pair['amount']:,.2f}", row["counterpartyId"], f"源行 {source}"]:
                expect(highlighted).to_contain_text(value)
            expected_filter = "全部流水" if direction == "IN" else filter_name
            expect(ledger.get_by_role("button", name=expected_filter, exact=True)).to_have_attribute("aria-pressed", "true")
            pagination = ledger.locator(".ac-pager .mono").inner_text()
            checks.append({"group": index, "side": side, "sourceRow": source, "txId": row["txId"],
                           "filter": expected_filter, "page": pagination})
            if folder and index == 1 and side == "incoming":
                highlighted.screenshot(path=folder / "case-A-highlighted-row.png", animations="disabled")
        assert peers[0] != peers[1] and 0 < pair["elapsedSeconds"] <= 600, pair
        assert (times[1] - times[0]).total_seconds() == pair["elapsedSeconds"], pair
    assert len(seen) == 38 and any(int(c["page"].split("/")[0]) > 1 for c in checks), checks
    return checks


def verify(base_url: str, browser_path: str | None, folder: Path | None) -> None:
    """Inspect both selected accounts in the served production UI and optionally save reproducible evidence."""
    if urlsplit(base_url).hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("Use a local workbench URL")
    if folder:
        folder.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=browser_path)
        page = browser.new_page(viewport={"width": 1440, "height": 960}, reduced_motion="reduce")
        issues: list[str] = []
        page.on("pageerror", lambda error: issues.append(str(error)))
        cases = page.request.get(base_url + "/api/v1/cases").json()
        results = []
        page.goto(base_url + "/#investigation", wait_until="networkidle")
        for letter in ["A", "B"]:
            detail = page.request.get(base_url + "/api/v1/accounts/" + cases["case" + letter]).json()
            result = verify_case(page, letter, detail, folder)
            if letter == "A":
                result["checkedLegs"] = verify_legs(page, detail, folder)
            results.append(result)
            page.get_by_role("button", name="返回排查队列").click()
        assert not issues, issues
        browser.close()
    if folder:
        (folder / "equal-pair-checks.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print("; ".join(f"{r['case']}: {r['count']} pairs, {len(r['checkedLegs'])} exact legs, "
                    f"rank {r['absoluteRank']}/27, SHAP {r['shapValue']:+.10f}" for r in results))


def main() -> None:
    """Select a local production server, Chromium executable and optional evidence directory."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8017")
    parser.add_argument("--browser")
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    verify(args.base_url.rstrip("/"), args.browser, args.output)


if __name__ == "__main__":
    main()
