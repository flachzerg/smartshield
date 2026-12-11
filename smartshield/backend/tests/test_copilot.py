"""Exercise local report replay and the genuine OpenAI-compatible SDK stream over loopback."""

from collections.abc import Iterator
from contextlib import contextmanager
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
from threading import Thread
import unittest

from smartshield.backend.app.services.copilot import stream_report


HEADINGS = ["账户定性", "异常行为特征", "处置建议", "客服外呼核实话术"]


def report_detail() -> dict:
    """Build one tagged, identifiable transaction, one ambiguous suffix and one quiet row."""
    rows = []
    for tx_id, tags in [("source-a0b1c2", ["10分钟等额收付"]), ("first-999999", ["凌晨大额交易"]),
                        ("other-999999", []), ("plain-123456", [])]:
        rows.append({"txId": tx_id, "shortId": tx_id[-6:], "anomalyTags": tags, "direction": "IN",
                     "date": "2020-04-10", "time": "02:14:00", "amount": 12500.36,
                     "rawAmount": 12500.36, "balanceAfter": 13200, "counterpartyId": "peer",
                     "isSimulated": False})
    return {"accountId": "ACCOUNT", "split": "TEST", "riskScore": .77, "riskLevel": "HIGH",
            "shapFeatures": [{"featureKey": f"feature_{i}", "displayName": f"特征{i}", "rawValue": i,
                              "shapValue": value} for i, value in enumerate([.01, -.7, .5, .4, -.3, .2])],
            "transactions": rows, "privateBlob": "must-not-enter-prompt"}


@contextmanager
def sdk_server(parts: list[str], finish: str | None = "stop") -> Iterator[tuple[str, list[dict]]]:
    """Provide local SDK-compatible frames and capture the request body without contacting a provider."""
    requests: list[dict] = []

    class Handler(BaseHTTPRequestHandler):
        """Serve only the chat completions endpoint used by the client."""

        def do_POST(self) -> None:
            """Write separately flushed SSE frames, optionally omitting the provider's finish frame."""
            if self.path != "/v1/chat/completions":
                self.send_error(404)
                return
            requests.append(json.loads(self.rfile.read(int(self.headers["Content-Length"]))))
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            if finish == "disconnect":
                self.send_header("Content-Length", "50000")
            self.end_headers()
            chunks = [({"content": part}, None) for part in parts]
            if finish and finish != "disconnect":
                chunks.append(({}, finish))
            for delta, reason in chunks:
                chunk = {"id": "local", "object": "chat.completion.chunk", "created": 0, "model": "demo",
                         "choices": [{"index": 0, "delta": delta, "finish_reason": reason}]}
                self.wfile.write(("data: " + json.dumps(chunk) + "\n\n").encode())
                self.wfile.flush()
            if finish and finish != "disconnect":
                self.wfile.write(b"data: [DONE]\n\n")

        def log_message(self, format: str, *args: object) -> None:
            """Keep synthetic local request logs out of the test report."""

    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    thread = Thread(target=server.serve_forever, kwargs={"poll_interval": .01}, daemon=True)
    thread.start()
    try:
        yield f"http://127.0.0.1:{server.server_port}/v1", requests
    finally:
        server.shutdown()
        thread.join()
        server.server_close()


class CopilotTests(unittest.IsolatedAsyncioTestCase):
    """Check actual text chunks, account-specific evidence, section structure and provider failures."""

    async def test_mock_stream_uses_real_features_and_only_resolvable_anomalies(self) -> None:
        """Stream an offline four-section STR with three questions and no duplicate-suffix citations."""
        chunks = [part async for part in stream_report(report_detail(), True, None, "", "")]
        report = "".join(chunks)
        self.assertGreater(len(chunks), 4)
        self.assertEqual(re.findall(r"^### 【(.+?)】$", report, re.M), HEADINGS)
        self.assertEqual(set(re.findall(r"\[\[TX_(.*?)\]\]", report)), {"a0b1c2"})
        for index in range(1, 6):
            self.assertIn(f"特征{index}", report)
        self.assertNotIn("特征0", report)
        self.assertIn("12,500.36", report.replace("12500.36", "12,500.36"))
        self.assertEqual(len(re.findall(r"^[1-3][.、)]", report, re.M)), 3)

    async def test_no_tagged_unique_row_produces_no_citation(self) -> None:
        """A low-risk case without identifiable anomalous rows must not cite unrelated activity."""
        detail = report_detail()
        detail["transactions"] = detail["transactions"][1:]
        detail["riskLevel"], detail["riskScore"] = "LOW", .1
        output = "".join([part async for part in stream_report(detail, True, None, "", "")])
        self.assertNotIn("[[TX_", output)
        self.assertIn("低风险", output)

    async def test_scenario_report_names_the_hypothesis_and_selects_its_evidence(self) -> None:
        """Many historical alerts must not hide the simulator provenance or the injected evidence."""
        detail = report_detail()
        sample = detail["transactions"][0]
        rows = [{**sample, "shortId": f"{i:06d}", "txId": f"source-{i:06d}"} for i in range(7)]
        rows.append({**sample, "txId": "SIM-new123", "shortId": "new123", "isSimulated": True, "amount": 50,
                     "rawAmount": 50})
        detail["transactions"] = rows
        report = "".join([part async for part in stream_report(detail, True, None, "", "")])
        self.assertIn("沙盒", report.split("### 【异常行为特征】")[0])
        self.assertIn("[[TX_new123]]", report)
        questions = report.split("### 【客服外呼核实话术】")[1]
        self.assertEqual(len(re.findall(r"\[\[TX_", questions)), 3)

    async def test_real_sdk_keeps_split_citations_and_sends_only_selected_evidence(self) -> None:
        """A local server splits a valid marker across frames and receives only the server's evidence."""
        parts = ["### 【账户定性】\n需人工核实。\n\n", "### 【异常行为特征】\n见 [", "[TX_a0", "b1c2]]。\n\n",
                 "### 【处置建议】\n核对交易背景。\n\n", "### 【客服外呼核实话术】\n1. 用途？\n2. 关系？\n3. 凭证？"]
        with sdk_server(parts) as (url, requests):
            chunks = [part async for part in stream_report(report_detail(), False, "local-test", url, "demo")]
        self.assertGreater(len(chunks), 1)
        self.assertEqual("".join(chunks), "".join(parts))
        self.assertEqual(len(requests), 1)
        request = requests[0]
        self.assertTrue(request["stream"])
        self.assertEqual(request["model"], "demo")
        instructions, data = request["messages"]
        submitted = json.loads(data["content"])
        self.assertEqual(len(submitted["shapFeatures"]), 5)
        for boundary in ("本次展示的", "样本观察期", "标签不能证明两笔流水互为配对"):
            self.assertIn(boundary, instructions["content"])
        body = json.dumps(request["messages"], ensure_ascii=False)
        for expected in ["source-a0b1c2", "feature_1", "feature_5"]:
            self.assertIn(expected, body)
        for forbidden in ["first-999999", "plain-123456", "feature_0", "must-not-enter-prompt"]:
            self.assertNotIn(forbidden, body)

    async def test_pair_citations_extend_only_the_verified_whitelist(self) -> None:
        """Accept a verified leg outside the five excerpt rows and reject colliding suffixes."""
        detail = report_detail()
        sample = detail["transactions"][0]
        detail["transactions"] = [{**sample, "txId": f"source-{i:06d}", "shortId": f"{i:06d}"} for i in range(7)]
        detail["equalPairEvidence"] = {"count": 1, "pairs": [{"incoming": {"txId": "source-000005"},
                                        "outgoing": {"txId": "source-000006"}, "amount": 12500.36, "elapsedSeconds": 15}]}
        report = "### 【账户定性】\n复核。\n### 【异常行为特征】\n[[TX_000005]][[TX_000006]]\n### 【处置建议】\n核实。\n### 【客服外呼核实话术】\n1. 来源？\n2. 用途？\n3. 凭证？"
        with sdk_server([report]) as (url, requests):
            received = "".join([chunk async for chunk in stream_report(detail, False, "local-test", url, "demo")])
        self.assertEqual(received, report)
        supplied = json.loads(requests[0]["messages"][1]["content"])
        self.assertNotIn("[[TX_000006]]", [r["citation"] for r in supplied["transactions"]])
        self.assertEqual(supplied["verifiedEqualPairs"][0]["outgoingCitation"], "[[TX_000006]]")
        detail["transactions"].append({**detail["transactions"][-1], "txId": "duplicate-000006"})
        with sdk_server([report]) as (url, _), self.assertRaisesRegex(ValueError, "证据范围"):
            async for _ in stream_report(detail, False, "local-test", url, "demo"):
                pass

    async def test_invalid_provider_evidence_is_never_emitted_as_a_link(self) -> None:
        """Fail visibly if upstream cites a colliding, untagged or fabricated transaction."""
        for suffix in ["999999", "123456", "fake99"]:
            chunks = []
            with self.subTest(suffix=suffix), sdk_server(["前文 [", "[TX_", suffix + "]]"]) as (url, _):
                with self.assertRaises(ValueError):
                    async for chunk in stream_report(report_detail(), False, "local-test", url, "demo"):
                        chunks.append(chunk)
                self.assertNotIn("[[TX_", "".join(chunks))

    async def test_missing_credentials_and_incomplete_stream_surface_errors(self) -> None:
        """Reject an unconfigured online provider, premature EOF and a completed malformed report."""
        with self.assertRaisesRegex(ValueError, "DEEPSEEK_API_KEY"):
            await anext(stream_report(report_detail(), False, None, "", "demo"))
        for reason in [None, "length", "stop"]:
            with self.subTest(reason=reason), sdk_server(["未完成的报告"], reason) as (url, _):
                with self.assertRaises(ValueError):
                    async for _ in stream_report(report_detail(), False, "local-test", url, "demo"):
                        pass

    async def test_midstream_transport_failure_becomes_a_reported_connection_error(self) -> None:
        """An interrupted HTTP body can fail after the SDK has already returned its stream."""
        from openai import APIConnectionError

        received = []
        with sdk_server(["已收到的首段"], "disconnect") as (url, _):
            with self.assertRaises(APIConnectionError):
                async for part in stream_report(report_detail(), False, "local-test", url, "demo"):
                    received.append(part)
        self.assertIn("已收到的首段", "".join(received))
