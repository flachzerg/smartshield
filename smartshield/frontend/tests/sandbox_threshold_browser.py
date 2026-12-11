"""Verify the classroom sandbox's medium and high scenarios through the production UI."""

import argparse
import json
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright


def verify(page: Page, base: str, folder: Path) -> None:
    """Compare both submitted payloads, visible alerts and the immutable account baseline."""
    api = base + "/api/v1"
    cases = page.request.get(api + "/cases").json()
    account = cases["caseSandbox"]
    detail_url = api + "/accounts/" + account
    baseline = page.request.get(detail_url).json()
    assert len(baseline["transactions"]) == 50 and baseline["riskLevel"] == "LOW"
    page.goto(base + "/#sandbox", wait_until="networkidle")
    expect(page.get_by_role("heading", name=account)).to_be_visible()
    endpoint = api + "/sandbox/simulate"
    requests = []
    page.on("request", lambda req: requests.append(req.post_data_json) if req.url == endpoint else None)
    scenarios = []
    for index, (button, level) in enumerate([("填充凌晨等额模板", "MEDIUM"), ("填充期末余额转出场景", "HIGH")]):
        page.get_by_role("button", name=button).click()
        expect(page.locator(".sb-row")).to_have_count(4 + index)
        assert len(requests) == index
        with page.expect_response(endpoint) as event:
            page.get_by_role("button", name="实时重算").click()
        assert event.value.ok, event.value.status
        result = event.value.json()
        detail = result["detail"]
        assert requests[-1]["zhdh"] == account and len(requests) == index + 1
        assert baseline["riskScore"] == result["oldScore"]
        assert detail["riskScore"] == result["newScore"] and detail["riskLevel"] == level
        assert len(detail["transactions"]) == 54 + index
        expect(page.locator(".sb-result")).to_contain_text(f'{result["newScore"] * 100:.1f}%')
        alert = page.locator(".sb-alert")
        scenarios.append({"riskLevel": level, "score": result["newScore"], "rows": len(detail["transactions"])})
        if level == "MEDIUM":
            assert 0.35 <= result["newScore"] < 0.65
            expect(alert).to_have_count(0)
        else:
            assert result["newScore"] >= 0.65
            expect(alert).to_contain_text("模拟后达到高风险")
            color = alert.evaluate("el => getComputedStyle(el).color")
            red, green, blue = map(int, color.removeprefix("rgb(").removesuffix(")").split(","))
            assert red > green and red > blue, color
            scenarios[-1]["alertColor"] = color
            page.screenshot(path=folder / "high-alert.png", animations="disabled")
            page.get_by_role("button", name="关闭高风险提醒").click()
            expect(alert).to_have_count(0)
        assert page.request.get(detail_url).json() == baseline
    assert requests[1]["transactions"] == cases["caseHighSandbox"]["transactions"]
    assert requests[0]["transactions"] == requests[1]["transactions"][1:]
    proof = {"account": account, "baseScore": baseline["riskScore"], "baseRows": 50,
             "scenarios": scenarios, "submitted": requests, "baselineVerifiedAfterEach": True}
    (folder / "results.json").write_text(json.dumps(proof, indent=2), encoding="utf-8")
    print(account, baseline["riskScore"], scenarios)


def main() -> None:
    """Run the browser comparison and persist its result and alert screenshot locally."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8017")
    parser.add_argument("--browser")
    parser.add_argument("--output", type=Path, default=Path("tmp/classroom-acceptance/f5-browser"))
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=args.browser)
        try:
            page = browser.new_page(viewport={"width": 1440, "height": 960}, reduced_motion="reduce")
            verify(page, args.base_url.rstrip("/"), args.output)
        finally:
            browser.close()


if __name__ == "__main__":
    main()
