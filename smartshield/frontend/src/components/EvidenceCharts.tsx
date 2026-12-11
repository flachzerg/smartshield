import { useMemo, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Background,
  BaseEdge,
  Controls,
  getBezierPath,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
} from "@xyflow/react";
import { ChartNoAxesColumnIncreasing, GitFork } from "lucide-react";
import type { AccountDetail, FundGraph, ShapFeature } from "../types/api";
import { money, number } from "./account-ui";
import "@xyflow/react/dist/style.css";

const percentageFeatures = new Set([
  "equal_in_out_10m_ratio",
  "night_tx_ratio",
  "night_amt_ratio",
  "round_amt_ratio",
  "counterparty_tx_ratio",
  "in_tx_ratio",
  "top1_counterparty_ratio",
  "last_24h_night_ratio",
]);

/** Format the observed model input in the corresponding account-level business unit. */
function observation(feature: ShapFeature): string {
  if (feature.formattedValue) return feature.formattedValue;
  if (typeof feature.rawValue === "string") return feature.rawValue;
  if (percentageFeatures.has(feature.featureKey)) return number(feature.rawValue * 100) + "%";
  if (["bal_median", "abs_amt_median", "last_10_tx_bal_median"].includes(feature.featureKey))
    return money(feature.rawValue);
  return number(feature.rawValue);
}

/** Compact currency display for 1-hop graph node subtitles. */
function compactMoney(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 10000) return `${sign}¥${(abs / 10000).toFixed(1)}万`;
  if (abs >= 100) return `${sign}¥${Math.round(abs).toLocaleString("zh-CN")}`;
  return `${sign}¥${abs.toFixed(0)}`;
}

/** Plot bidirectional TreeSHAP contributions with adaptive scaling and inline tip labels. */
export function Attribution({ detail }: { detail: AccountDetail }) {
  const features = detail.shapFeatures;
  const maxPos = Math.max(0, ...features.map((f) => f.shapValue));
  const minNeg = Math.min(0, ...features.map((f) => f.shapValue));
  const padRight = Math.max(0.05, maxPos * 0.28);
  const padLeft = minNeg < 0 ? Math.max(0.05, Math.abs(minNeg) * 0.28) : 0;
  const domainMin = minNeg < 0 ? Number((minNeg - padLeft).toFixed(2)) : 0;
  const domainMax = maxPos > 0 ? Number((maxPos + padRight).toFixed(2)) : 0.1;

  return (
    <section className="panel ac-chart">
      <div className="ac-cardhead">
        <div>
          <ChartNoAxesColumnIncreasing size={16} />
          <h2>SHAP 特征归因</h2>
        </div>
        <small>Top {features.length}</small>
      </div>
      {features.length ? (
        <>
          <div className="ac-chart-keys">
            <span>
              <i className="key-mint" />
              降低风险
            </span>
            <span>
              <i className="key-coral" />
              推高风险
            </span>
          </div>
          <div className="ac-shap-plot" role="group" aria-label="特征贡献双向柱状图">
            <ResponsiveContainer width="100%" height="100%" minWidth={0}>
              <BarChart
                data={features}
                layout="vertical"
                margin={{ left: 4, right: 44, top: 2, bottom: 4 }}
                accessibilityLayer
              >
                <CartesianGrid stroke="#E5E2DA" strokeDasharray="2 4" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[domainMin, domainMax]}
                  tickFormatter={(value) => Number(value).toFixed(2)}
                  stroke="#8C887F"
                  axisLine={{ stroke: "#D5D0C5" }}
                  tickLine={false}
                  fontSize={10}
                />
                <YAxis
                  type="category"
                  dataKey="displayName"
                  width={122}
                  axisLine={false}
                  tickLine={false}
                  interval={0}
                  tick={{ fill: "#292826", fontSize: 11 }}
                />
                <ReferenceLine x={0} stroke="#8C887F" strokeWidth={1.2} />
                <Tooltip
                  cursor={{ fill: "rgba(22, 22, 21, 0.04)" }}
                  content={({ active, payload }) => {
                    const feature = payload?.[0]?.payload as
                      | AccountDetail["shapFeatures"][number]
                      | undefined;
                    if (!active || !feature) return null;
                    return (
                      <div className="ac-tooltip">
                        <strong>{feature.displayName}</strong>
                        <span>
                          业务原值 <b>{observation(feature)}</b>
                        </span>
                        <span>
                          SHAP 贡献{" "}
                          <b>
                            {feature.shapValue > 0 ? "+" : ""}
                            {feature.shapValue.toFixed(4)}
                          </b>
                        </span>
                      </div>
                    );
                  }}
                />
                <Bar
                  dataKey="shapValue"
                  name="SHAP 贡献"
                  maxBarSize={14}
                  isAnimationActive={false}
                  radius={[0, 3, 3, 0]}
                >
                  {features.map((feature) => (
                    <Cell
                      key={feature.featureKey}
                      fill={feature.shapValue >= 0 ? "#C42B2B" : "#11694E"}
                    />
                  ))}
                  <LabelList
                    dataKey="shapValue"
                    position="right"
                    formatter={(val: unknown) => {
                      const n = Number(val);
                      if (!Number.isFinite(n)) return "";
                      return (n > 0 ? "+" : "") + n.toFixed(2);
                    }}
                    style={{
                      fill: "#161615",
                      fontSize: 10.5,
                      fontFamily: "var(--mono)",
                      fontWeight: 600,
                    }}
                  />
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="ac-axis">SHAP 贡献值（模型对数几率）</div>
          {detail.riskTags.length > 0 && (
            <div className="ac-risk-tags">
              <small>推高风险的特征</small>
              {detail.riskTags.slice(0, 3).map((tag) => (
                <span key={tag}>{tag}</span>
              ))}
            </div>
          )}
        </>
      ) : (
        <div className="ac-empty">此账户暂无归因数据。</div>
      )}
    </section>
  );
}

type Peer = FundGraph["nodes"][number];
type FlowNode = Node<
  { peer: Peer; side: "in" | "out" | "center"; scale: number; balance?: number | null },
  "peer"
>;
type FlowEdge = Edge<{ description: string }, "fund">;

/** Render crisp daylight institutional node cards showing both account ID and transfer volume. */
function PeerNode({ data, selected }: NodeProps<FlowNode>) {
  const { peer, side, scale, balance } = data;
  const aggregate = peer.role === "OTHER_AGG";
  const short = peer.label.length > 10 && !aggregate ? "…" + peer.label.slice(-8) : peer.label;
  const subtitle =
    side === "center"
      ? `${balance != null ? `余额 ${compactMoney(balance)} · ` : ""}${peer.txCount}笔`
      : `${compactMoney(peer.totalAmount)} · ${peer.txCount}笔`;

  return (
    <div
      className={
        "ac-flow-node node-" + side + (selected ? " selected" : "") + (aggregate ? " aggregate" : "")
      }
      style={{
        width: (side === "center" ? 132 : 128) + 18 * scale,
        height: (side === "center" ? 56 : 42) + 6 * scale,
      }}
      title={peer.label + " · " + peer.txCount + " 笔 · " + money(peer.totalAmount)}
    >
      {side !== "in" && <Handle type="target" position={Position.Left} />}
      {side === "center" && <small className="node-kicker">目标账户</small>}
      <strong>{short}</strong>
      <span className="node-sub mono">{subtitle}</span>
      {side !== "out" && <Handle type="source" position={Position.Right} />}
    </div>
  );
}

/** Give each directional edge a native tooltip for exact volume, count and anomaly reasons. */
function FundEdge(props: EdgeProps<FlowEdge>) {
  const [path] = getBezierPath(props);
  return (
    <g>
      <title>{props.data?.description}</title>
      <BaseEdge path={path} markerEnd={props.markerEnd} style={props.style} />
    </g>
  );
}

const nodeTypes = { peer: PeerNode };
const edgeTypes = { fund: FundEdge };
const fitViewOptions = { padding: { top: "10px", bottom: "26px", x: "10px" } } as const;
const proOptions = { hideAttribution: true } as const;
const graphLabels = {
  "controls.ariaLabel": "资金图视图控制",
  "controls.zoomIn.ariaLabel": "放大资金图",
  "controls.zoomOut.ariaLabel": "缩小资金图",
  "controls.fitView.ariaLabel": "还原资金图",
  "node.a11yDescription.default": "按 Enter 或空格查看对手账户金额与笔数，按 Escape 取消选择。",
};

/** Lay out two spacious directional peer columns around the target account. */
function layoutGraph(
  graph: FundGraph,
  closingBalance?: number | null,
): { nodes: FlowNode[]; edges: FlowEdge[] } {
  const center = graph.nodes.find((peer) => peer.role === "CENTER");
  if (!center) return { nodes: [], edges: [] };
  const incomingIds = new Set(
    graph.edges.filter((edge) => edge.target === center.id).map((edge) => edge.source),
  );
  const incoming = graph.nodes.filter((peer) => incomingIds.has(peer.id));
  const outgoing = graph.nodes.filter((peer) => peer.id !== center.id && !incomingIds.has(peer.id));
  const maxAmount = Math.max(1, ...graph.nodes.map((peer) => peer.totalAmount));
  const scale = (peer: Peer): number => Math.sqrt(peer.totalAmount / maxAmount);
  const resolvedBalance = center.closingBalance ?? closingBalance ?? null;

  const nodes: FlowNode[] = [
    {
      id: center.id,
      type: "peer",
      data: { peer: center, side: "center", scale: scale(center), balance: resolvedBalance },
      position: { x: 255, y: 0 },
      ariaLabel: "目标账户 " + center.label + "，" + center.txCount + " 笔，" + money(center.totalAmount),
    },
  ];
  for (const [side, peers] of [
    ["in", incoming],
    ["out", outgoing],
  ] as const) {
    peers.forEach((peer, index) =>
      nodes.push({
        id: peer.id,
        type: "peer",
        data: { peer, side, scale: scale(peer) },
        position: { x: side === "in" ? 50 : 460, y: (index - (peers.length - 1) / 2) * 60 },
        ariaLabel:
          (side === "in" ? "转入" : "转出") +
          "对手 " +
          peer.label +
          "，" +
          peer.txCount +
          " 笔，" +
          money(peer.totalAmount),
      }),
    );
  }
  const most = Math.max(1, ...graph.edges.map((edge) => edge.txCount));
  const edges: FlowEdge[] = graph.edges.map((edge) => {
    const color = edge.isAnomaly
      ? "#C42B2B"
      : edge.source === center.id
        ? "#11694E"
        : "#6B675E";
    const reasons = edge.anomalyReasons?.length ? " · " + edge.anomalyReasons.join("/") : "";
    return {
      id: edge.id,
      source: edge.source,
      target: edge.target,
      type: "fund",
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 10, height: 10 },
      style: {
        stroke: color,
        strokeWidth: 1.2 + 2.6 * Math.sqrt(edge.txCount / most),
        strokeDasharray: edge.isAnomaly ? "5 4" : undefined,
      },
      data: {
        description:
          edge.txCount +
          " 笔 · " +
          money(edge.totalAmount) +
          (edge.isAnomaly ? " · 异常链路" + reasons : ""),
      },
    };
  });
  return { nodes, edges };
}

/** Render the watermark-free 1-hop network with selectable exact-value ledger below the map. */
export function FundNetwork({
  graph,
  closingBalance,
}: {
  graph: FundGraph;
  closingBalance?: number | null;
}) {
  const { nodes, edges } = useMemo(() => layoutGraph(graph, closingBalance), [graph, closingBalance]);
  const [selected, setSelected] = useState<string | null>(null);
  const selectableNodes = useMemo(
    () => nodes.map((node) => ({ ...node, selected: node.id === selected })),
    [nodes, selected],
  );
  const highlighted = graph.nodes.find((peer) => peer.id === selected);

  return (
    <section className="panel ac-chart ac-network">
      <div className="ac-cardhead">
        <div>
          <GitFork size={16} />
          <h2>资金流向拓扑</h2>
        </div>
        <small>1-HOP · Top 5 聚合</small>
      </div>
      {edges.length ? (
        <>
          <div className="ac-directions">
            <span>转入对手（Top 5 + 长尾）</span>
            <span>转出对手（Top 5 + 长尾）</span>
          </div>
          <div className="ac-flow" aria-label="账户单跳资金流向图">
            <ReactFlow<FlowNode, FlowEdge>
              nodes={selectableNodes}
              edges={edges}
              nodeTypes={nodeTypes}
              edgeTypes={edgeTypes}
              proOptions={proOptions}
              fitView
              fitViewOptions={fitViewOptions}
              nodeOrigin={[0.5, 0.5]}
              ariaLabelConfig={graphLabels}
              minZoom={0.25}
              maxZoom={2}
              nodesDraggable={false}
              nodesConnectable={false}
              edgesFocusable={false}
              deleteKeyCode={null}
              zoomOnScroll={false}
              onNodesChange={(changes) => {
                const selections = changes.filter((change) => change.type === "select");
                if (selections.length)
                  setSelected(
                    (current) =>
                      selections.find((change) => change.selected)?.id ??
                      (selections.some((change) => change.id === current) ? null : current),
                  );
              }}
              onNodeClick={(_, node) => setSelected(node.id)}
              onPaneClick={() => setSelected(null)}
            >
              <Background color="#D5D0C5" gap={16} size={1.1} />
              <Controls
                showInteractive={false}
                orientation="horizontal"
                position="bottom-center"
                fitViewOptions={fitViewOptions}
              />
            </ReactFlow>
          </div>
          <div className="ac-network-foot" aria-live="polite">
            {highlighted ? (
              <>
                <strong className="mono">{highlighted.label}</strong>
                <span className="mono">
                  {number(highlighted.txCount)} 笔 · {money(highlighted.totalAmount)}
                </span>
              </>
            ) : (
              <>
                <span>
                  <i className="ac-dash" />
                  异常资金链路（凌晨 / 等额收付）
                </span>
                <span>点击节点核对全额与笔数</span>
              </>
            )}
          </div>
          <details className="ac-graph-data">
            <summary>查看资金链路明细（{edges.length} 条）</summary>
            <div>
              {graph.edges.map((edge) => {
                const source = graph.nodes.find((peer) => peer.id === edge.source);
                const target = graph.nodes.find((peer) => peer.id === edge.target);
                return (
                  <p key={edge.id}>
                    <span className="mono">
                      {source?.label} → {target?.label}
                    </span>
                    <span className="mono">
                      {number(edge.txCount)} 笔 · {money(edge.totalAmount)}
                      {edge.isAnomaly ? " · 异常" : ""}
                    </span>
                  </p>
                );
              })}
            </div>
          </details>
        </>
      ) : (
        <div className="ac-empty">此账户暂无交易对手。</div>
      )}
    </section>
  );
}
