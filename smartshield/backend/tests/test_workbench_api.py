"""Exercise the public HTTP contract against the real, precomputed DCIC release."""

from smartshield.backend.app.services.copilot import _local_report, _report_context

import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from fastapi.testclient import TestClient

from smartshield.backend.app.config import Settings
from smartshield.backend.app.main import create_app


RELEASE = Path(__file__).resolve().parents[1] / "data" / "model-v1"


@unittest.skipUnless((RELEASE / "lgb_model.txt").is_file(), "build the DCIC release for HTTP integration")
class WorkbenchApiTests(unittest.TestCase):
    """Check holdout scope, request validation, temporary scenarios and streamed citations via HTTP."""

    @classmethod
    def setUpClass(cls) -> None:
        """Load a single production dataset with an isolated, writable disposition store."""
        cls.temp = TemporaryDirectory()
        cls.client = TestClient(create_app(Settings(model_dir=RELEASE, state_file=Path(cls.temp.name) / "actions.json")))
        cls.client.__enter__()

    @classmethod
    def tearDownClass(cls) -> None:
        """Release the ASGI lifespan and its test-only state directory."""
        cls.client.__exit__(None, None, None)
        cls.temp.cleanup()

    def test_roi_curve_and_filtered_facets(self) -> None:
        """Check all cost-dependent curve nodes, robust amounts and counts before pagination."""
        roi = self.client.get("/api/v1/dashboard/roi", params={"unit_cost": 25}).json()
        self.assertEqual([p["threshold"] for p in roi["curve"]], [k / 100 for k in range(10, 91, 5)])
        point = next(p for p in roi["curve"] if p["threshold"] == roi["threshold"])
        self.assertEqual(point, {key: roi[key] for key in point})
        store = self.client.app.state.workbench
        val = store.accounts.query("split == 'VAL'")
        amounts = val.loc[val.black_flag.eq(1) & val.risk_score.ge(.65), "outgoing_abs_sum"]
        self.assertAlmostEqual(roi["trimmedInterceptedAmount"], round(amounts.clip(upper=val.outgoing_abs_sum.quantile(.95)).sum(), 2))
        self.assertAlmostEqual(roi["top1InterceptedShare"], amounts.max()/amounts.sum())
        self.assertEqual(roi["netBenefit"], roi["interceptedAmount"] - roi["reviewCost"])
        self.assertEqual(roi["roiRatio"], roi["interceptedAmount"] / roi["reviewCost"])
        self.assertIsNone(self.client.get("/api/v1/dashboard/roi?unit_cost=0").json()["roiRatio"])
        result = self.client.get("/api/v1/accounts?split=val&page_size=1").json()
        for counts in result["facets"].values():
            self.assertEqual(sum(counts.values()), 360)

    def test_reset_actions_is_persistent_and_idempotent(self) -> None:
        """Exercise reset only on a disposable action store and verify its on-disk contents."""
        self.client.post("/api/v1/demo/reset-actions")
        key = self.client.get("/api/v1/cases").json()["caseB"]
        self.client.patch(f"/api/v1/accounts/{key}/action", json={"status": "GRAYLIST"}).raise_for_status()
        self.assertEqual(self.client.get("/api/v1/accounts").json()["facets"]["byActionStatus"]["GRAYLIST"], 1)
        self.assertEqual(self.client.post("/api/v1/demo/reset-actions").json(), {"resetCount": 1})
        self.assertEqual(self.client.post("/api/v1/demo/reset-actions").json(), {"resetCount": 0})
        self.assertEqual(json.loads((Path(self.temp.name)/"actions.json").read_text()), {})
        self.assertEqual(self.client.get(f"/api/v1/accounts/{key}").json()["actionStatus"], "PENDING")

    def test_dynamic_scenarios_deltas_and_target_scores(self) -> None:
        """Re-submit every published target and check its projected score and six actual differences."""
        cases = self.client.get("/api/v1/cases").json()
        self.assertTrue(3 <= len(cases["sandboxTargets"]) <= 5)
        self.assertEqual(self.client.get("/api/v1/sandbox/presets", params={"account_id": cases["caseA"]}).status_code, 422)
        self.assertEqual(self.client.get("/api/v1/sandbox/presets?account_id=unknown").status_code, 404)
        for target in cases["sandboxTargets"]:
            key = target["accountId"]
            path = f"/api/v1/accounts/{key}"
            before = self.client.get(path).json()
            opts = self.client.get("/api/v1/sandbox/presets", params={"account_id": key}).json()
            self.assertEqual(opts["closingBalance"], before["transactions"][-1]["balanceAfter"])
            scripts = {s["id"]: s["transactions"] for s in opts["presets"]}
            self.assertEqual("sweep_and_mule" in scripts, opts["closingBalance"] > 0)
            if opts["closingBalance"] > 0:
                self.assertEqual(scripts["sweep_and_mule"][0]["amount"], opts["closingBalance"])
                self.assertEqual(scripts["sweep_and_mule"][1:], scripts["night_equal_pairs"])
            payload = {"zhdh": key, "transactions": scripts[target["presetId"]]}
            result = self.client.post("/api/v1/sandbox/simulate", json=payload).json()
            self.assertEqual((result["oldScore"], result["newScore"]), (target["baselineScore"], target["projectedScore"]))
            deltas = result["shapDeltas"]
            self.assertEqual(len(deltas), 6)
            self.assertEqual(deltas, sorted(deltas, key=lambda d: -abs(d["deltaShap"])))
            for d in deltas:
                self.assertEqual(d["deltaShap"], d["newShap"] - d["oldShap"])
                self.assertEqual(d["isShortWindow"], d["featureKey"].startswith(("last_10_", "last_24h_")))
            self.assertEqual(self.client.get(path).json(), before)

    def test_case_evidence_and_verified_report_context(self) -> None:
        """Reconcile the two summaries, folded graph counts and every report citation with its ledger."""
        cases = self.client.get("/api/v1/cases").json()
        for case in ["caseA", "caseB"]:
            detail = self.client.get("/api/v1/accounts/" + cases[case]).json()
            summary = cases["caseSummaries"][case]
            self.assertEqual(summary["headlineTags"], detail["headlineTags"])
            self.assertEqual(summary["equalPairCount"], detail["equalPairEvidence"]["count"])
            self.assertEqual(summary["txCount"], len(detail["transactions"]))
            for f in detail["shapFeatures"]:
                self.assertTrue(f["formattedValue"])
                self.assertEqual("shortTag" in f, f["shapValue"] > 0)
            graph = detail["fundGraph"]
            center = next(n for n in graph["nodes"] if n["role"] == "CENTER")
            self.assertEqual(center["closingBalance"], detail["transactions"][-1]["balanceAfter"])
            for name in ["txCount", "nightTxCount", "equalPairCount", "anomalyTxCount"]:
                self.assertEqual(center[name], sum(edge[name] for edge in graph["edges"]))
            self.assertEqual(center["equalPairCount"], 2*summary["equalPairCount"])
            context = _report_context(detail)
            self.assertEqual(len(context["verifiedEqualPairs"]), 3 if case == "caseA" else 0)
            report = _local_report(context)
            self.assertNotRegex(report, r"\d+\.\d{5,}")
            self.assertIn(f"{summary['equalPairCount']} 组", report)
            if case == "caseA":
                self.assertTrue(all("[[TX_" in q for q in report.split("### 【客服外呼核实话术】")[1].strip().splitlines()))
                pair = context["verifiedEqualPairs"][0]
                self.assertIn(pair["incomingCitation"], report)
                self.assertIn(pair["outgoingCitation"], report)

    def test_chat_followup_report_tool_and_account_scope(self) -> None:
        """Keep ordinary questions conversational and dispatch reports as an explicit SSE tool event."""
        key = self.client.get("/api/v1/cases").json()["caseA"]
        route = "/api/v1/investigation/chat"

        def events(question: str, history: list[dict] | None = None) -> list[dict]:
            """Read typed frames from one offline analyst turn."""
            response = self.client.post(route, json={"zhdh": key, "question": question, "history": history or []})
            response.raise_for_status()
            return [json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")]

        first = events("解释风险评分")
        self.assertEqual(first[-1], {"done": True})
        self.assertFalse(any("tool" in event for event in first))
        answer = "".join(event.get("delta", "") for event in first)
        follow = events("具体的流水依据呢？", [{"question": "解释风险评分", "answer": answer}])
        self.assertIn("[[TX_", "".join(e.get("delta", "") for e in follow))
        report = events("整理成一份研判报告")
        self.assertEqual(report[0], {"tool": "generate_investigation_report"})
        self.assertEqual(report[-1], {"done": True})
        self.assertEqual("".join(e.get("delta", "") for e in report).count("### 【"), 4)
        self.assertEqual(self.client.post(route, json={"zhdh": key, "question": " "}).status_code, 422)
        self.assertEqual(self.client.post(route, json={"zhdh": "absent", "question": "解释风险"}).status_code, 404)

    def test_validation_and_empty_search(self) -> None:
        """Reject invalid dashboard inputs and expose only reviewable accounts."""
        roi = self.client.get("/api/v1/dashboard/roi").json()
        self.assertEqual((roi["sampleSize"], roi["positives"]), (360, 90))
        self.assertEqual(roi["reviewCost"], roi["fp"] * 200)
        self.assertEqual(sum(b["positive"] + b["negative"] for b in roi["bins"]), 360)
        self.assertEqual(self.client.get("/api/v1/accounts").json()["total"], 5160)
        self.assertEqual(self.client.get("/api/v1/accounts", params={"split": "val"}).json()["total"], 360)
        self.assertEqual(self.client.get("/api/v1/accounts?q=NO-SUCH-ID").json()["items"], [])
        for route in ["/dashboard/roi?threshold=0.95", "/dashboard/roi?unit_cost=-1", "/accounts?split=TRAIN"]:
            self.assertEqual(self.client.get("/api/v1" + route).status_code, 422, route)
        self.assertEqual(self.client.get("/api/v1/accounts/missing").status_code, 404)

    def test_high_preset_can_be_submitted_unchanged(self) -> None:
        """Expose the verified example with JSON numbers and reproduce its level on the public endpoint."""
        cases = self.client.get("/api/v1/cases").json()
        self.assertIn("caseHighSandbox", cases)
        preset = cases["caseHighSandbox"]
        self.assertEqual(preset["accountId"], cases["caseSandbox"])
        self.assertEqual(preset["transactions"][0]["amount"], 501.85)
        response = self.client.post("/api/v1/sandbox/simulate",
                                    json={"zhdh": preset["accountId"], "transactions": preset["transactions"]})
        self.assertEqual(response.status_code, 200, response.text[:350])
        self.assertEqual(response.json()["detail"]["riskLevel"], "HIGH")

    def test_http_amounts_preserve_the_exact_json_number(self) -> None:
        """Reject overflow and amounts that would silently round before scoring or reporting."""
        account = self.client.get("/api/v1/cases").json()["caseSandbox"]
        template = ('{"zhdh":"' + account + '","transactions":[{"direction":"IN","time":"03:10:00",'
                    '"amount":AMOUNT,"counterpartyId":"sample"}]}')
        headers = {"Content-Type": "application/json"}
        for route in ["/api/v1/sandbox/simulate", "/api/v1/copilot/analyze"]:
            for token in ["1e400", "NaN", "Infinity", "9007199254740993", "0.010000000000000000001",
                          "true", '"0.01"']:
                with self.subTest(route=route, token=token):
                    response = self.client.post(route, headers=headers, content=template.replace("AMOUNT", token))
                    self.assertEqual(response.status_code, 422)
                    self.assertTrue(response.json()["detail"])
        for token in ["0.01", "1e-2", "1"]:
            with self.subTest(valid=token):
                response = self.client.post("/api/v1/sandbox/simulate", headers=headers,
                                            content=template.replace("AMOUNT", token))
                self.assertEqual(response.status_code, 200, response.text[:400])
                row, = (tx for tx in response.json()["detail"]["transactions"] if tx["isSimulated"])
                self.assertEqual(row["rawAmount"], float(token))

    def test_actions_stream_and_sandbox_through_api(self) -> None:
        """Exercise real case discovery, confirmed state mutation, SSE and isolated re-scoring."""
        cases = self.client.get("/api/v1/cases").json()
        case_a, case_b = cases["caseA"], cases["caseB"]
        route = "/api/v1/accounts/" + case_a
        self.assertEqual(self.client.get(route).json()["trueLabel"], 1)
        self.assertEqual(self.client.patch(route + "/action", json={"status": "GRAYLIST"}).json()["actionStatus"], "GRAYLIST")
        self.assertEqual(self.client.get(route).json()["actionStatus"], "GRAYLIST")
        response = self.client.post("/api/v1/copilot/analyze", json={"zhdh": case_a})
        self.assertEqual(response.status_code, 200)
        self.assertIn("text/event-stream", response.headers["content-type"])
        events = [json.loads(line[5:]) for line in response.text.splitlines() if line.startswith("data:")]
        self.assertTrue(events[-1]["done"])
        report = "".join(item.get("delta", "") for item in events)
        self.assertIn("账户定性", report)
        self.assertIn("[[TX_", report)
        before = self.client.get("/api/v1/accounts/" + case_b).json()
        rows = [{"direction": "IN", "time": "03:10:00", "amount": 5000, "counterpartyId": "SIM-A"},
                {"direction": "OUT", "time": "03:11:00", "amount": 5000, "counterpartyId": "SIM-B"}]
        sim = self.client.post("/api/v1/sandbox/simulate", json={"zhdh": case_b, "transactions": rows})
        self.assertEqual(sim.status_code, 200, sim.text[:400])
        self.assertEqual(len(sim.json()["detail"]["transactions"]), len(before["transactions"]) + 2)
        self.assertAlmostEqual(before["riskScore"], sim.json()["oldScore"])
        self.assertEqual(self.client.get("/api/v1/accounts/" + case_b).json(), before)
        for invalid in [[], rows * 3, [dict(rows[0], time="28:02:00")], [dict(rows[0], amount=-1)],
                        [dict(rows[0], amount=True)]]:
            self.assertEqual(self.client.post("/api/v1/sandbox/simulate", json={"zhdh": case_b, "transactions": invalid}).status_code, 422)
