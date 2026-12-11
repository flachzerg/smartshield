import { memo, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowRight,
  ChartNoAxesCombined,
  CircleDollarSign,
  Crosshair,
  ScanLine,
  SlidersHorizontal,
  UsersRound,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useResource } from "../lib/useResource";
import type { CaseIds, RiskBin, Roi } from "../types/api";

const digits = new Intl.NumberFormat("zh-CN", { maximumFractionDigits: 0 });
const yuan = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  currencyDisplay: "narrowSymbol",
});
const decimal = new Intl.NumberFormat("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const percent = (value: number) => (value * 100).toFixed(1) + "%";

const presets = [
  { label: "保守高精", value: 0.8 },
  { label: "均衡推荐", value: 0.65 },
  { label: "激进高召", value: 0.4 },
] as const;

type ScaleMode = "log" | "linear";

interface ScaledBin extends RiskBin {
  center: number;
  plotNeg: number;
  plotPos: number;
}

const Distribution = memo(function Distribution({
  bins,
  threshold,
  scale,
}: {
  bins: RiskBin[];
  threshold: number;
  scale: ScaleMode;
}) {
  const data = useMemo<ScaledBin[]>(
    () =>
      bins.map((bin) => {
        const total = bin.negative + bin.positive;
        if (scale === "linear" || total === 0) {
          return { ...bin, center: (bin.lower + bin.upper) / 2, plotNeg: bin.negative, plotPos: bin.positive };
        }
        const logHeight = Math.log10(total + 1);
        return {
          ...bin,
          center: (bin.lower + bin.upper) / 2,
          plotNeg: (bin.negative / total) * logHeight,
          plotPos: (bin.positive / total) * logHeight,
        };
      }),
    [bins, scale],
  );

  return (
    <div className="distribution">
      <div className="histogram-view" aria-label="验证集风险概率分布">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <BarChart
            data={data}
            accessibilityLayer
            margin={{ top: 24, right: 14, left: -10, bottom: 0 }}
            barCategoryGap="14%"
          >
            <CartesianGrid vertical={false} stroke="#E2DFD7" strokeDasharray="3 4" />
            <XAxis
              type="number"
              dataKey="center"
              domain={[0, 1]}
              ticks={[0, 0.2, 0.4, 0.6, 0.8, 1]}
              axisLine={{ stroke: "#D5D0C5" }}
              tickLine={false}
              tickFormatter={(x: number) => x.toFixed(1)}
            />
            <YAxis
              allowDecimals={scale === "log"}
              axisLine={false}
              tickLine={false}
              width={44}
              tickFormatter={(v: number) =>
                scale === "log" ? String(Math.max(0, Math.round(10 ** v - 1))) : String(v)
              }
            />
            <Tooltip
              cursor={{ fill: "rgba(22, 22, 21, 0.04)" }}
              content={({ active, payload }) => {
                const bin = payload?.[0]?.payload as ScaledBin | undefined;
                return active && bin ? (
                  <div className="histogram-tip">
                    <b>
                      风险概率 {bin.lower.toFixed(1)}–{bin.upper.toFixed(1)}
                    </b>
                    <div>正常账户：{bin.negative} 户</div>
                    <div>涉诈账户：{bin.positive} 户</div>
                  </div>
                ) : null;
              }}
            />
            <ReferenceArea x1={threshold} x2={1} fill="#C42B2B" fillOpacity={0.075} />
            <Bar
              dataKey="plotNeg"
              name="正常账户"
              stackId="labels"
              fill="#8E8A80"
              isAnimationActive={false}
            />
            <Bar
              dataKey="plotPos"
              name="涉诈账户"
              stackId="labels"
              fill="#C42B2B"
              radius={[2, 2, 0, 0]}
              isAnimationActive={false}
            />
            <ReferenceLine
              x={threshold}
              stroke="#B45309"
              strokeWidth={1.8}
              strokeDasharray="5 4"
              label={{
                value: "τ = " + threshold.toFixed(2),
                position: "top",
                fill: "#B45309",
                fontSize: 11,
                fontWeight: 700,
              }}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="plot-caption">
        <span>
          <i className="dot graphite" />
          正常账户
        </span>
        <span>
          <i className="dot carmine" />
          涉诈账户
        </span>
        <span>
          <i className="dot amber" />
          拦截警戒区（≥ τ）
        </span>
        <span className="plot-readout">
          横轴 · 模型风险概率（{scale === "log" ? "纵轴对数缩放" : "纵轴线性户数"}）
        </span>
      </div>
    </div>
  );
});

export function Dashboard({ cases, onAccount }: { cases: CaseIds | null; onAccount: (id: string) => void }) {
  const [threshold, setThreshold] = useState(0.65);
  const [cost, setCost] = useState("200");
  const [scale, setScale] = useState<ScaleMode>("log");
  const [useTrimmed, setUseTrimmed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [lastValid, setLastValid] = useState<Roi | null>(null);

  const invalidCost = cost.trim() === "" || !Number.isFinite(Number(cost)) || Number(cost) < 0;
  const { data: liveData, error, busy } = useResource<Roi>(
    invalidCost ? null : `/dashboard/roi?threshold=${threshold}&unit_cost=${Number(cost)}`,
    retry,
  );
  useEffect(() => {
    if (liveData) setLastValid(liveData);
  }, [liveData]);

  // Keep the chart and KPIs mounted with the last valid snapshot while dragging;
  // immediately clear on invalid input or request failure so stale error stats are never shown.
  const data = invalidCost || error ? null : (liveData ?? lastValid);
  const value = (n: number | undefined) => (n === undefined ? "—" : digits.format(n));

  const displayedIntercepted =
    data && useTrimmed && data.trimmedInterceptedAmount != null
      ? data.trimmedInterceptedAmount
      : data?.interceptedAmount;
  const roiRatio =
    data && displayedIntercepted != null && data.reviewCost > 0
      ? displayedIntercepted / data.reviewCost
      : data?.roiRatio ?? null;
  const normalTotal = data ? data.sampleSize - data.positives : 0;
  const fpRate = data && normalTotal > 0 ? data.fp / normalTotal : 0;
  const costBarPct =
    data && displayedIntercepted != null && displayedIntercepted + data.reviewCost > 0
      ? Math.min(45, Math.max(2, (data.reviewCost / (displayedIntercepted + data.reviewCost)) * 100))
      : 0;

  const summaryA = cases?.caseSummaries?.caseA;
  const summaryB = cases?.caseSummaries?.caseB;

  return (
    <section className="dashboard">
      <div className="page-heading">
        <div>
          <div className="context-line">
            <span className="dot" />
            历史观测期 · 2020.03–05
          </div>
          <h1>风控概览</h1>
          <p>基于 360 户留出验证集真实标签，量化风险拦截收益与误伤成本。</p>
        </div>
        <div className="dataset-pill">
          <span className="dot graphite" />
          DCIC 2023 <span className="divider" /> {value(data?.sampleSize ?? 360)} 户留出验证集
        </div>
      </div>

      {error && (
        <div className="error-banner" role="alert">
          {error} <button onClick={() => setRetry((n) => n + 1)}>重新加载</button>
        </div>
      )}

      <div className="kpi-grid" aria-busy={busy}>
        <article className="kpi kpi-good">
          <div className="kpi-label">
            <span>{useTrimmed ? "稳健拦截涉诈资金（P95 截尾）" : "预计拦截涉诈资金"}</span>
            <CircleDollarSign />
          </div>
          <strong
            className="money"
            title={
              data
                ? `全量 ${yuan.format(data.interceptedAmount)}` +
                  (data.trimmedInterceptedAmount != null
                    ? ` · P95 截尾 ${yuan.format(data.trimmedInterceptedAmount)}`
                    : "")
                : undefined
            }
          >
            {displayedIntercepted != null ? "¥" + decimal.format(displayedIntercepted / 10000) : "—"}{" "}
            <small>万元</small>
          </strong>
          <span>
            命中涉诈 <b>{value(data?.tp)}</b> 户
            {roiRatio != null && (
              <>
                {" "}
                · 净止损 ROI <b>{digits.format(Math.round(roiRatio))}x</b>
              </>
            )}
          </span>
          {data?.trimmedInterceptedAmount != null && (
            <div className="kpi-caliber-row">
              <span>
                最大单户占{" "}
                <b className="mono">
                  {data.top1InterceptedShare != null ? percent(data.top1InterceptedShare) : "—"}
                </b>
              </span>
              <button
                type="button"
                className="kpi-caliber-toggle"
                onClick={() => setUseTrimmed((prev) => !prev)}
              >
                {useTrimmed ? "切回全量" : "看 P95 稳健"}
              </button>
            </div>
          )}
        </article>

        <article className="kpi">
          <div className="kpi-label">
            <span>命中预警账户</span>
            <ScanLine />
          </div>
          <strong>
            {value(data?.alerts)} <small>户</small>
          </strong>
          <span>
            精确率 <b>{data ? percent(data.precision) : "—"}</b> · 召回率{" "}
            <b>{data ? percent(data.recall) : "—"}</b>
          </span>
        </article>

        <article className="kpi kpi-amber">
          <div className="kpi-label">
            <span>预计误伤正常客户</span>
            <UsersRound />
          </div>
          <strong className="amber-val">
            {value(data?.fp)} <small>户</small>
          </strong>
          <span>
            占正常户 <b>{data ? percent(fpRate) : "—"}</b> · 柔性感控区
          </span>
        </article>

        <article className="kpi">
          <div className="kpi-label">
            <span>预计人工复核成本</span>
            <Activity />
          </div>
          <strong>{data ? yuan.format(data.reviewCost) : "—"}</strong>
          <span>
            按每户 <b>{data ? decimal.format(data.unitCost) : "—"}</b> 元估算
          </span>
        </article>
      </div>

      <div className="analysis-grid">
        <article className="panel chart-card">
          <div className="panel-head">
            <div>
              <h2>留出集风险概率分布与阈值切分</h2>
            </div>
            <div className="scale-toggle" role="group" aria-label="纵轴刻度切换">
              <button type="button" aria-pressed={scale === "log"} onClick={() => setScale("log")}>
                对数刻度
              </button>
              <button type="button" aria-pressed={scale === "linear"} onClick={() => setScale("linear")}>
                线性刻度
              </button>
            </div>
          </div>

          {data ? (
            <Distribution bins={data.bins} threshold={threshold} scale={scale} />
          ) : (
            <div className="chart-empty">
              {invalidCost ? "请填写有效的单户成本" : error ? "本次回测读取失败" : "正在读取模型评分…"}
            </div>
          )}

          <div className="metric-strip">
            <div>
              <span>预警精确率</span>
              <b>{data ? percent(data.precision) : "—"}</b>
            </div>
            <div>
              <span>涉诈召回率</span>
              <b>{data ? percent(data.recall) : "—"}</b>
            </div>
            <div>
              <span>验证集涉诈正例</span>
              <b>
                {value(data?.positives)} <small>户</small>
              </b>
            </div>
          </div>
        </article>

        <article className="panel controls-card">
          <div className="panel-head">
            <div>
              <h2>策略阈值与 ROI 模拟器</h2>
            </div>
            <SlidersHorizontal size={17} />
          </div>

          <div className="threshold-label">
            <label htmlFor="threshold">风险拦截阈值</label>
            <output htmlFor="threshold">{threshold.toFixed(2)}</output>
          </div>
          <input
            id="threshold"
            className="risk-slider"
            type="range"
            min=".10"
            max=".90"
            step=".01"
            value={threshold}
            onChange={(e) => setThreshold(Number(e.target.value))}
            style={{
              background: `linear-gradient(to right, var(--ink) ${((threshold - 0.1) / 0.8) * 100}%, var(--line) 0)`,
            }}
          />
          <div className="range-ends">
            <span>0.10</span>
            <span>0.50</span>
            <span>0.90</span>
          </div>

          <div className="preset-row" role="group" aria-label="策略预设阈值">
            {presets.map((item) => (
              <button
                key={item.value}
                type="button"
                className={"preset-pill" + (Math.abs(threshold - item.value) < 0.005 ? " active" : "")}
                onClick={() => setThreshold(item.value)}
              >
                {item.label} {item.value.toFixed(2)}
              </button>
            ))}
          </div>

          <hr />

          <label htmlFor="unit-cost">单户复核成本</label>
          <div className="cost-field">
            <span>¥</span>
            <input
              id="unit-cost"
              type="number"
              min="0"
              step="0.01"
              inputMode="decimal"
              value={cost}
              onChange={(e) => setCost(e.target.value)}
            />
            <span>元 / 户</span>
          </div>
          {invalidCost && (
            <small className="danger-text" role="alert">
              请输入非负金额
            </small>
          )}

          {data && displayedIntercepted != null && (
            <div className="roi-compare">
              <div className="roi-compare-head">
                <strong>止损收益 vs 复核成本对比</strong>
                {roiRatio != null && <span>ROI {digits.format(Math.round(roiRatio))} : 1</span>}
              </div>
              <div className="roi-bar-track" aria-hidden="true">
                <span className="roi-bar-gain" style={{ width: `${100 - costBarPct}%` }} />
                {data.reviewCost > 0 && <span className="roi-bar-cost" style={{ width: `${costBarPct}%` }} />}
              </div>
              <div className="roi-compare-foot">
                <span className="gain">¥{decimal.format(displayedIntercepted / 10000)} 万</span>
                <span className="cost">{yuan.format(data.reviewCost)}</span>
              </div>
            </div>
          )}

          <p className="param-note">
            风险分达到阈值即触发预警。拖动滑块实时权衡历史止损金额与人工核实成本。
          </p>
        </article>
      </div>

      <div className="cases-heading">
        <h2>双案例精准度对比入口</h2>
        <span>真实留出验证样本 · 点击进入深度取证</span>
      </div>

      <div className="case-grid">
        <button
          type="button"
          className="case-card red"
          disabled={!cases}
          onClick={() => cases && onAccount(cases.caseA)}
        >
          <div className="case-card-body">
            <div className="case-card-top">
              <span className="case-tag-pill">
                <Crosshair size={14} />
                案例 A · 典型涉诈跑分户
              </span>
              <code>{cases?.caseA || "读取案例…"}</code>
            </div>
            <div className="case-card-bottom">
              <span className="case-score-lead">
                {summaryA ? `${(summaryA.riskScore * 100).toFixed(1)} 高危` : "涉诈高危"}
              </span>
              {summaryA ? (
                <>
                  <span className="case-stat-pill">{summaryA.equalPairCount} 组等额收付</span>
                  <span className="case-stat-pill">{summaryA.activeDays} 天爆发活跃</span>
                  <span className="case-stat-pill">余额中位数 ¥{digits.format(summaryA.balMedian)}</span>
                </>
              ) : (
                <>
                  <span className="case-stat-pill">10分钟等额快进快出</span>
                  <span className="case-stat-pill">短时脉冲爆发</span>
                  <span className="case-stat-pill">资金低沉淀</span>
                </>
              )}
            </div>
          </div>
          <ArrowRight className="case-arrow" size={18} />
        </button>

        <button
          type="button"
          className="case-card green"
          disabled={!cases}
          onClick={() => cases && onAccount(cases.caseB)}
        >
          <div className="case-card-body">
            <div className="case-card-top">
              <span className="case-tag-pill">
                <ChartNoAxesCombined size={14} />
                案例 B · 正常高频小微商户
              </span>
              <code>{cases?.caseB || "读取案例…"}</code>
            </div>
            <div className="case-card-bottom">
              <span className="case-score-lead">
                {summaryB ? `${(summaryB.riskScore * 100).toFixed(1)} 低风险` : "低风险"}
              </span>
              {summaryB ? (
                <>
                  <span className="case-stat-pill">{digits.format(summaryB.txCount)} 笔高频流水</span>
                  <span className="case-stat-pill">{summaryB.activeDays} 天均匀经营</span>
                  <span className="case-stat-pill">{summaryB.equalPairCount} 组等额收付</span>
                </>
              ) : (
                <>
                  <span className="case-stat-pill">高频正常经营</span>
                  <span className="case-stat-pill">长期均匀分布</span>
                  <span className="case-stat-pill">零等额快进快出</span>
                </>
              )}
            </div>
          </div>
          <ArrowRight className="case-arrow" size={18} />
        </button>
      </div>
    </section>
  );
}
