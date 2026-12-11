/** Decode streamed UTF-8 SSE frames, requiring an explicit terminal event. */
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  onDelta: (value: string) => void,
  onReport?: () => void,
): Promise<void> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      pending += decoder.decode(value, { stream: !done });
      let separator = /\r?\n\r?\n/.exec(pending);
      while (separator) {
        const block = pending.slice(0, separator.index);
        pending = pending.slice(separator.index + separator[0].length);
        const lines = block.split(/\r?\n/).filter((line) => line.startsWith("data:"));
        if (lines.length) {
          const payload = JSON.parse(lines.map((line) => line.slice(5).trimStart()).join("\n"));
          if (typeof payload.error === "string") throw new Error(payload.error);
          if (payload.done === true) return;
          if (payload.tool === "generate_investigation_report" && onReport) onReport();
          else if (typeof payload.delta === "string") onDelta(payload.delta);
          else throw new Error("无法识别研判事件");
        }
        separator = /\r?\n\r?\n/.exec(pending);
      }
      if (done) throw new Error("研判流中断，请重试");
    }
  } finally {
    await reader.cancel();
    reader.releaseLock();
  }
}
