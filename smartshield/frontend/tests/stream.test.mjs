import test from "node:test";
import assert from "node:assert/strict";
import { readEvents } from "../src/lib/sse.ts";

function body(chunks) {
  return new ReadableStream({
    start(controller) {
      chunks.forEach((x) => controller.enqueue(x));
      controller.close();
    },
  });
}

test("SSE handles UTF-8 and CRLF split at individual bytes", async () => {
  const bytes = new TextEncoder().encode('data: {"delta":"证据"}\r\n\r\ndata: {"done":true}\n\n');
  const text = [];
  await readEvents(body([...bytes].map((x) => Uint8Array.of(x))), (chunk) => text.push(chunk));
  assert.equal(text.join(""), "证据");
});

test("incomplete and failed reports surface errors", async () => {
  const bytes = (value) => [new TextEncoder().encode(value)];
  await assert.rejects(
    readEvents(body(bytes('data: {"delta":"x"}\n\n')), () => {}),
    /中断/,
  );
  await assert.rejects(
    readEvents(body(bytes('data: {"error":"上游失败"}\n\n')), () => {}),
    /上游失败/,
  );
});

test("report tool is delivered separately from streamed chat text", async () => {
  const bytes = new TextEncoder().encode('data: {"tool":"generate_investigation_report"}\n\ndata: {"delta":"报告"}\n\ndata: {"done":true}\n\n');
  const seen = [];
  await readEvents(body([bytes]), text => seen.push(text), () => seen.push("tool"));
  assert.deepEqual(seen, ["tool", "报告"]);
});
