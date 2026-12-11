import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowUp, FileText, MessageSquareText, Square, X } from "lucide-react";
import { streamInvestigation } from "../lib/api";
import type { SimTransaction } from "../types/api";
import { MessageGroup, Message, MessageContent, MessageHeader } from "./ui/message";
import "./investigation-chat.css";

export interface AttachedGraphNode {
  id: string;
  label: string;
  shortLabel: string;
  direction: "IN" | "OUT" | "CENTER" | "AGG";
  totalAmount: number;
  txCount: number;
  riskTier: "HIGH" | "MEDIUM" | "LOW";
  summary: string;
}

export interface ChatDraftSignal {
  serial: number;
  text: string;
  autoSend?: boolean;
}

interface Turn {
  question: string;
  answer: string;
  report: boolean;
  state: "streaming" | "done" | "stopped" | "error";
  error?: string;
}

/** A single account or simulated scenario owns this conversation until its panel is unmounted. */
export function InvestigationChat({
  accountId,
  transactions,
  renderAnswer,
  footer,
  attachedNodes,
  onRemoveNode,
  onClearNodes,
  draftSignal,
}: {
  accountId: string;
  transactions?: SimTransaction[];
  renderAnswer: (text: string, report: boolean) => ReactNode;
  footer?: ReactNode;
  attachedNodes?: AttachedGraphNode[];
  onRemoveNode?: (id: string) => void;
  onClearNodes?: () => void;
  draftSignal?: ChatDraftSignal | null;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const controller = useRef<AbortController | null>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const input = useRef<HTMLTextAreaElement>(null);
  const busy = turns.at(-1)?.state === "streaming";
  const lastSignal = useRef(0);
  useEffect(() => () => controller.current?.abort(), []);
  useEffect(() => {
    if (follow.current && scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight;
  }, [turns]);
  useEffect(() => {
    if (!draftSignal || draftSignal.serial === lastSignal.current) return;
    lastSignal.current = draftSignal.serial;
    if (draftSignal.autoSend) {
      void send(draftSignal.text, true);
    } else {
      setDraft(draftSignal.text);
      input.current?.focus();
    }
  }, [draftSignal]);

  function changeLast(update: Partial<Turn> | ((last: Turn) => Partial<Turn>)) {
    setTurns(all => all.map((t, i) => i === all.length - 1 ? { ...t, ...(typeof update === "function" ? update(t) : update) } : t));
  }
  async function send(value: string, skipNodePrefix = false) {
    const raw = value.trim();
    if (!raw || controller.current) return;
    const nodes = attachedNodes ?? [];
    const needsPrefix = !skipNodePrefix && nodes.length > 0 && !nodes.every(n => raw.includes(n.shortLabel));
    const question = needsPrefix
      ? `【图谱选中账户：${nodes.map(n => n.summary).join("；")}】${raw}`
      : raw;
    const session = new AbortController();
    controller.current = session;
    const history = turns.filter(t => t.state === "done").slice(-6).map(t => ({ question: t.question, answer: t.answer.slice(0, 12000) }));
    follow.current = true;
    setDraft("");
    if (nodes.length > 0) onClearNodes?.();
    setTurns(all => [...all, { question, answer: "", report: false, state: "streaming" }]);
    try {
      await streamInvestigation({ zhdh: accountId, transactions, question, history },
        delta => { if (!session.signal.aborted) changeLast(t => ({ answer: t.answer + delta })); },
        () => { if (!session.signal.aborted) changeLast({ report: true }); }, session.signal);
      if (!session.signal.aborted) changeLast({ state: "done" });
    } catch (error) {
      if (!session.signal.aborted) changeLast({ state: "error", error: error instanceof Error ? error.message : String(error) });
    } finally {
      if (controller.current === session) controller.current = null;
    }
  }
  function stop() {
    controller.current?.abort();
    controller.current = null;
    changeLast({ state: "stopped" });
    input.current?.focus();
  }
  return <aside className="panel ac-copilot investigation-chat" aria-label="反诈研判助手">
    <div className="ac-cardhead"><div><MessageSquareText size={17} /><h2>反诈研判助手</h2></div>
      <small>{transactions ? "沙盒场景" : "账户研判"}</small></div>
    <div className="chat-timeline" ref={scroll} role="log" aria-label="研判对话" aria-live="off"
      onScroll={e => { const el = e.currentTarget; follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48; }}>
      {!turns.length && <div className="chat-welcome"><MessageSquareText size={23} /><strong>从哪条线索开始？</strong>
        <span>当前账户 <code>{accountId}</code></span>
        <div>{["解释风险评分", "查看配对流水"].map(q => <button className="btn" key={q} onClick={() => void send(q)}>{q}</button>)}</div></div>}
      <MessageGroup>{turns.map((t, i) => <div key={i} className="chat-turn">
        <Message align="end"><MessageContent><MessageHeader>分析师</MessageHeader><p className="chat-question">{t.question}</p></MessageContent></Message>
        <Message><MessageContent><MessageHeader>反诈研判助手</MessageHeader>
          {t.report && <span className="chat-tool"><FileText size={13} />{t.state === "done" ? "报告已生成" : "研判报告工具"}</span>}
          {t.answer && renderAnswer(t.answer, t.report)}
          {t.state === "streaming" && <span role="status" className="chat-status">{t.answer ? "正在输出…" : t.report ? "正在撰写报告…" : "正在研判…"}</span>}
          {t.state === "stopped" && <span className="chat-status" role="status">已停止生成</span>}
          {t.error && <p className="ac-error" role="alert">{t.error} <button className="btn" disabled={busy} onClick={() => void send(t.question)}>重试</button></p>}
        </MessageContent></Message>
      </div>)}</MessageGroup>
    </div>
    <form className="chat-composer" onSubmit={e => { e.preventDefault(); void send(draft); }}>
      {attachedNodes && attachedNodes.length > 0 && (
        <div className="chat-attached-bar" aria-label="已从关系图谱加入的账户">
          <span className="chat-attached-label">已从图谱加入：</span>
          {attachedNodes.map(node => (
            <span key={node.id} className={"chat-attached-chip is-" + node.riskTier.toLowerCase()}>
              <i aria-hidden="true" />
              <span className="mono">{node.shortLabel}</span>
              <small>{node.txCount}笔</small>
              {onRemoveNode && (
                <button
                  type="button"
                  aria-label={"移除节点 " + node.shortLabel}
                  onClick={() => onRemoveNode(node.id)}
                >
                  <X size={12} />
                </button>
              )}
            </span>
          ))}
        </div>
      )}
      <textarea ref={input} aria-label="研判问题" placeholder="询问风险原因、流水或核实建议…" rows={2} maxLength={2000}
        value={draft} onChange={e => setDraft(e.target.value)} onKeyDown={e => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && e.nativeEvent.keyCode !== 229) {
            e.preventDefault(); void send(draft);
          }
        }} />
      <div className="chat-controls"><button className="btn chat-report-action" type="button" disabled={busy} onClick={() => void send("生成研判报告")}><FileText size={14} />生成研判报告</button>
        {busy ? <button className="btn" type="button" onClick={stop}><Square size={13} />停止</button> :
          <button className="btn primary" aria-label="发送问题" type="submit" disabled={!draft.trim()}><ArrowUp size={15} />发送</button>}
      </div>
    </form>{footer}
  </aside>;
}
