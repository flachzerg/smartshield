"""Accept one explicitly authorized case A report through the online classroom workbench."""

import argparse
from collections import defaultdict
from datetime import datetime, timezone
import json
from pathlib import Path
import re
from typing import Any
from urllib.parse import quote, urlsplit

from playwright.sync_api import Page, Route, expect, sync_playwright


HEADINGS = ["【账户定性】", "【异常行为特征】", "【处置建议】", "【客服外呼核实话术】"]
CITATION = re.compile(r"\[\[TX_([A-Za-z0-9]{6})\]\]")
SOURCE_FIELDS = ("shortId", "txId", "sourceRow", "date", "time", "direction", "amount",
                 "rawAmount", "anomalyTags")


def inspect_badges(page: Page, detail: dict[str, Any], report: str) -> list[dict[str, Any]]:
    """Click every rendered marker, checking each highlight against its unique original account row."""
    index: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for row in detail["transactions"]:
        index[row["shortId"]].append(row)
    article = page.get_by_role("article", name="可疑交易研判报告")
    badges = article.get_by_role("button", name=re.compile(r"^定位流水 TX_"))
    markers = CITATION.findall(report)
    if not markers:
        raise ValueError("Case A report has no transaction citation")
    expect(badges).to_have_count(len(markers))
    expect(article.locator(".ac-invalid-cite")).to_have_count(0)
    checked = []
    for offset, suffix in enumerate(markers):
        matches = index[suffix]
        if len(matches) != 1:
            raise ValueError(f"Citation TX_{suffix} resolves to {len(matches)} rows on {detail['accountId']}")
        row = matches[0]
        if not row["txId"].endswith(suffix) or row.get("sourceRow") is None or row["isSimulated"]:
            raise ValueError(f"Citation TX_{suffix} does not resolve to an original ledger row")
        badge = badges.nth(offset)
        expect(badge).to_have_accessible_name("定位流水 TX_" + suffix)
        badge.click()
        selected = page.locator('tr[data-highlighted="true"]')
        expect(selected).to_have_count(1)
        expect(selected).to_have_attribute("data-tx-id", row["txId"])
        expect(selected).to_have_attribute("data-short-id", suffix)
        cells = selected.get_by_role("cell")
        expect(cells.nth(0)).to_contain_text(suffix)
        expect(cells.nth(1)).to_contain_text(row["date"])
        expect(cells.nth(1)).to_contain_text(row["time"])
        expect(cells.nth(2)).to_have_text("转入" if row["direction"] == "IN" else "转出")
        expect(cells.nth(3)).to_contain_text(f'{row["amount"]:,.2f}')
        checked.append({key: row[key] for key in SOURCE_FIELDS})
    return checked


def run_acceptance(page: Page, url: str, folder: Path) -> None:
    """Open the official case A shortcut, observe its single POST and save local review evidence."""
    api = url + "/api/v1"
    health = page.request.get(api + "/health").json()
    if health.get("status") != "ok" or health.get("mockLlm") is not False:
        raise ValueError("Case A online acceptance requires a healthy workbench in online mode")
    case_a = page.request.get(api + "/cases").json()["caseA"]
    attempts = 0

    def allow_case_a(route: Route) -> None:
        """Permit one case A generation without simulation, blocking every other report request."""
        nonlocal attempts
        attempts += 1
        if (attempts != 1 or route.request.url != api + "/investigation/chat"
                or route.request.method != "POST" or route.request.post_data_json != {"zhdh": case_a, "question": "生成研判报告", "history": []}):
            route.abort()
            raise ValueError("Unexpected account, simulation, destination or duplicate report request")
        route.continue_()

    page.route("**/api/v1/investigation/chat", allow_case_a)
    page.goto(url + "/#investigation")
    with page.expect_response(lambda r: r.url == api + "/accounts/" + quote(case_a, safe="")) as source:
        page.get_by_role("button", name=re.compile("案例 A")).click()
    detail = source.value.json()
    if detail["accountId"] != case_a:
        raise ValueError("Case A UI detail belongs to a different account")
    expect(page.get_by_role("heading", name="SHAP 特征归因")).to_be_visible()
    # Mirror the response from the UI fetch so reading SSE never makes another provider call.
    page.evaluate("""() => {
        const original = window.fetch;
        window.fetch = async (...args) => {
            const response = await original(...args);
            if (new URL(response.url).pathname === '/api/v1/investigation/chat') {
                response.clone().text().then(
                    raw => { window.reportSSE = {raw}; },
                    failure => { window.reportSSE = {error: String(failure)}; }
                );
            }
            return response;
        };
    }""")
    folder.mkdir(parents=True, exist_ok=False)
    with page.expect_response(lambda r: r.url == api + "/investigation/chat", timeout=120_000) as observed:
        page.get_by_role("button", name="生成研判报告", exact=True).click()
    response = observed.value
    if not response.ok or not response.headers.get("content-type", "").startswith("text/event-stream"):
        raise ValueError(f"Report returned HTTP {response.status} ({response.headers.get('content-type')})")
    page.wait_for_function("() => window.reportSSE !== undefined", timeout=120_000)
    captured = page.evaluate("() => window.reportSSE")
    if "error" in captured:
        raise ValueError(f"Could not observe the report event stream: {captured['error']}")
    raw = captured["raw"]
    events = [json.loads(line.removeprefix("data:").strip()) for line in raw.splitlines() if line.startswith("data:")]
    deltas = [event["delta"] for event in events if "delta" in event]
    tools = [event for event in events if "tool" in event]
    if tools != [{"tool": "generate_investigation_report"}]:
        raise ValueError(f"Expected a single report tool invocation, got {tools}")
    terminal = [event for event in events if "delta" not in event and "tool" not in event]
    report = "".join(deltas)
    (folder / "report.md").write_text(report, encoding="utf-8")
    evidence = {"accountId": case_a, "mockLlm": health["mockLlm"], "httpStatus": response.status,
                "deltaCount": len(deltas), "tools": tools, "terminalEvents": terminal, "reportRequests": attempts,
                "riskScore": detail["riskScore"], "riskLevel": detail["riskLevel"],
                "topShap": sorted(detail["shapFeatures"], key=lambda f: -abs(f["shapValue"]))[:5]}
    evidence_file = folder / "evidence.json"
    evidence_file.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    if len(deltas) < 2 or terminal != [{"done": True}] or events[-1] != terminal[0] or attempts != 1:
        raise ValueError(f"Incomplete online report: {len(deltas)} deltas, terminal {terminal}, requests {attempts}")
    expect(page.get_by_text("报告已生成", exact=True)).to_be_visible()
    article = page.get_by_role("article", name="可疑交易研判报告")
    expect(article.get_by_role("heading")).to_have_text(HEADINGS)
    question_section = report.split("### 【客服外呼核实话术】", 1)[1]
    questions = re.findall(r"^\s*(\d+)[.、)）]\s*(.+)$", question_section, re.MULTILINE)
    if [number for number, _ in questions] != ["1", "2", "3"] or len({text for _, text in questions}) != 3:
        raise ValueError(f"Expected three distinct numbered verification questions, received {questions}")
    rendered_questions = article.get_by_role("heading", name=HEADINGS[-1]).locator("xpath=following-sibling::ol/li")
    expect(rendered_questions).to_have_count(3)
    citations = inspect_badges(page, detail, report)
    evidence.update(headings=HEADINGS, questions=[text for _, text in questions], citations=citations)
    evidence_file.write_text(json.dumps(evidence, ensure_ascii=False, indent=2), encoding="utf-8")
    article.screenshot(path=folder / "report.png", animations="disabled")
    print(f"Case A: {len(deltas)} deltas, 1 done, 4 sections, 3 prompts, "
          f"{len(citations)} clicks on {len({row['txId'] for row in citations})} unique rows. Evidence: {folder}")


def main() -> None:
    """Require opt-in and a local endpoint, then launch Chromium for one case A report."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--live-case-a", action="store_true", required=True,
                        help="Authorize one real provider call with the official case A context")
    parser.add_argument("--base-url", default="http://127.0.0.1:8017")
    parser.add_argument("--browser", help="Path to an installed Chromium executable")
    parser.add_argument("--evidence-dir", type=Path, default=Path("tmp/classroom-acceptance"))
    args = parser.parse_args()
    url = args.base_url.rstrip("/")
    if urlsplit(url).hostname not in {"localhost", "127.0.0.1", "::1"}:
        parser.error("--base-url must refer to the local workbench")
    folder = args.evidence_dir / ("f4-" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%S%fZ"))
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.browser, headless=True)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 960}, reduced_motion="reduce")
            run_acceptance(page, url, folder)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
