import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  ArrowDown,
  ArrowRight,
  CalendarDays,
  ChevronDown,
  FlaskConical,
  Layers,
  LoaderCircle,
  Play,
  Plus,
  Search,
  ShieldAlert,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import { api } from "../lib/api";
import { parseTransactionAmount } from "../lib/transactionAmount";
import type {
  AccountDetail,
  AccountPage,
  SandboxPresetsResponse,
  SandboxTarget,
  ShapDelta,
  SimTransaction,
  Simulation,
} from "../types/api";
import { Evidence } from "./Evidence";
import {
  Failure,
  Loading,
  money,
  Pager,
  probability,
  RiskBadge,
  riskNames,
  useAccount,
  useCases,
  useResource,
} from "./account-ui";
import "./investigation.css";
import "./sandbox.css";

interface Draft {
  key: number;
  time: string;
  direction: "IN" | "OUT";
  amount: string;
  peer: string;
}

interface Result {
  value: Simulation;
  httpMs: number;
  rows: SimTransaction[];
  serial: number;
}

const SHORT_WINDOW_KEYS = new Set([
  "last_24h_tx_cnt",
  "last_24h_night_ratio",
  "last_24h_equal_10m_cnt",
  "last_10_tx_bal_median",
  "last_10_tx_in_out_ratio",
]);

const fallbackEqualTemplate: SimTransaction[] = [
  { time: "03:10:00", direction: "IN", amount: 5000, counterpartyId: "SIM-IN-01" },
  { time: "03:10:57", direction: "OUT", amount: 5000, counterpartyId: "SIM-OUT-01" },
  { time: "03:11:00", direction: "IN", amount: 5000, counterpartyId: "SIM-IN-02" },
  { time: "03:12:00", direction: "OUT", amount: 5000, counterpartyId: "SIM-OUT-02" },
];

const fallbackBurstTemplate: SimTransaction[] = [
  { time: "02:15:00", direction: "IN", amount: 10000, counterpartyId: "SIM-COL-01" },
  { time: "02:18:00", direction: "OUT", amount: 5000, counterpartyId: "SIM-DIS-01" },
  { time: "02:20:00", direction: "OUT", amount: 5000, counterpartyId: "SIM-DIS-02" },
  { time: "03:05:00", direction: "IN", amount: 8000, counterpartyId: "SIM-COL-02" },
  { time: "03:08:00", direction: "OUT", amount: 8000, counterpartyId: "SIM-DIS-03" },
];

/** Show the computed change with a reduced-motion-aware animation to the exact score. */
function AnimatedScore({ from, to }: { from: number; to: number }) {
  const [value, setValue] = useState(from);
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || from === to) {
      setValue(to);
      return;
    }
    const started = performance.now();
    let frame = 0;
    function advance(now: number): void {
      const progress = Math.min(1, (now - started) / 650);
      setValue(from + (to - from) * (1 - (1 - progress) ** 3));
      if (progress < 1) frame = requestAnimationFrame(advance);
    }
    frame = requestAnimationFrame(advance);
    return () => cancelAnimationFrame(frame);
  }, [from, to]);
  return (
    <strong className="mono" aria-label={"模拟后风险概率 " + probability(to)}>
      {probability(value)}
    </strong>
  );
}

/** Select a low-risk account from verified high-impact targets or full remote search. */
function AccountPicker({
  selected,
  targets,
  onChoose,
}: {
  selected: string | null;
  targets?: SandboxTarget[];
  onChoose: (id: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const size = 6;
  const params = new URLSearchParams({
    risk_level: "LOW",
    page: String(page),
    page_size: String(size),
    q: search.trim(),
  });
  const matches = useResource<AccountPage>(open ? "/accounts?" + params : null);

  return (
    <div className="sb-picker">
      <button
        type="button"
        className="btn"
        aria-expanded={open}
        onClick={() => setOpen((previous) => !previous)}
      >
        {open ? "收起账户列表" : "选择低风险账户"}
        <ChevronDown size={14} />
      </button>
      {open && (
        <section className="sb-picker-menu" aria-label="可选低风险账户">
          <label className="ac-search">
            <Search size={15} />
            <input
              type="search"
              autoFocus
              placeholder="按账户 ID 搜索"
              aria-label="搜索低风险账户"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </label>

          {!search.trim() && targets && targets.length > 0 && (
            <div>
              <div className="sb-picker-section">推荐验证靶子户（模型实测显著跃升）</div>
              {targets.slice(0, 4).map((t) => (
                <button
                  type="button"
                  className="sb-option"
                  key={"target-" + t.accountId}
                  aria-pressed={t.accountId === selected}
                  onClick={() => {
                    onChoose(t.accountId);
                    setOpen(false);
                  }}
                >
                  <span className="mono">{t.accountId}</span>
                  <span className="mono">
                    {probability(t.baselineScore)} →{" "}
                    <b className="sb-option-proj">{probability(t.projectedScore)}</b>
                  </span>
                </button>
              ))}
            </div>
          )}

          <div className="sb-picker-section">全部低风险账户</div>
          {matches.isPending && <Loading label="读取低风险账户…" />}
          {matches.error && <Failure error={matches.error} retry={matches.refetch} />}
          {matches.data && (
            <>
              <div>
                {matches.data.items.map((account) => (
                  <button
                    type="button"
                    className="sb-option"
                    key={account.accountId}
                    aria-pressed={account.accountId === selected}
                    onClick={() => {
                      onChoose(account.accountId);
                      setOpen(false);
                    }}
                  >
                    <span className="mono">{account.accountId}</span>
                    <span>
                      {account.split === "VAL" ? "验证集" : "测试集"} · {probability(account.riskScore)}
                    </span>
                  </button>
                ))}
              </div>
              {matches.data.total === 0 && <p className="ac-empty">没有匹配的低风险账户。</p>}
              <Pager page={page} size={size} total={matches.data.total} onChange={setPage} />
            </>
          )}
        </section>
      )}
    </div>
  );
}

/** Compute the presentation date with the same final-transaction anchor used by the service. */
function anchorDate(detail: AccountDetail): string | null {
  const last = detail.transactions.reduce((latest, tx) => (tx.date > latest ? tx.date : latest), "");
  if (!last) return null;
  const date = new Date(last + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

/** Compute the closing balance of the latest historical record. */
function latestBalance(detail: AccountDetail): number | null {
  if (!detail.transactions.length) return null;
  let last = detail.transactions[0];
  for (const tx of detail.transactions) {
    if (tx.date > last.date || (tx.date === last.date && tx.time >= last.time)) last = tx;
  }
  return last.balanceAfter;
}

/** Derive real SHAP deltas from backend payload or by comparing baseline and recomputed Top-8 features. */
function deriveDeltas(base: AccountDetail, sim: Simulation): ShapDelta[] {
  if (sim.shapDeltas && sim.shapDeltas.length > 0) {
    return [...sim.shapDeltas]
      .filter((d) => d.deltaShap > 0.005)
      .sort((a, b) => b.deltaShap - a.deltaShap)
      .slice(0, 5);
  }
  const oldMap = new Map(base.shapFeatures.map((f) => [f.featureKey, f]));
  const items: ShapDelta[] = [];
  for (const feat of sim.detail.shapFeatures) {
    const prev = oldMap.get(feat.featureKey);
    const oldShap = prev ? prev.shapValue : 0;
    const delta = feat.shapValue - oldShap;
    if (delta > 0.01) {
      items.push({
        featureKey: feat.featureKey,
        displayName: feat.displayName,
        oldRawValue: prev?.rawValue ?? "—",
        newRawValue: feat.rawValue,
        oldShap,
        newShap: feat.shapValue,
        deltaShap: delta,
        isShortWindow: SHORT_WINDOW_KEYS.has(feat.featureKey),
      });
    }
  }
  return items.sort((a, b) => b.deltaShap - a.deltaShap).slice(0, 4);
}

/** Edit temporary rows, run the real model, and showcase the surge side-by-side above the fold. */
function ScenarioEditor({ base, highPreset }: { base: AccountDetail; highPreset?: SimTransaction[] }) {
  const presetsQuery = useResource<SandboxPresetsResponse>(
    "/sandbox/presets?account_id=" + encodeURIComponent(base.accountId),
  );
  const date = presetsQuery.data?.anchorDate ?? anchorDate(base);
  const nextKey = useRef(1);
  const submission = useRef(0);
  const request = useRef<AbortController | null>(null);
  const evidenceRef = useRef<HTMLHeadingElement | null>(null);

  const [rows, setRows] = useState<Draft[]>([
    { key: 0, time: "03:10:00", direction: "IN", amount: "", peer: "" },
  ]);
  const [activePreset, setActivePreset] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const [alert, setAlert] = useState(false);

  useEffect(() => () => request.current?.abort(), []);

  function change(next: Draft[], preset: string | null = null): void {
    setRows(next);
    setActivePreset(preset);
    setResult(null);
    setError(null);
    setAlert(false);
  }

  function applyTransactions(id: string, list: SimTransaction[]): void {
    change(
      list.map((row) => ({
        key: nextKey.current++,
        time: row.time,
        direction: row.direction,
        amount: String(row.amount),
        peer: row.counterpartyId,
      })),
      id,
    );
  }

  function edit(key: number, values: Partial<Omit<Draft, "key">>): void {
    change(rows.map((row) => (row.key === key ? { ...row, ...values } : row)), null);
  }

  async function run(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    if (!date || pending || rows.length < 1 || rows.length > 5) return;
    const transactions: SimTransaction[] = [];
    for (const [index, row] of rows.entries()) {
      const amount = parseTransactionAmount(row.amount);
      if (amount === null) {
        setError(
          new Error(
            `第 ${index + 1} 笔金额无法精确提交。请输入可精确到分的正数（例如 10.10），或减小过大的金额。`,
          ),
        );
        return;
      }
      const counterpartyId = row.peer.trim();
      if (!counterpartyId) {
        setError(new Error(`请输入第 ${index + 1} 笔的对手账号。`));
        return;
      }
      transactions.push({
        time: row.time.length === 5 ? row.time + ":00" : row.time,
        amount,
        direction: row.direction,
        counterpartyId,
      });
    }
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setPending(true);
    setError(null);
    setAlert(false);
    const started = performance.now();
    try {
      const value = await api<Simulation>("/sandbox/simulate", {
        method: "POST",
        body: JSON.stringify({ zhdh: base.accountId, transactions }),
        signal: controller.signal,
      });
      if (!controller.signal.aborted) {
        setResult({
          value,
          httpMs: performance.now() - started,
          rows: transactions,
          serial: ++submission.current,
        });
        setAlert(value.detail.riskLevel === "HIGH");
      }
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause : new Error(String(cause)));
    } finally {
      if (!controller.signal.aborted) setPending(false);
    }
  }

  // Merge dynamic backend presets with stable classroom labels for automated acceptance tests.
  const backendPresets = presetsQuery.data?.presets;
  const equalPreset = backendPresets?.find((p) => p.id === "night_equal_pairs");
  const sweepPreset = backendPresets?.find((p) => p.id === "sweep_and_mule");
  const burstPreset = backendPresets?.find((p) => p.id === "burst_round_split");
  const effectiveSweepRows = sweepPreset?.transactions ?? highPreset;

  const comparison = result?.value;
  const changePoints = comparison ? 100 * (comparison.newScore - comparison.oldScore) : 0;
  const deltas = useMemo(() => (comparison ? deriveDeltas(base, comparison) : []), [base, comparison]);
  const maxDelta = Math.max(0.1, ...deltas.map((d) => Math.abs(d.deltaShap)));

  const injectedIn = result?.rows.filter((r) => r.direction === "IN") ?? [];
  const injectedOut = result?.rows.filter((r) => r.direction === "OUT") ?? [];
  const postBalance = comparison ? latestBalance(comparison.detail) : latestBalance(base);

  return (
    <>
      {alert && result && (
        <div className="sb-alert" role="alert">
          <ShieldAlert size={19} />
          <div className="sb-alert-body">
            <strong>高危预警触发</strong>
            <span>模拟后达到高风险 · {probability(result.value.newScore)}（突破 65% 阈值）</span>
          </div>
          <button
            type="button"
            aria-label="关闭高风险提醒"
            className="ac-icon"
            onClick={() => setAlert(false)}
          >
            <X size={15} />
          </button>
        </div>
      )}

      <div className="sb-stage">
        {/* Left: Attack Transaction Composer */}
        <form className="panel sb-form" onSubmit={(event) => void run(event)}>
          <div className="ac-cardhead">
            <div>
              <Layers size={16} />
              <h2>模拟黑产流水注入台</h2>
            </div>
            <small style={{ whiteSpace: "nowrap" }}>
              <CalendarDays size={12} style={{ verticalAlign: "-2px", marginRight: 4 }} />
              {date ?? "无历史"} · {rows.length}/5 笔
            </small>
          </div>

          <fieldset disabled={pending}>
            <div className="sb-presets" role="group" aria-label="攻击剧本预设">
              <button
                type="button"
                className={"sb-preset-card" + (activePreset === "equal" ? " is-active" : "")}
                onClick={() => applyTransactions("equal", equalPreset?.transactions ?? fallbackEqualTemplate)}
              >
                <span className="sb-preset-num">01</span>
                <strong>填充凌晨等额模板</strong>
                <small>{equalPreset?.description ?? "4 笔 · 凌晨 5,000 元等额快转"}</small>
              </button>

              {effectiveSweepRows && (
                <button
                  type="button"
                  className={
                    "sb-preset-card is-recommended" + (activePreset === "sweep" ? " is-active" : "")
                  }
                  onClick={() => applyTransactions("sweep", effectiveSweepRows)}
                >
                  <span className="sb-preset-num">02 · 推荐</span>
                  <strong>填充期末余额转出场景</strong>
                  <small>{sweepPreset?.description ?? "5 笔 · 清底余额 + 凌晨跑分"}</small>
                </button>
              )}

              <button
                type="button"
                className={"sb-preset-card" + (activePreset === "burst" ? " is-active" : "")}
                onClick={() => applyTransactions("burst", burstPreset?.transactions ?? fallbackBurstTemplate)}
              >
                <span className="sb-preset-num">{effectiveSweepRows ? "03" : "02"}</span>
                <strong>{burstPreset?.name ?? "整数分散归集演练"}</strong>
                <small>{burstPreset?.description ?? "5 笔 · 凌晨大额多对手分发"}</small>
              </button>
            </div>

            <div className="sb-rows">
              {rows.map((row, index) => (
                <div className="sb-row" key={row.key}>
                  <label>
                    交易时间
                    <input
                      type="time"
                      step="1"
                      required
                      aria-label={"第 " + (index + 1) + " 笔交易时间"}
                      value={row.time}
                      onChange={(e) => edit(row.key, { time: e.target.value })}
                    />
                  </label>
                  <label>
                    方向
                    <select
                      aria-label={"第 " + (index + 1) + " 笔方向"}
                      value={row.direction}
                      onChange={(e) => edit(row.key, { direction: e.target.value as Draft["direction"] })}
                    >
                      <option value="IN">转入</option>
                      <option value="OUT">转出</option>
                    </select>
                  </label>
                  <label>
                    交易金额（元）
                    <input
                      type="text"
                      inputMode="decimal"
                      required
                      placeholder="0.00"
                      aria-label={"第 " + (index + 1) + " 笔金额"}
                      value={row.amount}
                      onChange={(e) => edit(row.key, { amount: e.target.value })}
                    />
                  </label>
                  <label>
                    对手账号
                    <input
                      type="text"
                      maxLength={128}
                      placeholder="输入对手 ID"
                      required
                      aria-label={"第 " + (index + 1) + " 笔对手账号"}
                      value={row.peer}
                      onChange={(e) => edit(row.key, { peer: e.target.value })}
                    />
                  </label>
                  <button
                    type="button"
                    className="ac-icon sb-remove"
                    aria-label={"移除第 " + (index + 1) + " 笔"}
                    disabled={rows.length <= 1}
                    onClick={() => change(rows.filter((item) => item.key !== row.key))}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            <div className="sb-form-footer">
              <button
                type="button"
                className="ac-link"
                disabled={rows.length >= 5}
                onClick={() =>
                  change([
                    ...rows,
                    { key: nextKey.current++, time: "03:10:00", direction: "IN", amount: "", peer: "" },
                  ])
                }
              >
                <Plus size={15} />
                添加一笔（{rows.length}/5）
              </button>
              <button type="submit" className="btn primary sb-submit" disabled={!date || pending}>
                {pending ? <LoaderCircle size={15} className="ac-spin" /> : <Play size={14} />}
                {pending ? "正在重算…" : "实时重算"}
              </button>
            </div>
          </fieldset>
          {error && <Failure error={error} />}
        </form>

        {/* Right: Live Model Impact & Risk Surge Telemetry */}
        <div className="sb-telemetry">
          <section
            className={"panel sb-result risk-" + (comparison ? comparison.detail.riskLevel : "LOW")}
            aria-label="模拟结果"
          >
            <div className="ac-cardhead">
              <div>
                <TrendingUp size={16} />
                <h2>实时模型重算与风险跃迁</h2>
              </div>
              {comparison ? (
                <small>
                  核心重算 {comparison.computeMs.toFixed(1)} ms · 请求 {result!.httpMs.toFixed(1)} ms
                </small>
              ) : (
                <small>LightGBM + TreeSHAP 实时推理</small>
              )}
            </div>

            <div className="sb-surge-body">
              <div className="sb-ring-col">
                <div
                  className="sb-ring ring-low"
                  style={{
                    background: `conic-gradient(var(--good) ${Math.round(360 * (comparison?.oldScore ?? base.riskScore))}deg, var(--line) 0deg)`,
                  }}
                >
                  <div>
                    <strong className="mono">{probability(comparison?.oldScore ?? base.riskScore)}</strong>
                  </div>
                </div>
                <span className="sb-ring-label">注入前 · {riskNames[base.riskLevel]}</span>
              </div>

              <div className="sb-surge-bridge">
                {comparison ? (
                  <>
                    <span className="sb-delta-points mono">
                      {changePoints > 0 ? "+" : ""}
                      {changePoints.toFixed(2)} 个百分点
                    </span>
                    <div className="sb-bridge-arrow" aria-hidden="true">
                      <span />
                      <ArrowRight size={18} />
                    </div>
                    <div className="sb-transition-pill">
                      <RiskBadge level={comparison.detail.riskLevel} />
                    </div>
                  </>
                ) : (
                  <>
                    <span className="sb-wait-label">选择左侧剧本并点击「实时重算」</span>
                    <div className="sb-bridge-arrow is-idle" aria-hidden="true">
                      <span />
                      <ArrowRight size={18} />
                    </div>
                  </>
                )}
              </div>

              <div className="sb-ring-col">
                <div
                  className={"sb-ring " + (comparison ? "ring-post" : "ring-idle")}
                  style={
                    comparison
                      ? {
                          background: `conic-gradient(var(--risk) ${Math.round(360 * comparison.newScore)}deg, var(--line) 0deg)`,
                        }
                      : undefined
                  }
                >
                  <div>
                    {comparison ? (
                      <AnimatedScore key={result!.serial} from={comparison.oldScore} to={comparison.newScore} />
                    ) : (
                      <strong className="mono">—</strong>
                    )}
                  </div>
                </div>
                <span className="sb-ring-label">
                  {comparison ? `重算后 · ${riskNames[comparison.detail.riskLevel]}` : "等待实时重算"}
                </span>
              </div>
            </div>

            <div className="sb-surge-foot">
              真实 LightGBM + TreeSHAP 推理 · 仅在内存副本重算，原账户历史流水不受污染
            </div>
          </section>

          <section className="panel sb-deltas" aria-label="短窗口 SHAP 贡献变化">
            <div className="ac-cardhead">
              <div>
                <FlaskConical size={16} />
                <h2>短窗口 SHAP 贡献飙升榜</h2>
              </div>
              <small>抗历史稀释机制验证</small>
            </div>
            {comparison && deltas.length > 0 ? (
              <div className="sb-delta-list">
                {deltas.map((item) => (
                  <div className="sb-delta-row" key={item.featureKey}>
                    <div className="sb-delta-name" title={`${item.displayName}：${item.oldRawValue} → ${item.newRawValue}`}>
                      <span>{item.displayName}</span>
                      {item.isShortWindow && <em className="sb-sw-badge">短窗口</em>}
                    </div>
                    <div className="sb-delta-track" aria-hidden="true">
                      <span style={{ width: `${Math.min(100, (Math.abs(item.deltaShap) / maxDelta) * 100)}%` }} />
                    </div>
                    <strong className="mono">+{item.deltaShap.toFixed(2)} ↑</strong>
                  </div>
                ))}
              </div>
            ) : (
              <p className="sb-delta-empty">
                完成一次实时重算后，此处展示推高风险分幅度最大的核心特征（含近 24 小时 / 末 10 笔短窗口特征）。
              </p>
            )}
          </section>

          {result && (
            <section className="panel sb-sim-preview" aria-label="注入链路速览">
              <div className="ac-cardhead">
                <div>
                  <h2>注入后 1-hop 新增异常链路</h2>
                </div>
                <small>{result.rows.length} 笔模拟注入</small>
              </div>
              <div className="sb-mini-flow">
                <div className="sb-mini-col">
                  {injectedIn.length ? (
                    injectedIn.map((tx, i) => (
                      <div className="sb-mini-node" key={i}>
                        <strong className="mono">{tx.counterpartyId}</strong>
                        <span className="mono">+{money(tx.amount)}</span>
                      </div>
                    ))
                  ) : (
                    <span className="muted">无新增转入</span>
                  )}
                </div>
                <div className="sb-mini-center">
                  <strong className="mono">
                    {base.accountId.slice(0, 6)}…{base.accountId.slice(-4)}
                  </strong>
                  <span className="mono">
                    {postBalance != null ? `期末余额 ${money(postBalance)}` : "模拟副本"}
                  </span>
                </div>
                <div className="sb-mini-col">
                  {injectedOut.length ? (
                    injectedOut.map((tx, i) => (
                      <div className="sb-mini-node is-out" key={i}>
                        <strong className="mono">{tx.counterpartyId}</strong>
                        <span className="mono">-{money(tx.amount)}</span>
                      </div>
                    ))
                  ) : (
                    <span className="muted">无新增转出</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                className="sb-jump-evidence"
                onClick={() => evidenceRef.current?.scrollIntoView({ behavior: "smooth" })}
              >
                查看下方完整重算 SHAP、拓扑图与 AI 研判 <ArrowDown size={13} />
              </button>
            </section>
          )}
        </div>
      </div>

      <h2 ref={evidenceRef} className="sb-evidence-title">
        {result ? "重算后的账户证据" : "基准账户证据"}
      </h2>
      <Evidence
        key={result?.serial ?? "baseline"}
        detail={comparison?.detail ?? base}
        transactions={result?.rows}
      />
    </>
  );
}

/** Select a baseline and start from the verified normal demonstration account when available. */
function SandboxSession({ initialId }: { initialId: string | null }) {
  const cases = useCases();
  const highPreset = cases.data?.caseHighSandbox;
  const [override, setOverride] = useState<string | null>(null);
  const id = override ?? initialId ?? cases.data?.caseSandbox ?? null;
  const account = useAccount(id);
  const closing = account.data ? latestBalance(account.data) : null;
  const nextDate = account.data ? anchorDate(account.data) : null;

  return (
    <section className="ac-work sb-work">
      <div className="ac-title">
        <div>
          <span className="eyebrow">现场黑产攻防演练</span>
          <h1>黑产攻防沙盒</h1>
          <p>向低风险白名单账户临时注入 1–5 笔模拟流水，实时见证短窗口特征驱动模型分数飙升。</p>
        </div>
      </div>

      <section className="panel sb-baseline">
        <div className="sb-baseline-info">
          <span className="eyebrow">基准白名单靶子户</span>
          <div className="sb-baseline-row">
            <h2 className="mono">{id ?? "正在读取…"}</h2>
            {account.data && (
              <div className="sb-base-meta">
                <RiskBadge level={account.data.riskLevel} />
                <span>
                  基准风险 <b className="mono">{probability(account.data.riskScore)}</b>
                </span>
                <span>{account.data.transactions.length} 笔历史流水</span>
                {closing != null && (
                  <span>
                    期末余额 <b className="mono">{money(closing)}</b>
                  </span>
                )}
                {nextDate && (
                  <span>
                    锚定次日 <b className="mono">{nextDate}</b>
                  </span>
                )}
              </div>
            )}
          </div>
        </div>
        <AccountPicker selected={id} targets={cases.data?.sandboxTargets} onChoose={setOverride} />
      </section>

      {!id && cases.error && <Failure error={cases.error} retry={cases.refetch} />}
      {account.error && <Failure error={account.error} retry={account.refetch} />}
      {(account.isPending || (!id && cases.isPending)) && <Loading label="正在读取基准账户…" />}
      {account.data?.riskLevel === "LOW" && (
        <ScenarioEditor
          key={account.data.accountId}
          base={account.data}
          highPreset={highPreset?.accountId === account.data.accountId ? highPreset.transactions : undefined}
        />
      )}
      {account.data && account.data.riskLevel !== "LOW" && (
        <p className="ac-error" role="alert">
          此账户的基准等级为中高风险。请选择低风险账户进行模拟。
        </p>
      )}
    </section>
  );
}

/** Render an independently scoped scenario when the active navigation target changes. */
export function Sandbox({ initialId }: { initialId: string | null }) {
  return <SandboxSession key={initialId ?? "default"} initialId={initialId} />;
}
