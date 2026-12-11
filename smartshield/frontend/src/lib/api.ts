import type { SimTransaction } from "../types/api";
import { readEvents } from "./sse";

const prefix = "/api/v1";

/** Convert API and transport errors to a readable message for the active panel. */
async function errorText(response: Response): Promise<string> {
  const fallback = `请求失败（HTTP ${response.status}）`;
  if (!response.headers.get("content-type")?.includes("json")) return fallback;
  const payload = await response.json();
  if (typeof payload.detail === "string") return payload.detail;
  if (Array.isArray(payload.detail)) {
    return (
      payload.detail
        .map((entry: { loc?: unknown[]; msg?: string }) =>
          [entry.loc?.slice(1).join("."), entry.msg].filter(Boolean).join(" "),
        )
        .join("；") || fallback
    );
  }
  return fallback;
}

/** Send a same-origin versioned API request and return its typed JSON payload. */
export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  const response = await fetch(prefix + path, { ...options, headers });
  if (!response.ok) throw new Error(await errorText(response));
  return (await response.json()) as T;
}

/** Stream one investigation turn and report-tool notifications from the same-origin backend. */
export async function streamInvestigation(
  body: { zhdh: string; transactions?: SimTransaction[]; question: string; history: { question: string; answer: string }[] },
  onDelta: (delta: string) => void,
  onReport: () => void,
  signal: AbortSignal,
): Promise<void> {
  const response = await fetch(prefix + "/investigation/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "text/event-stream" },
    body: JSON.stringify(body), signal,
  });
  if (!response.ok) throw new Error(await errorText(response));
  if (!response.body || !response.headers.get("Content-Type")?.includes("text/event-stream"))
    throw new Error("研判服务未返回事件流");
  await readEvents(response.body, onDelta, onReport);
}
