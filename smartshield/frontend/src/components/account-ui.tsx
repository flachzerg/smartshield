import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, LoaderCircle } from "lucide-react";
import { api } from "../lib/api";
import type { AccountDetail, ActionStatus, CaseIds, RiskLevel } from "../types/api";
import "./ui/ui.css";

export const riskNames: Record<RiskLevel, string> = { HIGH: "高风险", MEDIUM: "中风险", LOW: "低风险" };
export const statusNames: Record<ActionStatus, string> = {
  PENDING: "待处置",
  FROZEN: "已止付冻结",
  GRAYLIST: "已加入灰名单",
  FALSE_POSITIVE: "已标记误报",
};

const amountFormat = new Intl.NumberFormat("zh-CN", { style: "currency", currency: "CNY" });
const numberFormat = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 3 });

/** Format a signed yuan amount without inferring its direction from the sign. */
export function money(value: number): string {
  return amountFormat.format(value);
}

/** Format an observed count, ratio or coefficient for the analyst. */
export function number(value: number): string {
  return numberFormat.format(value);
}

/** Convert the model probability to a percentage for display. */
export function probability(value: number): string {
  return (100 * value).toFixed(1) + "%";
}

type Resource<T> = { path: string; data?: T; error?: Error };
const responseCache = new Map<string, unknown>();

/** Announce a confirmed action to active queries and discard cached queue pages. */
export function publishAction(response: { accountId: string; actionStatus: ActionStatus }): void {
  for (const path of responseCache.keys()) {
    if (path.startsWith("/accounts?")) responseCache.delete(path);
    if (path === "/accounts/" + encodeURIComponent(response.accountId)) {
      const account = responseCache.get(path) as AccountDetail;
      responseCache.set(path, { ...account, actionStatus: response.actionStatus });
    }
  }
  window.dispatchEvent(new CustomEvent("smartshield:action", { detail: response }));
}

/** Flush cached queue and detail views after resetting local demo dispositions. */
export function publishReset(): void {
  for (const path of responseCache.keys()) {
    if (path.startsWith("/accounts")) responseCache.delete(path);
  }
  window.dispatchEvent(new CustomEvent("smartshield:reset"));
}

/** Fetch one current resource, abort stale requests, and retain a bounded page cache. */
export function useResource<T>(path: string | null) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState<Resource<T> | null>(null);
  useEffect(() => {
    if (!path) {
      setResult(null);
      return;
    }
    const controller = new AbortController();
    function onAction(event: Event): void {
      const { accountId } = (event as CustomEvent<{ accountId: string }>).detail;
      if (path && (path.startsWith("/accounts?") || path === "/accounts/" + encodeURIComponent(accountId))) {
        controller.abort();
        setResult({ path, data: responseCache.get(path) as T | undefined });
        setRevision((current) => current + 1);
      }
    }
    function onReset(): void {
      if (path && path.startsWith("/accounts")) {
        controller.abort();
        setResult({ path, data: undefined });
        setRevision((current) => current + 1);
      }
    }
    window.addEventListener("smartshield:action", onAction);
    window.addEventListener("smartshield:reset", onReset);
    setResult({ path, data: responseCache.get(path) as T | undefined });
    void api<T>(path, { signal: controller.signal }).then(
      (data) => {
        if (controller.signal.aborted) return;
        responseCache.delete(path);
        responseCache.set(path, data);
        if (responseCache.size > 32) responseCache.delete(responseCache.keys().next().value!);
        setResult({ path, data });
      },
      (cause: unknown) => {
        if (!controller.signal.aborted)
          setResult({ path, error: cause instanceof Error ? cause : new Error(String(cause)) });
      },
    );
    return () => {
      controller.abort();
      window.removeEventListener("smartshield:action", onAction);
      window.removeEventListener("smartshield:reset", onReset);
    };
  }, [path, revision]);
  const data = path && result?.path === path ? result.data : undefined;
  const error = path && result?.path === path ? result.error : undefined;
  return {
    data,
    error,
    isPending: Boolean(path) && data === undefined && !error,
    refetch: () => setRevision((current) => current + 1),
  };
}

/** Read two reproducible demonstration accounts selected on the server. */
export function useCases() {
  return useResource<CaseIds>("/cases");
}

/** Load the complete account evidence for one selected identifier. */
export function useAccount(id: string | null) {
  return useResource<AccountDetail>(id ? "/accounts/" + encodeURIComponent(id) : null);
}

/** Show the model's fixed queue classification with a text label and a color. */
export function RiskBadge({ level }: { level: RiskLevel }) {
  return (
    <span className={"ac-badge risk-" + level}>
      <i aria-hidden="true" />
      {riskNames[level]}
    </span>
  );
}

/** Show the operator's latest confirmed disposition. */
export function StatusBadge({ status }: { status: ActionStatus }) {
  return <span className={"ac-status status-" + status}>{statusNames[status]}</span>;
}

/** Render a fetching state in the region that is waiting for data. */
export function Loading({ label }: { label: string }) {
  return (
    <p className="ac-loading" role="status">
      <LoaderCircle size={16} className="ac-spin" />
      {label}
    </p>
  );
}

/** Render a query or mutation failure with the server's message. */
export function Failure({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="ac-error" role="alert">
      <span>{error.message}</span>
      {retry && (
        <button className="btn" type="button" onClick={retry}>
          重试
        </button>
      )}
    </div>
  );
}

/** Navigate one-based result pages and disclose the range currently visible. */
export function Pager({
  page,
  size,
  total,
  onChange,
}: {
  page: number;
  size: number;
  total: number;
  onChange: (value: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="ac-pager">
      <span>
        {total ? number((page - 1) * size + 1) + "–" + number(Math.min(page * size, total)) : "0"} / 共{" "}
        {number(total)} 条
      </span>
      <div>
        <button
          className="ac-icon"
          type="button"
          disabled={page <= 1}
          aria-label="上一页"
          onClick={() => onChange(page - 1)}
        >
          <ChevronLeft size={16} />
        </button>
        <span className="mono">
          {page} / {pages}
        </span>
        <button
          className="ac-icon"
          type="button"
          disabled={page >= pages}
          aria-label="下一页"
          onClick={() => onChange(page + 1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
    </div>
  );
}
