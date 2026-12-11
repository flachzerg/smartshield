import { Fragment, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bookmark,
  CircleCheck,
  Link2,
  ShieldBan,
} from "lucide-react";
import { InvestigationChat, type AttachedGraphNode, type ChatDraftSignal } from "./InvestigationChat";
import { api } from "../lib/api";
import type { AccountDetail, ActionStatus, SimTransaction, TransactionRecord } from "../types/api";
import { Failure, publishAction, StatusBadge, statusNames } from "./account-ui";

const dispositions = [
  { value: "FROZEN", label: "一键止付冻结", icon: ShieldBan, tone: "danger" },
  { value: "GRAYLIST", label: "加入灰名单", icon: Bookmark, tone: "amber-outline" },
  { value: "FALSE_POSITIVE", label: "标记为误报", icon: CircleCheck, tone: "" },
] as const;

/** Confirm each disposition and synchronize its detail and server-paged queue caches. */
function Disposition({ detail }: { detail: AccountDetail }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [choice, setChoice] = useState<ActionStatus | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [notice, setNotice] = useState("");
  const trigger = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (choice && !dialog.current?.open) dialog.current?.showModal();
    if (!choice && dialog.current?.open) dialog.current.close();
  }, [choice]);

  async function confirm(): Promise<void> {
    if (!choice || pending) return;
    setPending(true);
    setError(null);
    try {
      const response = await api<{ accountId: string; actionStatus: ActionStatus }>(
        "/accounts/" + encodeURIComponent(detail.accountId) + "/action",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ status: choice }),
        },
      );
      publishAction(response);
      setNotice("处置已记录 · " + statusNames[response.actionStatus]);
      setChoice(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      setPending(false);
    }
  }

  const selected = dispositions.find((option) => option.value === choice);
  return (
    <div className="ac-actions">
      <div className="ac-actions-head">
        <h3>风控处置闭环</h3>
        <StatusBadge status={detail.actionStatus} />
      </div>
      <div className="ac-dispositions">
        {dispositions.map(({ value, label, icon: Icon, tone }) => (
          <button
            type="button"
            className={"btn" + (tone ? " " + tone : "")}
            key={value}
            disabled={detail.actionStatus === value || pending}
            onClick={(e) => {
              trigger.current = e.currentTarget;
              setError(null);
              setChoice(value);
            }}
          >
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>
      {notice && (
        <p className="ac-notice" role="status">
          {notice}
        </p>
      )}
      <dialog
        ref={dialog}
        className="ac-modal"
        role="alertdialog"
        aria-labelledby="disposition-title"
        aria-describedby="disposition-description"
        onCancel={(event) => {
          event.preventDefault();
          if (!pending) setChoice(null);
        }}
        onClose={() => {
          if (trigger.current?.disabled)
            trigger.current
              .closest<HTMLElement>(".ac-actions")
              ?.querySelector<HTMLButtonElement>("button:enabled")
              ?.focus();
          else trigger.current?.focus();
        }}
      >
        <ShieldBan size={22} aria-hidden="true" />
        <h2 id="disposition-title">确认{selected?.label.replace("一键", "")}？</h2>
        <p id="disposition-description">
          账户 <span className="mono">{detail.accountId}</span> 的处置状态将更新为「
          {choice && statusNames[choice]}」。
        </p>
        {error && <Failure error={error} />}
        <footer>
          <button autoFocus type="button" className="btn" disabled={pending} onClick={() => setChoice(null)}>
            取消
          </button>
          <button
            type="button"
            className={"btn " + (choice === "FROZEN" ? "danger" : "primary")}
            disabled={pending}
            onClick={() => void confirm()}
          >
            {pending ? "正在提交…" : "确认处置"}
          </button>
        </footer>
      </dialog>
    </div>
  );
}

type References = Map<string, TransactionRecord | null>;

/** Build a short-ID index whose ambiguous entries remain explicitly unresolvable. */
function referencesFor(rows: TransactionRecord[]): References {
  const references: References = new Map();
  for (const row of rows) references.set(row.shortId, references.has(row.shortId) ? null : row);
  return references;
}

/** Render safe Markdown emphasis, code, and clickable transaction citations with active highlight. */
function inline(
  text: string,
  references: References,
  onCite: (txId: string) => void,
  activeTxId: string | null,
): ReactNode {
  const tokens = text.split(/(\[\[TX_[^\]\r\n]+\]\]|\*\*[^*]+\*\*|`[^`]+`)/g);
  return tokens.map((value, index) => {
    if (value.startsWith("[[TX_") && value.endsWith("]]")) {
      const shortId = value.slice(5, -2);
      const row = references.get(shortId);
      return row ? (
        <button
          type="button"
          key={index}
          className={"ac-citation" + (activeTxId === row.txId ? " is-active" : "")}
          onClick={() => onCite(row.txId)}
          aria-label={"定位流水 TX_" + shortId}
        >
          <Link2 size={11} />
          TX_{shortId}
        </button>
      ) : (
        <span key={index} className="ac-invalid-cite">
          TX_{shortId}（{references.has(shortId) ? "引用不唯一" : "流水不存在"}）
        </span>
      );
    }
    if (value.startsWith("**") && value.endsWith("**"))
      return <strong key={index}>{inline(value.slice(2, -2), references, onCite, activeTxId)}</strong>;
    if (value.startsWith("`") && value.endsWith("`"))
      return <code key={index}>{inline(value.slice(1, -1), references, onCite, activeTxId)}</code>;
    return <Fragment key={index}>{value}</Fragment>;
  });
}

/** Turn the four streamed report sections into clean institutional STR section cards. */
function ReportBody({
  text,
  report,
  references,
  onCite,
  activeTxId,
}: {
  text: string;
  report: boolean;
  references: References;
  onCite: (id: string) => void;
  activeTxId: string | null;
}) {
  const sections: { heading: string | null; nodes: ReactNode[] }[] = [];
  let current: { heading: string | null; nodes: ReactNode[] } = { heading: null, nodes: [] };
  let bullets: ReactNode[] = [];
  let ordered = false;

  function flushList(): void {
    if (!bullets.length) return;
    current.nodes.push(
      ordered ? <ol key={current.nodes.length}>{bullets}</ol> : <ul key={current.nodes.length}>{bullets}</ul>,
    );
    bullets = [];
  }

  function flushSection(): void {
    flushList();
    if (current.heading !== null || current.nodes.length > 0) sections.push(current);
  }

  for (const line of text.split(/\r?\n/)) {
    const trimmed = line.trim();
    const title = trimmed.match(/^#{1,6}\s*(.+)$/);
    if (title) {
      flushSection();
      current = { heading: title[1], nodes: [] };
      continue;
    }
    const item = trimmed.match(/^(?:(\d+)[.、)）]\s*|[-*]\s+)(.+)$/);
    if (item) {
      if (bullets.length && ordered !== Boolean(item[1])) flushList();
      ordered = Boolean(item[1]);
      bullets.push(<li key={bullets.length}>{inline(item[2], references, onCite, activeTxId)}</li>);
      continue;
    }
    flushList();
    if (!trimmed) continue;
    current.nodes.push(<p key={current.nodes.length}>{inline(trimmed, references, onCite, activeTxId)}</p>);
  }
  flushSection();

  return (
    <article className="ac-report-body" aria-label={report ? "可疑交易研判报告" : "研判回复"}>
      {sections.map((sec, idx) => (
        <section className="ac-str-section" key={idx}>
          {sec.heading && <h4>{inline(sec.heading, references, onCite, activeTxId)}</h4>}
          {sec.nodes}
        </section>
      ))}
    </article>
  );
}

/** Stream an account-grounded report with independent scrolling and a sticky disposal bar. */
export function EvidenceReport({
  detail,
  transactions,
  onCite,
  activeTxId = null,
  allowActions,
  attachedNodes,
  onRemoveNode,
  onClearNodes,
  draftSignal,
}: {
  detail: AccountDetail;
  transactions?: SimTransaction[];
  onCite: (txId: string) => void;
  activeTxId?: string | null;
  allowActions: boolean;
  attachedNodes?: AttachedGraphNode[];
  onRemoveNode?: (id: string) => void;
  onClearNodes?: () => void;
  draftSignal?: ChatDraftSignal | null;
}) {
  const references = useMemo(() => referencesFor(detail.transactions), [detail.transactions]);
  return <InvestigationChat key={JSON.stringify([detail.accountId, transactions])} accountId={detail.accountId}
    transactions={transactions} renderAnswer={(text, report) => <ReportBody text={text} report={report}
      references={references} onCite={onCite} activeTxId={activeTxId} />}
    footer={allowActions && <Disposition detail={detail} />}
    attachedNodes={attachedNodes}
    onRemoveNode={onRemoveNode}
    onClearNodes={onClearNodes}
    draftSignal={draftSignal} />;
}
