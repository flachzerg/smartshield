import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Bot,
  Cpu,
  Database,
  Flame,
  GitMerge,
  LoaderCircle,
  MessageSquareText,
  Moon,
  Network,
  PanelRightClose,
  PanelRightOpen,
  Play,
  Repeat,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Store,
  Timer,
  Wallet,
  X,
  Zap,
} from "lucide-react";
import { api } from "../lib/api";
import { useResource as useRawResource } from "../lib/useResource";
import type {
  AccountDetail,
  CaseSummary,
  EqualPair,
  Roi,
  SandboxPresetsResponse,
  ShowcaseNetwork,
  ShowcaseNetworkNode,
  SimTransaction,
  Simulation,
  TransactionRecord,
} from "../types/api";
import { EvidenceReport } from "./EvidenceReport";
import { ForceKnowledgeGraph } from "./ForceKnowledgeGraph";
import type { AttachedGraphNode, ChatDraftSignal } from "./InvestigationChat";
import {
  Loading,
  money,
  probability,
  RiskBadge,
  riskNames,
  useAccount,
  useCases,
  useResource,
} from "./account-ui";
import "./investigation.css";
import "./showcase.css";

type Act = "intro" | "compare" | "network" | "sandbox";
const ACT_ORDER: Act[] = ["intro", "compare", "network", "sandbox"];

const digits = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Smoothly animate a score percentage on the projector stage. */
function TweenScore({ value, suffix = "" }: { value: number; suffix?: string }) {
  const [shown, setShown] = useState(value);
  const prevRef = useRef(value);
  useEffect(() => {
    const from = prevRef.current;
    prevRef.current = value;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || Math.abs(from - value) < 0.0001) {
      setShown(value);
      return;
    }
    const start = performance.now();
    let raf = 0;
    function step(now: number): void {
      const p = Math.min(1, (now - start) / 600);
      const eased = 1 - (1 - p) ** 3;
      setShown(from + (value - from) * eased);
      if (p < 1) raf = requestAnimationFrame(step);
    }
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return (
    <span className="mono">
      {(shown * 100).toFixed(1)}
      {suffix}
    </span>
  );
}

const PIPELINE_STEPS = [
  {
    step: "01",
    title: "提取 27 项特征",
    metric: "81.6 万笔真实流水",
    icon: Database,
    targetAct: "compare" as Act,
  },
  {
    step: "02",
    title: "模型实时打分",
    metric: "AUC 0.936 · <50ms",
    icon: Cpu,
    targetAct: "compare" as Act,
  },
  {
    step: "03",
    title: "关系图谱溯源",
    metric: "点击节点直达对话",
    icon: Network,
    targetAct: "network" as Act,
  },
  {
    step: "04",
    title: "AI 秒出研判报告",
    metric: "小时级 → 秒级",
    icon: Bot,
    targetAct: "sandbox" as Act,
  },
] as const;

/** Act 1: Full-width icon-rich interactive diagram explaining bank transaction anti-fraud in 5 seconds. */
function ConceptStage({ onNext }: { onNext: (target: Act) => void }) {
  const [mode, setMode] = useState<"fraud" | "normal">("fraud");
  const isFraud = mode === "fraud";

  const leftItems = isFraud
    ? [
        { title: "陌生人转入", sub: "+ ¥5,000", tone: "red", glyph: "user" },
        { title: "多方分散汇入", sub: "+ ¥5,000", tone: "red", glyph: "users" },
        { title: "凌晨 03:10 集中入账", sub: "非正常营业时段", tone: "amber", glyph: "moon" },
      ]
    : [
        { title: "顾客扫码付款", sub: "+ ¥38", tone: "green", glyph: "qr" },
        { title: "老客户日常转账", sub: "+ ¥125", tone: "green", glyph: "users" },
        { title: "白天正常营业收款", sub: "08:00 – 20:00", tone: "green", glyph: "sun" },
      ];

  const rightItems = isFraud
    ? [
        { title: "立刻转给陌生人 A", sub: "- ¥5,000（原额）", tone: "red", glyph: "arrow" },
        { title: "立刻转给陌生人 B", sub: "- ¥5,000（原额）", tone: "red", glyph: "arrow" },
        { title: "资金迅速分散转移", sub: "几分钟内完成转移", tone: "ink", glyph: "scatter" },
      ]
    : [
        { title: "定期采购进货", sub: "固定供货商", tone: "green", glyph: "box" },
        { title: "房租水电支出", sub: "按月稳定结算", tone: "green", glyph: "home" },
        { title: "日常个人消费", sub: "收支有留存", tone: "green", glyph: "wallet" },
      ];

  function renderGlyph(kind: string, color: string) {
    switch (kind) {
      case "user":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="7" r="4" />
            <path d="M4 19a7 7 0 0 1 14 0" />
          </g>
        );
      case "users":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="8" cy="8" r="3.5" />
            <circle cx="16" cy="9" r="3" />
            <path d="M2 19a6 6 0 0 1 12 0" />
            <path d="M15 19a4.5 4.5 0 0 1 5-4" />
          </g>
        );
      case "moon":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
          </g>
        );
      case "sun":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round">
            <circle cx="12" cy="12" r="4" />
            <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
          </g>
        );
      case "qr":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <rect x="3" y="3" width="6" height="6" rx="1" />
            <rect x="15" y="3" width="6" height="6" rx="1" />
            <rect x="3" y="15" width="6" height="6" rx="1" />
            <path d="M15 15h6v6h-6z" />
          </g>
        );
      case "arrow":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M5 12h14" />
            <path d="m12 5 7 7-7 7" />
          </g>
        );
      case "scatter":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round">
            <circle cx="18" cy="5" r="3" />
            <circle cx="6" cy="12" r="3" />
            <circle cx="18" cy="19" r="3" />
            <line x1="8.6" x2="15.4" y1="13.5" y2="17.5" />
            <line x1="15.4" x2="8.6" y1="6.5" y2="10.5" />
          </g>
        );
      case "box":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" />
            <path d="m3.3 7 8.7 5 8.7-5M12 22V12" />
          </g>
        );
      case "home":
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d="m3 10 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
            <polyline points="9 22 9 12 15 12 15 22" />
          </g>
        );
      default:
        return (
          <g stroke={color} strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
            <rect x="2" y="5" width="20" height="14" rx="2" />
            <line x1="2" y1="10" x2="22" y2="10" />
          </g>
        );
    }
  }

  function toneColors(tone: string): { bg: string; fg: string } {
    if (tone === "red") return { bg: "#FBE6E6", fg: "#C42B2B" };
    if (tone === "amber") return { bg: "#FDF0DC", fg: "#B45309" };
    if (tone === "green") return { bg: "#E3F4EC", fg: "#11694E" };
    return { bg: "#EFECE5", fg: "#161615" };
  }

  return (
    <div className="sc-act-full" key="act-intro">
      <div className="sc-hero-head">
        <div>
          <span className="sc-hero-kicker">
            <ShieldAlert size={16} /> 01 · 问题背景
          </span>
          <h1>钱刚到账就原额转走，银行怎么抓？</h1>
          <p>看不到对方身份，只靠转账流水行为，把「涉诈中转卡」从正常小商户中筛出来</p>
        </div>
        <div className="sc-seg-switch" role="group" aria-label="切换涉诈与正常账户示意">
          <button
            type="button"
            className={isFraud ? "is-fraud-on" : ""}
            aria-pressed={isFraud}
            onClick={() => setMode("fraud")}
          >
            <ShieldAlert size={18} />
            涉诈中转卡
          </button>
          <button
            type="button"
            className={!isFraud ? "is-safe-on" : ""}
            aria-pressed={!isFraud}
            onClick={() => setMode("normal")}
          >
            <Store size={18} />
            正常小商户
          </button>
        </div>
      </div>

      <section className="panel sc-concept-stage" aria-label="银行流水反诈原理图">
        <svg
          className="sc-concept-svg"
          viewBox="0 0 1260 324"
          role="img"
          aria-label={isFraud ? "涉诈中转卡快进快出示意图" : "正常小商户稳健经营示意图"}
        >
          <defs>
            <pattern id="sc-v3-dots" width="22" height="22" patternUnits="userSpaceOnUse">
              <circle cx="3" cy="3" r="1.2" fill="#DDD8CE" />
            </pattern>
            <marker id="v3-arr-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#C42B2B" />
            </marker>
            <marker id="v3-arr-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto">
              <path d="M 0 1 L 10 5 L 0 9 z" fill="#11694E" />
            </marker>
          </defs>
          <rect width="1260" height="324" fill="url(#sc-v3-dots)" />

          {/* Animated flow paths */}
          {[68, 162, 256].map((y, idx) => (
            <path
              key={"in-" + idx}
              d={y === 162 ? "M 326 162 L 442 162" : `M 326 ${y} C 392 ${y}, 404 162, 442 162`}
              fill="none"
              stroke={isFraud ? "#C42B2B" : "#11694E"}
              strokeWidth={isFraud ? 3.4 : 2.8}
              markerEnd={isFraud ? "url(#v3-arr-red)" : "url(#v3-arr-green)"}
              className={isFraud ? "sc-edge-flow" : "sc-edge-steady"}
            />
          ))}
          {[68, 162, 256].map((y, idx) => (
            <path
              key={"out-" + idx}
              d={y === 162 ? "M 818 162 L 930 162" : `M 818 162 C 858 162, 870 ${y}, 930 ${y}`}
              fill="none"
              stroke={isFraud ? "#C42B2B" : "#11694E"}
              strokeWidth={isFraud ? 3.4 : 2.8}
              markerEnd={isFraud ? "url(#v3-arr-red)" : "url(#v3-arr-green)"}
              className={isFraud ? "sc-edge-flow" : "sc-edge-steady"}
            />
          ))}

          {/* Left source cards */}
          {leftItems.map((item, idx) => {
            const cy = [68, 162, 256][idx];
            const c = toneColors(item.tone);
            return (
              <g key={item.title}>
                <rect x="28" y={cy - 34} width="298" height="68" rx="14" fill="#FFFFFF" stroke="#D7D2C8" strokeWidth="1.5" />
                <circle cx="64" cy={cy} r="20" fill={c.bg} />
                <g transform={`translate(53,${cy - 11})`}>{renderGlyph(item.glyph, c.fg)}</g>
                <text x="96" y={cy - 4} fontSize="19" fontWeight="800" fill="#161615">
                  {item.title}
                </text>
                <text x="96" y={cy + 19} fontSize="15.5" fontWeight="700" fill={c.fg}>
                  {item.sub}
                </text>
              </g>
            );
          })}

          {/* Center bank card emblem */}
          <g>
            <rect
              x="442"
              y="42"
              width="376"
              height="240"
              rx="24"
              fill="none"
              stroke={isFraud ? "#C42B2B" : "#11694E"}
              strokeOpacity="0.16"
              strokeWidth="8"
              className={isFraud ? "sc-center-halo" : undefined}
            />
            <rect
              x="450"
              y="50"
              width="360"
              height="224"
              rx="20"
              fill={isFraud ? "#FDF2F2" : "#EDF7F3"}
              stroke={isFraud ? "#C42B2B" : "#11694E"}
              strokeWidth="3"
            />
            <circle cx="630" cy="94" r="24" fill={isFraud ? "#C42B2B" : "#11694E"} />
            <g transform="translate(618,82)" stroke="#FFFFFF" strokeWidth="2.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
              {isFraud ? (
                <>
                  <rect width="20" height="14" x="2" y="5" rx="2" />
                  <line x1="2" x2="22" y1="10" y2="10" />
                </>
              ) : (
                <>
                  <path d="m2 7 4.41-4.41A2 2 0 0 1 7.83 2h8.34a2 2 0 0 1 1.42.59L22 7" />
                  <path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" />
                  <path d="M2 7h20" />
                </>
              )}
            </g>
            <text x="630" y="144" textAnchor="middle" fontSize="16" fontWeight="700" fill={isFraud ? "#C42B2B" : "#11694E"}>
              {isFraud ? "被用于中转的银行卡" : "正常做生意的银行卡"}
            </text>
            <text x="630" y="186" textAnchor="middle" fontSize="34" fontWeight="800" fill="#161615">
              {isFraud ? "快进快出 · 不留余额" : "收支规律 · 常留余额"}
            </text>
            <rect
              x="472"
              y="206"
              width="316"
              height="46"
              rx="11"
              fill="#FFFFFF"
              stroke={isFraud ? "#F0BFC0" : "#B8DED0"}
              strokeWidth="1.5"
            />
            <text x="630" y="236" textAnchor="middle" fontSize="19.5" fontWeight="800" fill={isFraud ? "#C42B2B" : "#11694E"}>
              {isFraud ? "⚡ 10 分钟原额转出 · 余额 ≈ ¥0" : "✓ 90 天持续交易 · 0 次快进快出"}
            </text>
          </g>

          {/* Right destination cards */}
          {rightItems.map((item, idx) => {
            const cy = [68, 162, 256][idx];
            const c = toneColors(item.tone);
            return (
              <g key={item.title}>
                <rect x="934" y={cy - 34} width="298" height="68" rx="14" fill="#FFFFFF" stroke="#D7D2C8" strokeWidth="1.5" />
                <circle cx="970" cy={cy} r="20" fill={c.bg} />
                <g transform={`translate(959,${cy - 11})`}>{renderGlyph(item.glyph, c.fg)}</g>
                <text x="1002" y={cy - 4} fontSize="19" fontWeight="800" fill="#161615">
                  {item.title}
                </text>
                <text x="1002" y={cy + 19} fontSize="15.5" fontWeight="700" fill={c.fg}>
                  {item.sub}
                </text>
              </g>
            );
          })}
        </svg>

        <div className={"sc-concept-bar" + (isFraud ? " is-fraud" : " is-safe")}>
          <span className="sc-concept-bar-ico">
            <Sparkles size={18} />
          </span>
          <p>
            {isFraud ? (
              <>
                <b>一句话看懂：</b>诈骗资金借他人银行卡快速过账、几乎不留余额；智盾用 <b>27 项交易指标 + 关系图谱 + AI 研判</b>，50ms 内精准识别异常。
              </>
            ) : (
              <>
                <b>行业难点：</b>正常小商户每天高频收款，但集中在白天、账上常留周转金、不会刚收到就原额转走；传统规则只看笔数多就冻卡，极易误伤。
              </>
            )}
          </p>
        </div>
      </section>

      <div className="sc-bottom-rail">
        <div className="sc-step-grid">
          {PIPELINE_STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <button
                key={item.step}
                type="button"
                className={"sc-step-tile" + (idx === 0 ? " is-primary" : "")}
                onClick={() => onNext(item.targetAct)}
              >
                <span className="sc-step-ico">
                  <Icon size={21} />
                </span>
                <span>
                  <strong>{item.title}</strong>
                  <small className="mono">{item.metric}</small>
                </span>
              </button>
            );
          })}
        </div>
        <button type="button" className="sc-next-cta" onClick={() => onNext("compare")}>
          看真假对比 <ArrowRight size={19} />
        </button>
      </div>
    </div>
  );
}

/** Floating evidence banner when clicking any [[TX_xxx]] chip inside the Right-Half Agent. */
function EvidenceSpotlight({
  record,
  pair,
  onClose,
}: {
  record: TransactionRecord;
  pair: EqualPair | null;
  onClose: () => void;
}) {
  return (
    <div className="sc-spotlight" role="region" aria-label="引用流水实证高亮">
      <div className="sc-spotlight-main">
        <span className="sc-spotlight-kicker">
          <Sparkles size={15} /> 原始交易实证 · TX_{record.shortId}
        </span>
        {pair ? (
          <div className="sc-spotlight-pair">
            <span className="mono">收款 TX_{pair.incoming.txId.slice(-6)}</span>
            <strong>
              → 仅隔 {pair.elapsedSeconds} 秒原额 {money(pair.amount)} 转出 →
            </strong>
            <span className="mono">付款 TX_{pair.outgoing.txId.slice(-6)}</span>
          </div>
        ) : (
          <div className="sc-spotlight-pair">
            <span className="mono">
              {record.date} {record.time}
            </span>
            <strong>
              {record.direction === "IN" ? "转入 +" : "转出 -"}
              {money(record.amount)}
            </strong>
            <span className="mono">交易后余额 {money(record.balanceAfter)}</span>
          </div>
        )}
      </div>
      <button type="button" className="ac-icon" aria-label="关闭证据浮卡" onClick={onClose}>
        <X size={15} />
      </button>
    </div>
  );
}

/** Full-Screen Classroom Theater Showcase (V3): 100% full-bleed Acts 1–2, 50/50 Interactive Graph & Sandbox + Agent on Acts 3–4. */
export function Showcase({
  onDeepDive,
  onExit,
}: {
  onDeepDive: (page: "dashboard" | "investigation" | "sandbox", id?: string) => void;
  onExit: () => void;
}) {
  const cases = useCases();
  const [act, setAct] = useState<Act>("intro");
  const [agentOpen, setAgentOpen] = useState(false);
  const [focusCase, setFocusCase] = useState<"caseA" | "caseB">("caseA");
  const [citedTxId, setCitedTxId] = useState<string | null>(null);
  const [attachedNodes, setAttachedNodes] = useState<AttachedGraphNode[]>([]);
  const [draftSignal, setDraftSignal] = useState<ChatDraftSignal | null>(null);
  const draftCounter = useRef(0);

  // Zero-flicker ROI slider for Act 2
  const [threshold, setThreshold] = useState(0.65);
  const [lastRoi, setLastRoi] = useState<Roi | null>(null);
  const { data: liveRoi } = useRawResource<Roi>(`/dashboard/roi?threshold=${threshold}&unit_cost=200`);
  useEffect(() => {
    if (liveRoi) setLastRoi(liveRoi);
  }, [liveRoi]);
  const roi = liveRoi ?? lastRoi;

  // Multi-account showcase network & selected node account
  const showcaseNet = useResource<ShowcaseNetwork>("/network/showcase");
  const [networkAccountId, setNetworkAccountId] = useState<string | null>(null);
  const resolvedNetAccountId = networkAccountId ?? showcaseNet.data?.defaultFocusId ?? null;
  const networkAccount = useAccount(act === "network" ? resolvedNetAccountId : null);

  // Accounts & Sandbox presets
  const caseAId = cases.data?.caseA ?? null;
  const caseBId = cases.data?.caseB ?? null;
  const sandboxId = cases.data?.caseSandbox ?? null;
  const [selectedTarget, setSelectedTarget] = useState<string | null>(null);
  const activeSandboxId = selectedTarget ?? sandboxId;

  const accountA = useAccount(caseAId);
  const accountB = useAccount(caseBId);
  const sandboxBase = useAccount(act === "sandbox" ? activeSandboxId : null);
  const sandboxPresets = useResource<SandboxPresetsResponse>(
    act === "sandbox" && activeSandboxId
      ? "/sandbox/presets?account_id=" + encodeURIComponent(activeSandboxId)
      : null,
  );

  // Act 4 live simulation state
  const [simPending, setSimPending] = useState(false);
  const [simActivePreset, setSimActivePreset] = useState<string | null>(null);
  const [simResult, setSimResult] = useState<{ sim: Simulation; rows: SimTransaction[]; serial: number } | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [showShockToast, setShowShockToast] = useState(false);
  const serialRef = useRef(0);

  function switchAct(next: Act) {
    setAct(next);
    setAgentOpen(next === "network" || next === "sandbox");
  }

  // Keynote-style keyboard shortcuts: Left/Right arrows switch acts, A toggles AI, Esc exits theater
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (document.querySelector("dialog[open]")) return;
      if (e.key === "ArrowRight") {
        const idx = ACT_ORDER.indexOf(act);
        if (idx < ACT_ORDER.length - 1) switchAct(ACT_ORDER[idx + 1]);
      } else if (e.key === "ArrowLeft") {
        const idx = ACT_ORDER.indexOf(act);
        if (idx > 0) switchAct(ACT_ORDER[idx - 1]);
      } else if (e.key.toLowerCase() === "a" && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setAgentOpen((v) => !v);
      } else if (e.key === "Escape") {
        onExit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [act, onExit]);

  // Reset transient selections & stale drafts on context switches
  useEffect(() => {
    setCitedTxId(null);
    setAttachedNodes([]);
    setDraftSignal(null);
  }, [act, focusCase, activeSandboxId, simResult?.serial]);

  useEffect(() => {
    setSimResult(null);
    setSimActivePreset(null);
    setSimError(null);
    setShowShockToast(false);
  }, [activeSandboxId]);

  function handleAttachNode(node: AttachedGraphNode) {
    setAgentOpen(true);
    setAttachedNodes((prev) => {
      const exists = prev.some((n) => n.id === node.id);
      const next = exists ? prev.filter((n) => n.id !== node.id) : [...prev.slice(-2), node];
      if (!exists && next.length === 1) {
        setDraftSignal({
          serial: ++draftCounter.current,
          text: `请重点分析图谱中的 ${node.shortLabel}（${node.summary}）为什么被模型判定为当前风险等级，以及它与相连账户的资金关系。`,
          autoSend: false,
        });
      } else if (!exists && next.length > 1) {
        setDraftSignal({
          serial: ++draftCounter.current,
          text: `请对比我选中的这 ${next.length} 个图谱节点（${next.map((n) => n.shortLabel).join("、")}）的资金往来与风险差异。`,
          autoSend: false,
        });
      }
      return next;
    });
  }

  function handleSelectAccountNode(node: ShowcaseNetworkNode, attached: AttachedGraphNode) {
    setAgentOpen(true);
    setCitedTxId(null);
    setNetworkAccountId(node.id);
    setAttachedNodes([attached]);
    setDraftSignal({
      serial: ++draftCounter.current,
      text: `请结合流水数据，分析 ${attached.summary} 的核心风险特征与关联资金路径。`,
      autoSend: false,
    });
  }

  function handleAskNodeNow(node: ShowcaseNetworkNode, attached: AttachedGraphNode) {
    setAgentOpen(true);
    if (node.kind === "ACCOUNT") setNetworkAccountId(node.id);
    setAttachedNodes((prev) => (prev.some((n) => n.id === attached.id) ? prev : [...prev.slice(-2), attached]));
    setDraftSignal({
      serial: ++draftCounter.current,
      text: `请重点分析 ${attached.summary} 的资金往来特征、异常原因与核实建议。`,
      autoSend: true,
    });
  }

  async function launchAttack(presetId: string, rows: SimTransaction[]): Promise<void> {
    if (!activeSandboxId || simPending) return;
    setSimPending(true);
    setSimActivePreset(presetId);
    setSimError(null);
    setShowShockToast(false);
    try {
      const sim = await api<Simulation>("/sandbox/simulate", {
        method: "POST",
        body: JSON.stringify({ zhdh: activeSandboxId, transactions: rows }),
      });
      setSimResult({ sim, rows, serial: ++serialRef.current });
      if (sim.detail.riskLevel === "HIGH") setShowShockToast(true);
    } catch (err) {
      setSimError(err instanceof Error ? err.message : String(err));
    } finally {
      setSimPending(false);
    }
  }

  const activeDetail: AccountDetail | undefined =
    act === "sandbox"
      ? simResult?.sim.detail ?? sandboxBase.data
      : act === "network"
        ? networkAccount.data ?? accountA.data
        : focusCase === "caseA"
          ? accountA.data
          : accountB.data;
  const activeTransactions = act === "sandbox" ? simResult?.rows : undefined;

  const citedRecord = useMemo(
    () => (citedTxId && activeDetail ? activeDetail.transactions.find((t) => t.txId === citedTxId) ?? null : null),
    [citedTxId, activeDetail],
  );
  const citedPair = useMemo(() => {
    if (!citedRecord || !activeDetail) return null;
    return (
      activeDetail.equalPairEvidence.pairs.find(
        (p) => p.incoming.txId === citedRecord.txId || p.outgoing.txId === citedRecord.txId,
      ) ?? null
    );
  }, [citedRecord, activeDetail]);

  const sumA: CaseSummary | undefined = cases.data?.caseSummaries?.caseA;
  const sumB: CaseSummary | undefined = cases.data?.caseSummaries?.caseB;

  const compareRows = useMemo(() => {
    if (!sumA || !sumB) return [];
    return [
      {
        icon: Repeat,
        tone: "ink",
        label: "历史交易总笔数",
        note: `商户反而是涉诈的 ${(sumB.txCount / Math.max(1, sumA.txCount)).toFixed(1)} 倍`,
        aVal: `${digits.format(sumA.txCount)} 笔`,
        bVal: `${digits.format(sumB.txCount)} 笔`,
        aPct: Math.max(12, (sumA.txCount / Math.max(sumA.txCount, sumB.txCount)) * 100),
        bPct: Math.max(12, (sumB.txCount / Math.max(sumA.txCount, sumB.txCount)) * 100),
      },
      {
        icon: Timer,
        tone: "red",
        label: "10 分钟内原额转出",
        note: "钱刚到账就迅速转给陌生人",
        aVal: `${sumA.equalPairCount} 次`,
        bVal: `${sumB.equalPairCount} 次`,
        aPct: 100,
        bPct: sumB.equalPairCount === 0 ? 4 : Math.max(12, (sumB.equalPairCount / Math.max(1, sumA.equalPairCount)) * 100),
      },
      {
        icon: Wallet,
        tone: "green",
        label: "账户余额中位数",
        note: "涉诈卡几乎不留钱，商户留周转金",
        aVal: `¥${digits.format(sumA.balMedian)}`,
        bVal: `¥${digits.format(sumB.balMedian)}`,
        aPct: Math.max(5, (sumA.balMedian / Math.max(sumA.balMedian, sumB.balMedian, 1)) * 100),
        bPct: Math.max(12, (sumB.balMedian / Math.max(sumA.balMedian, sumB.balMedian, 1)) * 100),
      },
    ];
  }, [sumA, sumB]);

  const simDeltas = useMemo(() => {
    if (!simResult?.sim.shapDeltas) return [];
    return [...simResult.sim.shapDeltas]
      .filter((d) => d.deltaShap > 0.01)
      .sort((a, b) => b.deltaShap - a.deltaShap)
      .slice(0, 3);
  }, [simResult]);
  const maxSimDelta = Math.max(0.1, ...simDeltas.map((d) => d.deltaShap));

  const presetIcons = [Moon, Flame, GitMerge];

  return (
    <div className="sc-theater" aria-label="SmartShield 全屏路演剧场">
      {showShockToast && simResult && (
        <div className="sc-toast" role="alert">
          <ShieldAlert size={20} />
          <div>
            <strong>触发高风险预警！风险分飙升至 {probability(simResult.sim.newScore)}</strong>
            <span>
              模型在 {simResult.sim.computeMs.toFixed(1)}ms 内识别异常 · 右侧 AI 助手已同步本次模拟结果
            </span>
          </div>
          <button type="button" className="ac-icon" aria-label="关闭提醒" onClick={() => setShowShockToast(false)}>
            <X size={15} />
          </button>
        </div>
      )}

      {/* Minimal Floating Theater Topbar (Zero SaaS clutter) */}
      <header className="sc-top">
        <div className="sc-top-left">
          <div className="sc-brand">
            <span className="sc-shield">
              <ShieldCheck size={17} strokeWidth={2.4} />
            </span>
            <strong>SmartShield 智盾</strong>
          </div>
          <button type="button" className="sc-exit-btn" onClick={onExit}>
            <ArrowLeft size={14} />
            退出全屏
          </button>
        </div>

        <nav className="sc-nav-pills" role="tablist" aria-label="路演四幕切换">
          <button
            type="button"
            role="tab"
            aria-selected={act === "intro"}
            className={act === "intro" ? "is-active" : ""}
            onClick={() => switchAct("intro")}
          >
            01 什么是流水反诈
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={act === "compare"}
            className={act === "compare" ? "is-active" : ""}
            onClick={() => switchAct("compare")}
          >
            02 真假对比
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={act === "network"}
            className={act === "network" ? "is-active" : ""}
            onClick={() => switchAct("network")}
          >
            03 关系图谱与 AI
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={act === "sandbox"}
            className={act === "sandbox" ? "is-active" : ""}
            onClick={() => switchAct("sandbox")}
          >
            04 现场模拟测试
          </button>
        </nav>

        <div className="sc-top-right">
          <button
            type="button"
            className={"sc-agent-toggle" + (agentOpen ? " is-on" : "")}
            aria-pressed={agentOpen}
            onClick={() => setAgentOpen((v) => !v)}
          >
            <i aria-hidden="true" />
            {agentOpen ? (
              <>
                <PanelRightClose size={15} />
                收起 AI 助手
              </>
            ) : (
              <>
                <PanelRightOpen size={15} />
                呼出 AI 助手
              </>
            )}
          </button>
        </div>
      </header>

      {/* Main Theater Body: 100% Full-Width OR 50/50 Split */}
      <main className={"sc-main" + (agentOpen ? " is-split" : " is-full")}>
        <div className="sc-stage">
          {/* ACT 1: Background & Mechanism (100% full width by default) */}
          {act === "intro" && <ConceptStage onNext={(target) => switchAct(target)} />}

          {/* ACT 2: Giant Fraud vs Normal Merchant Poster + Live ROI Bar */}
          {act === "compare" && (
            <div className="sc-act-full" key="act-compare">
              <div className="sc-hero-head is-compact">
                <h1>为什么传统规则会误冻好人，而智盾不会？</h1>
                <span className="sc-sub-tag">DCIC 2023 真实竞赛数据双案例对比</span>
              </div>

              <div className="sc-vs-grid">
                <button
                  type="button"
                  className={"sc-poster-card is-fraud" + (focusCase === "caseA" ? " is-picked" : "")}
                  onClick={() => setFocusCase("caseA")}
                >
                  <div className="sc-poster-left">
                    <span className="sc-poster-emblem is-red">
                      <ShieldAlert size={30} />
                    </span>
                    <div>
                      <span className="sc-role-pill is-red">案例 A · 涉诈中转账户</span>
                      <h2>高危拦截</h2>
                      <code className="mono">{caseAId ?? "读取中…"}</code>
                    </div>
                  </div>
                  <div className="sc-poster-score is-red">
                    <TweenScore value={sumA?.riskScore ?? 0.974} />
                    <small>分</small>
                  </div>
                </button>

                <div className="sc-vs-circle" aria-hidden="true">
                  VS
                </div>

                <button
                  type="button"
                  className={"sc-poster-card is-safe" + (focusCase === "caseB" ? " is-picked" : "")}
                  onClick={() => setFocusCase("caseB")}
                >
                  <div className="sc-poster-left">
                    <span className="sc-poster-emblem is-green">
                      <Store size={30} />
                    </span>
                    <div>
                      <span className="sc-role-pill is-green">案例 B · 正常高频小商户</span>
                      <h2>正常放行 · 零误伤</h2>
                      <code className="mono">{caseBId ?? "读取中…"}</code>
                    </div>
                  </div>
                  <div className="sc-poster-score is-green">
                    <TweenScore value={sumB?.riskScore ?? 0.113} />
                    <small>分</small>
                  </div>
                </button>
              </div>

              <section className="panel sc-compare-board" aria-label="三项核心数据反差对比">
                {compareRows.length ? (
                  compareRows.map((row, idx) => {
                    const Icon = row.icon;
                    return (
                      <div className="sc-cmp-row" key={row.label} style={{ animationDelay: `${idx * 70}ms` }}>
                        <div className="sc-cmp-side is-left">
                          <b className="mono is-red">{row.aVal}</b>
                          <div className="sc-cmp-track is-left">
                            <span className="is-red" style={{ width: `${row.aPct}%`, animationDelay: `${idx * 90}ms` }} />
                          </div>
                        </div>
                        <div className="sc-cmp-center">
                          <span className={"sc-cmp-ico is-" + row.tone}>
                            <Icon size={20} />
                          </span>
                          <div>
                            <strong>{row.label}</strong>
                            <small>{row.note}</small>
                          </div>
                        </div>
                        <div className="sc-cmp-side is-right">
                          <div className="sc-cmp-track is-right">
                            <span className="is-green" style={{ width: `${row.bPct}%`, animationDelay: `${idx * 90}ms` }} />
                          </div>
                          <b className="mono is-green">{row.bVal}</b>
                        </div>
                      </div>
                    );
                  })
                ) : (
                  <Loading label="正在读取真实案例对比数据…" />
                )}
              </section>

              <section className="panel sc-roi-dock" aria-label="测试集拦截效果与阈值滑块">
                <div className="sc-roi-metrics">
                  <div>
                    <small>360 个独立测试账户实测</small>
                    <strong className="mono is-green">
                      拦截 ¥{roi ? decimal.format(roi.interceptedAmount / 10000) : "1,600.4"}万
                    </strong>
                  </div>
                  <div>
                    <small>误报正常账户</small>
                    <strong className={"mono " + (roi && roi.fp >= 15 ? "is-red" : "is-amber")}>
                      仅 {roi ? roi.fp : 5} 户
                    </strong>
                  </div>
                  <div>
                    <small>拦截精确率</small>
                    <strong className="mono">{roi ? (roi.precision * 100).toFixed(1) + "%" : "91.9%"}</strong>
                  </div>
                </div>

                <div className="sc-roi-controls">
                  <input
                    aria-label="路演快速阈值滑块"
                    type="range"
                    className="risk-slider"
                    min="0.10"
                    max="0.90"
                    step="0.01"
                    value={threshold}
                    onChange={(e) => setThreshold(Number(e.target.value))}
                    style={{
                      background: `linear-gradient(to right, var(--ink) ${((threshold - 0.1) / 0.8) * 100}%, var(--line) 0)`,
                    }}
                  />
                  <div className="sc-tau-readout">
                    <small>拦截阈值</small>
                    <strong className="mono">{threshold.toFixed(2)}</strong>
                  </div>
                  <button type="button" className="sc-next-inline" onClick={() => switchAct("network")}>
                    进入关系图谱 <ArrowRight size={16} />
                  </button>
                </div>
              </section>
            </div>
          )}

          {/* ACT 3: Real Multi-Account Force-Directed Knowledge Graph -> Hover Particles + Click Node to Chat */}
          {act === "network" && (
            <div className="sc-act-split" key="act-network">
              {showcaseNet.data ? (
                <ForceKnowledgeGraph
                  network={showcaseNet.data}
                  activeAccountId={resolvedNetAccountId}
                  attachedIds={attachedNodes.map((n) => n.id)}
                  onSelectAccountNode={handleSelectAccountNode}
                  onAttachNode={handleAttachNode}
                  onAskNodeNow={handleAskNodeNow}
                  onDeepDive={(id) => onDeepDive("investigation", id)}
                />
              ) : (
                <section className="panel sc-graph-stage">
                  <Loading label="正在构建多账户资金关系图谱…" />
                </section>
              )}
            </div>
          )}

          {/* ACT 4: Live Adversarial Sandbox Climax */}
          {act === "sandbox" && (
            <div className="sc-act-split" key="act-sandbox">
              <section
                className={
                  "panel sc-reactor risk-" +
                  (simResult ? simResult.sim.detail.riskLevel : "LOW") +
                  (simResult?.sim.detail.riskLevel === "HIGH" ? " is-breach" : "")
                }
                aria-label="实时风险变化对比"
              >
                <div className="sc-reactor-head">
                  <div className="sc-reactor-title">
                    <span className="sc-live-dot" />
                    <strong>正常账户突然出现异常快转 · 实时重算</strong>
                  </div>
                  {cases.data?.sandboxTargets && cases.data.sandboxTargets.length > 1 ? (
                    <select
                      aria-label="切换测试账户"
                      className="sc-target-select"
                      value={activeSandboxId ?? ""}
                      onChange={(e) => setSelectedTarget(e.target.value)}
                    >
                      {cases.data.sandboxTargets.map((t) => (
                        <option key={t.accountId} value={t.accountId}>
                          测试户 {t.accountId.slice(-6)}（{probability(t.baselineScore)} → {probability(t.projectedScore)}）
                        </option>
                      ))}
                    </select>
                  ) : (
                    sandboxBase.data && <RiskBadge level={sandboxBase.data.riskLevel} />
                  )}
                </div>

                <div className="sc-reactor-stage">
                  <div className="sc-reactor-col">
                    <div
                      className="sc-big-ring is-safe"
                      style={{
                        background: `conic-gradient(var(--good) ${Math.round(360 * (simResult?.sim.oldScore ?? sandboxBase.data?.riskScore ?? 0.12))}deg, var(--line) 0deg)`,
                      }}
                    >
                      <div>
                        <strong className="mono">
                          {probability(simResult?.sim.oldScore ?? sandboxBase.data?.riskScore ?? 0.12)}
                        </strong>
                      </div>
                    </div>
                    <span>模拟前 · 正常账户</span>
                  </div>

                  <div className="sc-reactor-mid">
                    {simResult ? (
                      <>
                        <span className="sc-surge-pill">
                          <Zap size={15} />
                          +{((simResult.sim.newScore - simResult.sim.oldScore) * 100).toFixed(1)}% ·{" "}
                          {simResult.sim.computeMs.toFixed(1)}ms 识别
                        </span>
                        <div className="sc-reactor-arrow" aria-hidden="true" />
                      </>
                    ) : (
                      <>
                        <span className="sc-idle-pill">点击下方任一模拟方案</span>
                        <div className="sc-reactor-arrow is-idle" aria-hidden="true" />
                      </>
                    )}
                  </div>

                  <div className="sc-reactor-col">
                    <div
                      className={
                        "sc-big-ring " +
                        (simResult
                          ? simResult.sim.detail.riskLevel === "HIGH"
                            ? "is-danger has-shockwave"
                            : "is-amber"
                          : "is-idle")
                      }
                      style={
                        simResult
                          ? {
                              background: `conic-gradient(var(--risk) ${Math.round(360 * simResult.sim.newScore)}deg, var(--line) 0deg)`,
                            }
                          : undefined
                      }
                    >
                      <div>
                        {simResult ? (
                          <strong>
                            <TweenScore value={simResult.sim.newScore} suffix="%" />
                          </strong>
                        ) : (
                          <strong className="mono">?</strong>
                        )}
                      </div>
                    </div>
                    <span>
                      {simResult ? `模拟后 · ${riskNames[simResult.sim.detail.riskLevel]}拦截` : "等待模拟"}
                    </span>
                  </div>
                </div>
              </section>

              {/* 3 Tactile Icon Scenario Buttons */}
              <div className="sc-scenario-grid" aria-label="一键模拟异常转账方案">
                {sandboxPresets.data ? (
                  sandboxPresets.data.presets.map((preset, idx) => {
                    const Icon = presetIcons[idx % presetIcons.length];
                    const recommended = preset.id === "sweep_and_mule";
                    const running = simPending && simActivePreset === preset.id;
                    const done = !simPending && simActivePreset === preset.id && simResult != null;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        disabled={simPending}
                        className={
                          "sc-attack-btn" +
                          (recommended ? " is-recommended" : "") +
                          (done ? " is-active" : "")
                        }
                        onClick={() => void launchAttack(preset.id, preset.transactions)}
                      >
                        {recommended && <em className="sc-rec-badge">推荐</em>}
                        <span className="sc-attack-ico">
                          {running ? <LoaderCircle size={20} className="ac-spin" /> : <Icon size={20} />}
                        </span>
                        <div className="sc-attack-txt">
                          <small className="mono">0{idx + 1}</small>
                          <strong>{preset.name}</strong>
                        </div>
                        <Play size={14} className="sc-attack-play" />
                      </button>
                    );
                  })
                ) : (
                  <Loading label="正在加载模拟方案…" />
                )}
              </div>
              {simError && <p className="ac-error">{simError}</p>}

              {/* Top-3 Risk Drivers Card */}
              <section className="panel sc-causes-card" aria-label="推高风险的 3 大主因">
                <div className="sc-causes-head">
                  <h3>{simResult ? "推高风险的 3 大主因" : "模拟机制说明"}</h3>
                  <button
                    type="button"
                    className="sc-ghost-link"
                    onClick={() => onDeepDive("sandbox", activeSandboxId ?? undefined)}
                  >
                    自定义每笔金额 <ArrowUpRight size={14} />
                  </button>
                </div>

                {simResult && simDeltas.length > 0 ? (
                  <div className="sc-causes-list">
                    {simDeltas.map((d, idx) => (
                      <div className="sc-cause-row" key={d.featureKey}>
                        <strong>{d.displayName}</strong>
                        <div className="sc-cause-track">
                          <span
                            style={{
                              width: `${Math.max(12, (d.deltaShap / maxSimDelta) * 100)}%`,
                              animationDelay: `${idx * 70}ms`,
                            }}
                          />
                        </div>
                        <b className="mono">+{d.deltaShap.toFixed(2)}</b>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="sc-causes-empty">
                    <MessageSquareText size={18} />
                    <span>点击上方任意方案后，后端 LightGBM 实时重算全部 27 项特征，并在此亮出推高风险的 3 大主因。</span>
                  </div>
                )}
              </section>
            </div>
          )}

          {/* Floating Evidence Spotlight when clicking any [[TX_xxx]] inside Right-Half Agent */}
          {citedRecord && (
            <EvidenceSpotlight record={citedRecord} pair={citedPair} onClose={() => setCitedTxId(null)} />
          )}
        </div>

        {/* Right Half (50%): Projector-Scale AI Assistant Studio */}
        {agentOpen && (
          <div className="sc-agent-theater">
            {activeDetail ? (
              <EvidenceReport
                detail={activeDetail}
                transactions={activeTransactions}
                onCite={(txId) => setCitedTxId(txId)}
                activeTxId={citedTxId}
                allowActions={false}
                attachedNodes={attachedNodes}
                onRemoveNode={(id) => setAttachedNodes((prev) => prev.filter((n) => n.id !== id))}
                onClearNodes={() => setAttachedNodes([])}
                draftSignal={draftSignal}
              />
            ) : (
              <div className="panel sc-agent-loading">
                <Loading label="正在载入反诈研判助手…" />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
