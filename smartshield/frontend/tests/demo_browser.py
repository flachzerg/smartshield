"""Verify the complete local analyst demonstration in Chromium using real API responses."""

import argparse
from pathlib import Path
import re
from urllib.parse import urlsplit

from playwright.sync_api import Page, expect, sync_playwright


def snapshot(page: Page, folder: Path | None, name: str) -> None:
    """Save an optional viewport screenshot from the acceptance run."""
    if folder is not None:
        folder.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=folder / (name + ".png"), animations="disabled")


def check_mobile(page: Page, url: str, folder: Path | None) -> None:
    """Open the narrow navigation and detect unexpected document-wide horizontal overflow."""
    page.set_viewport_size({"width": 390, "height": 844})
    for route, title in (("dashboard", "风控概览"), ("investigation", "存量排查队列"), ("sandbox", "黑产攻防沙盒")):
        page.goto(url + "/#" + route)
        expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
        expect(page.get_by_role("button", name="打开导航")).to_be_visible()
        page.get_by_role("button", name="打开导航").click()
        expect(page.locator(".sidebar.is-open")).to_be_visible()
        page.keyboard.press("Escape")
        overflow = page.evaluate("document.documentElement.scrollWidth - window.innerWidth")
        if overflow > 1:
            raise ValueError(f"Mobile horizontal overflow on {route}: {overflow}px")
    snapshot(page, folder, "mobile-sandbox")


def demonstrate(url: str, browser_path: str | None, folder: Path | None) -> None:
    """Exercise threshold, queue, citations, disposition confirmation and real simulated inference."""
    if urlsplit(url).hostname not in {"127.0.0.1", "localhost", "::1"}:
        raise ValueError("Use a local demo URL")
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(executable_path=browser_path, headless=True)
        page = browser.new_page(viewport={"width": 1440, "height": 960}, device_scale_factor=1)
        errors: list[str] = []
        page.on("pageerror", lambda exc: errors.append(str(exc)))
        api = url + "/api/v1"
        cases = page.request.get(api + "/cases").json()
        case_a = cases["caseA"]
        original = page.request.get(api + "/accounts/" + case_a).json()["actionStatus"]
        if not page.request.get(api + "/health").json()["mockLlm"]:
            raise ValueError("Browser acceptance requires local mock mode")
        choice = "加入灰名单" if original == "FROZEN" else "一键止付冻结"
        target = "GRAYLIST" if original == "FROZEN" else "FROZEN"
        try:
            page.goto(url)
            expect(page.locator(".kpi-grid")).to_contain_text("1,000")
            snapshot(page, folder, "dashboard")
            with page.expect_response(lambda resp: "unit_cost=0.5" in resp.url):
                page.get_by_label("单户复核成本").fill("0.50")
            expect(page.locator(".kpi-grid")).to_contain_text("2.50")
            slider = page.get_by_label("风险拦截阈值")
            slider.focus()
            with page.expect_response(lambda resp: "/dashboard/roi?threshold=0.66" in resp.url):
                slider.press("ArrowRight")
            with page.expect_response(lambda resp: "unit_cost=100" in resp.url):
                page.get_by_label("单户复核成本").fill("100")
            page.keyboard.press("Control+k")
            expect(page.get_by_role("dialog", name="快捷指令")).to_be_visible()
            page.get_by_label("搜索账户或案例").fill("案例A")
            page.get_by_role("dialog", name="快捷指令").get_by_role("button", name=re.compile("案例 A")).click()
            expect(page.get_by_role("heading", name="SHAP 特征归因")).to_be_visible()
            page.get_by_role("button", name="生成研判报告").click()
            expect(page.get_by_text("报告已生成", exact=True)).to_be_visible(timeout=20000)
            citation = page.get_by_role("button", name=re.compile("定位流水 TX_")).first
            suffix = citation.inner_text().strip().split("TX_")[-1]
            citation.click()
            expect(page.locator('tr[data-highlighted="true"]')).to_have_attribute("data-short-id", suffix)
            snapshot(page, folder, "investigation")
            page.get_by_role("button", name=choice, exact=True).click()
            page.get_by_role("button", name="取消", exact=True).click()
            assert page.request.get(api + "/accounts/" + case_a).json()["actionStatus"] == original
            page.get_by_role("button", name=choice, exact=True).click()
            with page.expect_response(lambda resp: resp.request.method == "PATCH" and resp.url.endswith("/action")):
                page.get_by_role("button", name="确认处置", exact=True).click()
            page.get_by_role("button", name="返回排查队列").click()
            page.get_by_label("处置状态", exact=True).select_option(target)
            page.get_by_label("搜索账户 ID", exact=True).fill(case_a)
            expect(page.get_by_role("button", name=case_a, exact=True)).to_be_visible()
            page.get_by_role("button", name=re.compile("案例 B")).click()
            expect(page.get_by_text(cases["caseB"], exact=True).first).to_be_visible()
            page.get_by_role("link", name="模拟沙盒").click()
            expect(page.get_by_role("heading", name=cases["caseSandbox"])).to_be_visible()
            page.get_by_role("button", name="填充凌晨等额模板").click()
            expect(page.get_by_label("第 4 笔交易时间")).to_be_visible()
            with page.expect_response(lambda resp: resp.url.endswith("/sandbox/simulate")) as response:
                page.get_by_role("button", name="实时重算").click()
            result = response.value.json()
            expect(page.get_by_role("heading", name="重算后的账户证据")).to_be_visible()
            expect(page.locator(".sb-result")).to_contain_text(f'{result["newScore"]*100:.1f}%')
            assert result["detail"]["riskLevel"] == "MEDIUM"
            assert not page.locator(".sb-alert").count()
            snapshot(page, folder, "sandbox")
            page.get_by_role("button", name="生成研判报告").click()
            expect(page.get_by_text("报告已生成", exact=True)).to_be_visible(timeout=20000)
            check_mobile(page, url, folder)
            if errors:
                raise ValueError(f"Browser runtime errors: {errors}")
            print(f"Passed dashboard, queue, paired cases, citation, disposition, scenario, report and mobile checks; "
                  f"real scenario {result['oldScore']:.6f} -> {result['newScore']:.6f}.")
        finally:
            restored = page.request.patch(api + "/accounts/" + case_a + "/action", data={"status": original})
            if not restored.ok:
                raise RuntimeError(f"Could not restore original demo state: {restored.status}")
            browser.close()


def main() -> None:
    """Parse the local preview URL, Chromium executable and optional screenshot destination."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default="http://127.0.0.1:8017")
    parser.add_argument("--browser", default=None)
    parser.add_argument("--screenshots", type=Path)
    args = parser.parse_args()
    demonstrate(args.base_url.rstrip("/"), args.browser, args.screenshots)


if __name__ == "__main__":
    main()
