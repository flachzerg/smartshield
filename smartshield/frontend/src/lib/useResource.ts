import { useEffect, useMemo, useState } from "react";
import { api } from "./api";

interface Request {
  path: string;
  revision: number;
}
interface ResponseState<T> {
  request: Request;
  data: T | null;
  error: string;
}

/** Expose only the outcome of the current request, including after retries and rapid parameter reversals. */
export function useResource<T>(path: string | null, revision = 0) {
  const request = useMemo(() => (path ? { path, revision } : null), [path, revision]);
  const [response, setResponse] = useState<ResponseState<T> | null>(null);
  useEffect(() => {
    if (!request) return;
    const controller = new AbortController();
    void api<T>(request.path, { signal: controller.signal }).then(
      (data) => {
        if (!controller.signal.aborted) setResponse({ request, data, error: "" });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setResponse({ request, data: null, error: cause instanceof Error ? cause.message : String(cause) });
      },
    );
    return () => controller.abort();
  }, [request]);
  const current = request && response?.request === request ? response : null;
  return { data: current?.data ?? null, busy: request !== null && !current, error: current?.error ?? "" };
}
