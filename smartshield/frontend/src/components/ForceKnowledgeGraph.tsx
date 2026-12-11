import { memo, useEffect, useMemo, useRef, useState } from "react";
import ForceGraph, { type LinkObject, type NodeObject } from "force-graph";
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowUpRight,
  CircleDot,
  Columns3,
  Maximize2,
  Network,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  ZoomIn,
  ZoomOut,
} from "lucide-react";
import type { ShowcaseNetwork, ShowcaseNetworkEdge, ShowcaseNetworkNode } from "../types/api";
import type { AttachedGraphNode } from "./InvestigationChat";
import { number, probability, riskNames } from "./account-ui";

type GraphLayout = "force" | "radial" | "layered";

interface FGNode extends NodeObject {
  id: string;
  raw: ShowcaseNetworkNode;
  radius: number;
  neighbors: Set<string>;
}

interface FGLink extends LinkObject<FGNode> {
  id: string;
  raw: ShowcaseNetworkEdge;
  width: number;
  particleCount: number;
  particleSpeed: number;
  __controlPoints?: [number, number];
}

function compactYuan(amount: number): string {
  const abs = Math.abs(amount);
  const sign = amount < 0 ? "-" : "";
  if (abs >= 10000) return `${sign}¥${(abs / 10000).toFixed(1)}万`;
  if (abs >= 100) return `${sign}¥${Math.round(abs).toLocaleString("zh-CN")}`;
  return `${sign}¥${abs.toFixed(0)}`;
}

function colorFor(level: ShowcaseNetworkNode["riskLevel"]): string {
  if (level === "HIGH") return "#DC2626";
  if (level === "MEDIUM") return "#F59E0B";
  if (level === "LOW") return "#10B981";
  return "#94A3B8";
}

function textOnColor(level: ShowcaseNetworkNode["riskLevel"]): string {
  if (level === "MEDIUM") return "#1C1917";
  if (level === "BRIDGE") return "#475569";
  return "#FFFFFF";
}

function softTintFor(level: ShowcaseNetworkNode["riskLevel"]): string {
  if (level === "HIGH") return "rgba(220, 38, 38, 0.16)";
  if (level === "MEDIUM") return "rgba(245, 158, 11, 0.20)";
  if (level === "LOW") return "rgba(16, 185, 129, 0.16)";
  return "rgba(148, 163, 184, 0.18)";
}

function rgbaFor(level: ShowcaseNetworkNode["riskLevel"], alpha: number): string {
  if (level === "HIGH") return `rgba(220, 38, 38, ${alpha})`;
  if (level === "MEDIUM") return `rgba(245, 158, 11, ${alpha})`;
  if (level === "LOW") return `rgba(16, 185, 129, ${alpha})`;
  return `rgba(148, 163, 184, ${alpha})`;
}

function flowColorFor(dir: ShowcaseNetworkEdge["direction"]): { solid: string; rgba: (a: number) => string; tag: string } {
  if (dir === "IN") {
    return {
      solid: "#0D9488",
      rgba: (a: number) => `rgba(13, 148, 136, ${a})`,
      tag: "转入 ",
    };
  }
  if (dir === "OUT") {
    return {
      solid: "#DC2626",
      rgba: (a: number) => `rgba(220, 38, 38, ${a})`,
      tag: "转出 ",
    };
  }
  return {
    solid: "#D97706",
    rgba: (a: number) => `rgba(217, 119, 6, ${a})`,
    tag: "双向 ",
  };
}

/** Draw a crisp directional triangle arrowhead at parameter t along a quadratic Bezier (or straight line). */
function drawBezierArrow(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  cp: [number, number] | undefined,
  t: number,
  size: number,
  color: string,
  reverse = false,
): void {
  let px: number;
  let py: number;
  let dx: number;
  let dy: number;
  if (cp) {
    const omt = 1 - t;
    px = omt * omt * sx + 2 * omt * t * cp[0] + t * t * tx;
    py = omt * omt * sy + 2 * omt * t * cp[1] + t * t * ty;
    dx = 2 * omt * (cp[0] - sx) + 2 * t * (tx - cp[0]);
    dy = 2 * omt * (cp[1] - sy) + 2 * t * (ty - cp[1]);
  } else {
    px = sx + (tx - sx) * t;
    py = sy + (ty - sy) * t;
    dx = tx - sx;
    dy = ty - sy;
  }
  const angle = Math.atan2(dy, dx) + (reverse ? Math.PI : 0);
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(angle);
  ctx.beginPath();
  ctx.moveTo(size * 0.9, 0);
  ctx.lineTo(-size * 0.75, -size * 0.58);
  ctx.lineTo(-size * 0.4, 0);
  ctx.lineTo(-size * 0.75, size * 0.58);
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  ctx.restore();
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Apply one of 3 distinct graph styles (Force Constellation / Concentric Risk Bullseye / 3-Column Topology). */
function applyGraphLayout(nodes: FGNode[], layout: GraphLayout, fg: ForceGraph<FGNode, FGLink>): void {
  if (layout === "force") {
    for (const n of nodes) {
      n.fx = undefined;
      n.fy = undefined;
    }
    fg.d3ReheatSimulation();
    window.setTimeout(() => fg.zoomToFit(360, 44), 260);
    return;
  }

  const highs = nodes
    .filter((n) => n.raw.riskLevel === "HIGH")
    .sort((a, b) => b.raw.totalVolume - a.raw.totalVolume);
  const bridges = nodes
    .filter((n) => n.raw.kind === "BRIDGE")
    .sort((a, b) => b.raw.connectedHighCount - a.raw.connectedHighCount);
  const meds = nodes
    .filter((n) => n.raw.riskLevel === "MEDIUM")
    .sort((a, b) => b.raw.totalVolume - a.raw.totalVolume);
  const lows = nodes
    .filter((n) => n.raw.riskLevel === "LOW")
    .sort((a, b) => b.raw.totalVolume - a.raw.totalVolume);

  if (layout === "radial") {
    // Concentric Risk Bullseye: Inner = HIGH core (dual-staggered), Mid = External Bridges, Outer-mid = MEDIUM, Outer = LOW
    const placeRing = (group: FGNode[], rInner: number, rOuter: number, angleOffset = 0) => {
      group.forEach((n, idx) => {
        const angle = angleOffset + (idx / Math.max(1, group.length)) * Math.PI * 2;
        const rad = group.length > 12 && idx % 2 === 1 ? rOuter : rInner;
        n.fx = Math.cos(angle) * rad;
        n.fy = Math.sin(angle) * rad;
        n.x = n.fx;
        n.y = n.fy;
      });
    };
    placeRing(highs, 120, 184, -Math.PI / 2);
    placeRing(bridges, 250, 294, -Math.PI / 3);
    placeRing(meds, 344, 344, -Math.PI / 6);
    placeRing(lows, 404, 456, 0);
  } else {
    // 3-Column Swiss Financial Flow Topology: Left = HIGH, Center = External Counterparties, Right = MED + LOW
    const placeCols = (group: FGNode[], xBase: number, colGap: number, maxPerCol: number, ySpan: number) => {
      const cols = Math.ceil(group.length / maxPerCol);
      group.forEach((n, idx) => {
        const col = Math.floor(idx / maxPerCol);
        const row = idx % maxPerCol;
        const countInCol = Math.min(maxPerCol, group.length - col * maxPerCol);
        const t = countInCol === 1 ? 0.5 : row / (countInCol - 1);
        const xOff = (col - (cols - 1) / 2) * colGap;
        n.fx = xBase + xOff;
        n.fy = (t - 0.5) * ySpan + (col % 2 === 1 ? 18 : 0);
        n.x = n.fx;
        n.y = n.fy;
      });
    };
    placeCols(highs, -360, 90, 12, 540);
    placeCols(bridges, 0, 74, 14, 520);
    placeCols([...meds, ...lows], 365, 88, 13, 560);
  }

  fg.d3ReheatSimulation();
  window.setTimeout(() => fg.zoomToFit(360, layout === "layered" ? 72 : 48), 90);
}

/**
 * Interactive 2D Financial Knowledge Graph powered by `force-graph`.
 * Supports 3 switchable layouts (Force / Concentric Risk Bullseye / 3-Column Flow) and a rich hover-activated
 * dynamic fund-flow effect (monochrome gray-out of unrelated nodes + pulsing radar ripple + flowing liquid arteries
 * + glowing directional comet pulses + live yuan labels).
 */
export const ForceKnowledgeGraph = memo(function ForceKnowledgeGraph({
  network,
  activeAccountId,
  attachedIds,
  onSelectAccountNode,
  onAttachNode,
  onAskNodeNow,
  onDeepDive,
}: {
  network: ShowcaseNetwork;
  activeAccountId: string | null;
  attachedIds: string[];
  onSelectAccountNode: (node: ShowcaseNetworkNode, attached: AttachedGraphNode) => void;
  onAttachNode: (attached: AttachedGraphNode) => void;
  onAskNodeNow: (node: ShowcaseNetworkNode, attached: AttachedGraphNode) => void;
  onDeepDive: (id: string) => void;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const graphRef = useRef<ForceGraph<FGNode, FGLink> | null>(null);
  const [hoveredNode, setHoveredNode] = useState<ShowcaseNetworkNode | null>(null);
  const [filter, setFilter] = useState<"ALL" | "HIGH" | "CONTRAST">("ALL");
  const [layout, setLayout] = useState<GraphLayout>("radial");

  // Mutable refs so 60fps canvas callbacks always read fresh UI state without recreating the graph
  const hoveredRef = useRef<FGNode | null>(null);
  const activeIdRef = useRef<string | null>(activeAccountId);
  const attachedSetRef = useRef<Set<string>>(new Set(attachedIds));
  const filterRef = useRef<"ALL" | "HIGH" | "CONTRAST">(filter);
  const layoutRef = useRef<GraphLayout>(layout);
  const callbacksRef = useRef({ onSelectAccountNode, onAttachNode });

  activeIdRef.current = activeAccountId;
  attachedSetRef.current = new Set(attachedIds);
  filterRef.current = filter;
  layoutRef.current = layout;
  callbacksRef.current = { onSelectAccountNode, onAttachNode };

  function toAttached(node: ShowcaseNetworkNode): AttachedGraphNode {
    const isBridge = node.kind === "BRIDGE";
    const riskTier: "HIGH" | "MEDIUM" | "LOW" =
      node.riskLevel === "HIGH"
        ? "HIGH"
        : node.riskLevel === "MEDIUM" || (isBridge && node.connectedHighCount >= 3)
          ? "MEDIUM"
          : "LOW";
    const summary = isBridge
      ? `外部关联账户 ${node.shortLabel}（聚合往来 ${compactYuan(node.totalVolume)}，连接 ${node.connectedTotalCount} 个账户，其中 ${node.connectedHighCount} 户高危）`
      : `账户 ${node.shortLabel}（风险分 ${probability(node.riskScore ?? 0)}，流水总额 ${compactYuan(node.totalVolume)}，${node.txCount} 笔${node.equalPairCount ? `，10分钟原额转出 ${node.equalPairCount} 组` : ""}）`;
    return {
      id: node.id,
      label: node.id,
      shortLabel: isBridge ? `对手${node.shortLabel}` : node.shortLabel,
      direction: isBridge ? "AGG" : "CENTER",
      totalAmount: node.totalVolume,
      txCount: node.txCount,
      riskTier,
      summary,
    };
  }

  const graphPayload = useMemo(() => {
    const acctVols = network.nodes.filter((n) => n.kind === "ACCOUNT").map((n) => Math.max(1000, n.totalVolume));
    const minLog = Math.log10(Math.min(...acctVols, 10000));
    const maxLog = Math.log10(Math.max(...acctVols, 100000));
    const spanLog = Math.max(0.5, maxLog - minLog);
    const maxEdge = Math.max(1, ...network.edges.map((e) => e.totalAmount));

    const nodes: FGNode[] = network.nodes.map((n) => {
      let radius: number;
      if (n.kind === "BRIDGE") {
        radius = 10 + Math.min(6, Math.sqrt(n.connectedTotalCount) * 1.4);
      } else {
        const norm = Math.max(0, Math.min(1, (Math.log10(Math.max(1000, n.totalVolume)) - minLog) / spanLog));
        radius = 13 + norm * 16;
      }
      return { id: n.id, raw: n, radius, neighbors: new Set<string>() };
    });

    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const links: FGLink[] = network.edges.map((e) => {
      nodeById.get(e.source)?.neighbors.add(e.target);
      nodeById.get(e.target)?.neighbors.add(e.source);
      const ratio = e.totalAmount / maxEdge;
      // Orient link source -> target along REAL money flow direction so particles physically flow IN for IN and OUT for OUT!
      const flowIntoAccount = e.direction === "IN" || (e.direction === "BOTH" && e.inAmount > e.outAmount);
      return {
        id: e.id,
        source: flowIntoAccount ? e.target : e.source,
        target: flowIntoAccount ? e.source : e.target,
        raw: e,
        width: 0.9 + 3.4 * Math.pow(ratio, 0.55),
        particleCount: Math.max(2, Math.min(5, Math.round(2 + ratio * 3))),
        particleSpeed: 0.006 + ratio * 0.006,
      };
    });

    return { nodes, links, nodeById };
  }, [network]);

  // Switch layout smoothly whenever the user toggles between 力导向 / 同心圆 / 三列流
  useEffect(() => {
    const fg = graphRef.current;
    if (!fg) return;
    applyGraphLayout(graphPayload.nodes, layout, fg);
  }, [layout, graphPayload]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const matchesFilter = (node: ShowcaseNetworkNode): boolean => {
      const f = filterRef.current;
      if (f === "ALL" || node.kind === "BRIDGE") return true;
      if (f === "HIGH") return node.riskLevel === "HIGH";
      return node.riskLevel === "HIGH" || node.riskLevel === "LOW";
    };

    const fg = new ForceGraph<FGNode, FGLink>(el)
      .backgroundColor("#FAF8F4")
      .nodeId("id")
      .autoPauseRedraw(false)
      .linkCurvature(() => (layoutRef.current === "layered" ? 0.12 : 0.18))
      .warmupTicks(120)
      .cooldownTicks(80)
      .d3AlphaDecay(0.035)
      .d3VelocityDecay(0.32)
      .minZoom(0.45)
      .maxZoom(4.5)
      .showPointerCursor((obj) => Boolean(obj))
      .onNodeHover((node) => {
        const nextId = node?.id ?? null;
        if ((hoveredRef.current?.id ?? null) === nextId) return;
        hoveredRef.current = node;
        setHoveredNode(node ? node.raw : null);
      })
      .onNodeClick((node) => {
        const att = toAttached(node.raw);
        if (node.raw.kind === "BRIDGE") {
          callbacksRef.current.onAttachNode(att);
        } else {
          callbacksRef.current.onSelectAccountNode(node.raw, att);
        }
      })
      .linkColor((link) => {
        const s = link.source as FGNode;
        const t = link.target as FGNode;
        const vis = matchesFilter(s.raw) && matchesFilter(t.raw);
        const hov = hoveredRef.current;
        if (!vis) return "rgba(182, 178, 170, 0.08)";
        if (hov) {
          const hit = s.id === hov.id || t.id === hov.id;
          // Suppress default link stroke on active hover links so our custom unified curved liquid artery draws cleanly without double-line ghosting!
          if (hit) return "rgba(0, 0, 0, 0)";
          // Soft 2-hop syndicate hint when hovering a HIGH-risk account: show other HIGH-risk accounts touching the same shared bridges
          if (hov.raw.riskLevel === "HIGH") {
            const sharedBridgeHit =
              (hov.neighbors.has(s.id) && t.raw.riskLevel === "HIGH") ||
              (hov.neighbors.has(t.id) && s.raw.riskLevel === "HIGH");
            if (sharedBridgeHit) return "rgba(220, 38, 38, 0.28)";
          }
          return "rgba(176, 172, 164, 0.16)";
        }
        const actId = activeIdRef.current;
        if (actId && (s.id === actId || t.id === actId)) {
          return rgbaFor(link.raw.riskLevel, 0.72);
        }
        return rgbaFor(link.raw.riskLevel, link.raw.riskLevel === "HIGH" ? 0.34 : 0.22);
      })
      .linkWidth((link) => {
        const s = link.source as FGNode;
        const t = link.target as FGNode;
        const hov = hoveredRef.current;
        if (hov && (s.id === hov.id || t.id === hov.id)) return link.width * 1.45;
        return link.width;
      })
      // Hover-exclusive dynamic flowing money particles (calm & crisp by default, alive on hover!)
      .linkDirectionalParticles((link) => {
        const hov = hoveredRef.current;
        if (!hov) return 0;
        const s = link.source as FGNode;
        const t = link.target as FGNode;
        if (!matchesFilter(s.raw) || !matchesFilter(t.raw)) return 0;
        return s.id === hov.id || t.id === hov.id ? link.particleCount : 0;
      })
      .linkDirectionalParticleSpeed((link) => link.particleSpeed)
      // Custom glowing comet-droplet particle painter colored by TRUE money flow direction (Teal=IN, Crimson=OUT, Amber=BOTH)
      .linkDirectionalParticleCanvasObject((x, y, link, ctx, globalScale) => {
        const fc = flowColorFor(link.raw.direction);
        const coreR = Math.max(2.8, Math.min(5.2, link.width * 1.15)) / Math.sqrt(globalScale);
        ctx.save();
        const grad = ctx.createRadialGradient(x, y, 0, x, y, coreR * 2.8);
        grad.addColorStop(0, fc.rgba(0.95));
        grad.addColorStop(0.45, fc.rgba(0.42));
        grad.addColorStop(1, fc.rgba(0));
        ctx.beginPath();
        ctx.arc(x, y, coreR * 2.8, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(x, y, coreR, 0, Math.PI * 2);
        ctx.fillStyle = fc.solid;
        ctx.fill();
        ctx.beginPath();
        ctx.arc(x, y, coreR * 0.46, 0, Math.PI * 2);
        ctx.fillStyle = "#FFFFFF";
        ctx.fill();
        ctx.restore();
      })
      .linkCanvasObjectMode(() => "after")
      .linkCanvasObject((link, ctx, globalScale) => {
        const hov = hoveredRef.current;
        if (!hov) return;
        const s = link.source as FGNode;
        const t = link.target as FGNode;
        if (s.id !== hov.id && t.id !== hov.id) return;
        if (!matchesFilter(s.raw) || !matchesFilter(t.raw)) return;
        if (s.x == null || s.y == null || t.x == null || t.y == null) return;

        // Read force-graph's EXACT internal quadratic control point so artery, dash stream, arrowhead, and particles share ONE curve!
        const cp = link.__controlPoints;
        const cpx = cp ? cp[0] : (s.x + t.x) / 2;
        const cpy = cp ? cp[1] : (s.y + t.y) / 2;

        const fc = flowColorFor(link.raw.direction);
        const now = performance.now();

        // 1) Soft luminous base artery track (replaces force-graph's default stroke cleanly — ZERO double lines)
        ctx.save();
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        if (cp) ctx.quadraticCurveTo(cpx, cpy, t.x, t.y);
        else ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = fc.rgba(0.24);
        ctx.lineWidth = Math.max(3.2, link.width * 1.9);
        ctx.lineCap = "round";
        ctx.stroke();

        // 2) Animated liquid flowing dash stream moving from source -> target (matches physical particle direction!)
        ctx.beginPath();
        ctx.moveTo(s.x, s.y);
        if (cp) ctx.quadraticCurveTo(cpx, cpy, t.x, t.y);
        else ctx.lineTo(t.x, t.y);
        ctx.strokeStyle = fc.rgba(0.92);
        ctx.lineWidth = Math.max(1.8, link.width * 1.08);
        ctx.lineCap = "round";
        const dashLen = 11 / Math.sqrt(globalScale);
        const gapLen = 8 / Math.sqrt(globalScale);
        ctx.setLineDash([dashLen, gapLen]);
        ctx.lineDashOffset = -(now * 0.05) % (dashLen + gapLen);
        ctx.stroke();
        ctx.restore();

        // 3) Crisp directional arrowhead(s) along the curve showing money IN vs OUT vs BOTH
        const arrowSize = Math.max(7, Math.min(11, link.width * 2.4)) / Math.sqrt(globalScale);
        drawBezierArrow(ctx, s.x, s.y, t.x, t.y, cp, 0.76, arrowSize, fc.solid, false);
        if (link.raw.direction === "BOTH") {
          drawBezierArrow(ctx, s.x, s.y, t.x, t.y, cp, 0.24, arrowSize * 0.9, fc.solid, true);
        }

        // 4) Crisp floating directional yuan amount pill positioned along the exact curve
        const u = 0.5;
        const omt = 1 - u;
        const lx = cp ? omt * omt * s.x + 2 * omt * u * cpx + u * u * t.x : (s.x + t.x) / 2;
        const ly = cp ? omt * omt * s.y + 2 * omt * u * cpy + u * u * t.y : (s.y + t.y) / 2;

        const text = fc.tag + compactYuan(link.raw.totalAmount);
        const fontSize = Math.max(9.5, 11 / Math.sqrt(globalScale));
        ctx.save();
        ctx.font = `700 ${fontSize}px "JetBrains Mono", "PingFang SC", sans-serif`;
        const tw = ctx.measureText(text).width;
        const padX = 5.5 / Math.sqrt(globalScale);
        const padY = 2.6 / Math.sqrt(globalScale);
        const bw = tw + padX * 2;
        const bh = fontSize + padY * 2;
        drawRoundedRect(ctx, lx - bw / 2, ly - bh / 2, bw, bh, bh / 2);
        ctx.fillStyle = "rgba(255, 255, 255, 0.97)";
        ctx.fill();
        ctx.strokeStyle = fc.solid;
        ctx.lineWidth = 1.2 / globalScale;
        ctx.stroke();
        ctx.fillStyle = fc.solid;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(text, lx, ly + 0.4);
        ctx.restore();
      })
      .nodeCanvasObject((node, ctx, globalScale) => {
        if (node.x == null || node.y == null) return;
        const raw = node.raw;
        const isBridge = raw.kind === "BRIDGE";
        const color = colorFor(raw.riskLevel);
        const vis = matchesFilter(raw);
        const hov = hoveredRef.current;
        const isHovered = hov?.id === node.id;
        const isNeighbor = hov ? hov.neighbors.has(node.id) : false;
        // 2-hop high-risk accomplice detection when hovering a HIGH-risk account
        const isTwoHopAccomplice = Boolean(
          hov &&
            !isHovered &&
            !isNeighbor &&
            hov.raw.riskLevel === "HIGH" &&
            raw.riskLevel === "HIGH" &&
            [...hov.neighbors].some((bid) => node.neighbors.has(bid)),
        );
        const isActive = activeIdRef.current === node.id;
        const isAttached = attachedSetRef.current.has(node.id);
        const isMutedByHover = Boolean(hov && !isHovered && !isNeighbor && !isTwoHopAccomplice);
        const isGrayed = !vis || isMutedByHover;

        const alpha = !vis ? 0.2 : isMutedByHover ? 0.36 : isTwoHopAccomplice ? 0.62 : 1;
        const r = node.radius * (isHovered ? 1.16 : 1);

        ctx.save();
        ctx.globalAlpha = alpha;

        // Animated pulsing radar ripple around the currently hovered node
        if (isHovered && !isGrayed) {
          const phase = (performance.now() % 1400) / 1400;
          const rippleR = r + 4 + phase * 18;
          ctx.beginPath();
          ctx.arc(node.x, node.y, rippleR, 0, Math.PI * 2);
          ctx.strokeStyle = rgbaFor(raw.riskLevel, (1 - phase) * 0.55);
          ctx.lineWidth = 2.2 / Math.sqrt(globalScale);
          ctx.stroke();
        }

        // Soft glowing aura behind focal, hovered, or high-risk large nodes
        if (!isGrayed && (isHovered || isActive || isAttached || (!hov && raw.riskLevel === "HIGH" && r >= 18))) {
          ctx.beginPath();
          ctx.arc(node.x, node.y, r + (isHovered || isActive ? 8 : 5), 0, Math.PI * 2);
          ctx.fillStyle = softTintFor(raw.riskLevel);
          ctx.fill();
        }

        // Main circular node with subtle editorial shadow
        ctx.shadowColor = isGrayed
          ? "transparent"
          : isHovered || isActive
            ? rgbaFor(raw.riskLevel, 0.34)
            : "rgba(22, 22, 21, 0.12)";
        ctx.shadowBlur = isGrayed ? 0 : isHovered || isActive ? 16 : 7;
        ctx.shadowOffsetY = isGrayed ? 0 : 2;

        ctx.beginPath();
        ctx.arc(node.x, node.y, r, 0, Math.PI * 2);
        if (isBridge) {
          ctx.fillStyle = isGrayed ? "#E2DFD7" : isHovered || isAttached ? "#475569" : "#EAE7DF";
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = (isHovered || isAttached ? 2.8 : 2.0) / Math.sqrt(globalScale);
          ctx.strokeStyle = isGrayed ? "#D4D0C7" : isHovered || isAttached ? "#1E293B" : "#94A3B8";
          ctx.stroke();

          ctx.beginPath();
          ctx.arc(node.x, node.y, Math.max(2.6, r * 0.24), 0, Math.PI * 2);
          ctx.fillStyle = isGrayed ? "#B8B3A8" : isHovered || isAttached ? "#FFFFFF" : "#64748B";
          ctx.fill();
        } else {
          ctx.fillStyle = isGrayed ? "#CFCBC2" : color;
          ctx.fill();
          ctx.shadowBlur = 0;
          ctx.lineWidth = (isActive || isHovered ? 3.2 : 2.2) / Math.sqrt(globalScale);
          ctx.strokeStyle = isGrayed ? "#ECE9E2" : "#FFFFFF";
          ctx.stroke();

          if (!isGrayed) {
            ctx.beginPath();
            ctx.arc(node.x - r * 0.24, node.y - r * 0.26, r * 0.25, 0, Math.PI * 2);
            ctx.fillStyle = "rgba(255, 255, 255, 0.26)";
            ctx.fill();
          }

          if (r >= 13.5) {
            ctx.fillStyle = isGrayed ? "#7A766E" : textOnColor(raw.riskLevel);
            ctx.font = `800 ${Math.max(9.5, r * 0.58)}px "JetBrains Mono", sans-serif`;
            ctx.textAlign = "center";
            ctx.textBaseline = "middle";
            ctx.fillText(String(Math.round((raw.riskScore ?? 0) * 100)), node.x, node.y + 0.6);
          }
        }

        if (isAttached && !isGrayed) {
          const bx = node.x + r * 0.72;
          const by = node.y - r * 0.72;
          ctx.beginPath();
          ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
          ctx.fillStyle = "#161615";
          ctx.fill();
          ctx.strokeStyle = "#FFFFFF";
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.fillStyle = "#FFFFFF";
          ctx.font = `800 9.5px sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText("✓", bx, by + 0.6);
        }

        const showLabel =
          !isGrayed && (isHovered || isNeighbor || isActive || isAttached || (globalScale > 2.1 && vis));
        if (showLabel) {
          const label = isBridge
            ? `对手${raw.shortLabel}`
            : `${raw.shortLabel} · ${Math.round((raw.riskScore ?? 0) * 100)}分`;
          const fontSize = Math.max(9, (isHovered || isActive ? 11.5 : 10) / Math.sqrt(globalScale));
          ctx.font = `700 ${fontSize}px "PingFang SC", "Microsoft YaHei UI", sans-serif`;
          const tw = ctx.measureText(label).width;
          const px = 6 / Math.sqrt(globalScale);
          const py = 2.6 / Math.sqrt(globalScale);
          const bw = tw + px * 2;
          const bh = fontSize + py * 2;
          const ly = node.y + r + bh * 0.72 + 2;

          drawRoundedRect(ctx, node.x - bw / 2, ly - bh / 2, bw, bh, bh / 2);
          ctx.fillStyle = isHovered || isActive ? "#161615" : "rgba(255, 255, 255, 0.94)";
          ctx.fill();
          ctx.strokeStyle = isHovered || isActive ? "#161615" : "#DCD7CD";
          ctx.lineWidth = 0.9 / globalScale;
          ctx.stroke();

          ctx.fillStyle = isHovered || isActive ? "#FFFFFF" : "#161615";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillText(label, node.x, ly + 0.4);
        }

        ctx.restore();
      })
      .nodePointerAreaPaint((node, paintColor, ctx) => {
        if (node.x == null || node.y == null) return;
        ctx.fillStyle = paintColor;
        ctx.beginPath();
        ctx.arc(node.x, node.y, node.radius + 5, 0, Math.PI * 2);
        ctx.fill();
      });

    const charge = fg.d3Force("charge");
    if (charge && typeof charge.strength === "function") charge.strength(-340);
    const linkForce = fg.d3Force("link");
    if (linkForce && typeof linkForce.distance === "function") linkForce.distance(102);

    // Paint subtle editorial dot-grid + layout-specific architectural guides (concentric rings / column bands)
    fg.onRenderFramePre((ctx, globalScale) => {
      const { width, height } = ctx.canvas;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = "#FAF8F4";
      ctx.fillRect(0, 0, width, height);
      ctx.fillStyle = "rgba(180, 173, 158, 0.26)";
      const step = 28;
      for (let x = 14; x < width; x += step) {
        for (let y = 14; y < height; y += step) {
          ctx.fillRect(x, y, 1.5, 1.5);
        }
      }
      ctx.restore();

      // World-space architectural guides for Radial Bullseye and 3-Column Layered views
      if (layoutRef.current === "radial") {
        ctx.save();
        const rings = [
          { r: 196, color: "rgba(220, 38, 38, 0.16)", fill: "rgba(220, 38, 38, 0.03)" },
          { r: 306, color: "rgba(148, 163, 184, 0.22)", fill: "none" },
          { r: 468, color: "rgba(16, 185, 129, 0.16)", fill: "none" },
        ];
        for (const ring of rings) {
          ctx.beginPath();
          ctx.arc(0, 0, ring.r, 0, Math.PI * 2);
          if (ring.fill !== "none") {
            ctx.fillStyle = ring.fill;
            ctx.fill();
          }
          ctx.setLineDash([6 / globalScale, 6 / globalScale]);
          ctx.strokeStyle = ring.color;
          ctx.lineWidth = 1.4 / globalScale;
          ctx.stroke();
        }
        ctx.restore();
      } else if (layoutRef.current === "layered") {
        ctx.save();
        const bands = [
          { x: -450, w: 185, fill: "rgba(220, 38, 38, 0.035)", title: "高风险账户群", color: "#DC2626" },
          { x: -84, w: 168, fill: "rgba(148, 163, 184, 0.06)", title: "外部资金通道", color: "#64748B" },
          { x: 270, w: 195, fill: "rgba(16, 185, 129, 0.035)", title: "中 / 低风险账户群", color: "#059669" },
        ];
        for (const b of bands) {
          drawRoundedRect(ctx, b.x, -332, b.w, 646, 18);
          ctx.fillStyle = b.fill;
          ctx.fill();
          ctx.fillStyle = b.color;
          ctx.font = `700 ${13 / Math.sqrt(globalScale)}px "PingFang SC", sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(b.title, b.x + b.w / 2, -304);
        }
        ctx.restore();
      }
    });

    fg.graphData({ nodes: graphPayload.nodes, links: graphPayload.links });
    applyGraphLayout(graphPayload.nodes, layoutRef.current, fg);

    let lastW = 0;
    let lastH = 0;
    const fitSize = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.round(rect.width);
      const h = Math.round(rect.height);
      if (w > 40 && h > 40 && (Math.abs(w - lastW) >= 2 || Math.abs(h - lastH) >= 2)) {
        lastW = w;
        lastH = h;
        fg.width(w).height(h);
      }
    };
    fitSize();
    const ro = new ResizeObserver(fitSize);
    ro.observe(el);

    const fitTimer = window.setTimeout(() => {
      fg.zoomToFit(320, 42);
    }, 120);

    (el as HTMLDivElement & { __fg?: ForceGraph<FGNode, FGLink> }).__fg = fg;
    graphRef.current = fg;

    return () => {
      window.clearTimeout(fitTimer);
      ro.disconnect();
      fg._destructor();
      graphRef.current = null;
    };
  }, [graphPayload]);

  const inspectNode =
    hoveredNode ??
    network.nodes.find((n) => n.id === activeAccountId) ??
    network.nodes.find((n) => n.id === network.defaultFocusId) ??
    network.nodes[0];
  const inspectAttached = inspectNode ? toAttached(inspectNode) : null;
  const isInspectAttached = inspectNode ? attachedIds.includes(inspectNode.id) : false;

  return (
    <section className="panel sc-graph-stage" aria-label="多账户资金关系知识图谱">
      <div className="sc-graph-head">
        <div className="sc-graph-title">
          <span className="sc-ico-badge">
            <Network size={20} />
          </span>
          <div>
            <h2>多账户资金关系图谱</h2>
            <span>悬停触发动态资金流水高亮 · 点击账户直连右侧 AI 研判</span>
          </div>
        </div>
        <div className="sc-graph-head-right">
          {/* 3 Switchable Graph Styles */}
          <div className="sc-mini-switch" role="group" aria-label="切换图谱布局样式">
            <button
              type="button"
              className={layout === "force" ? "is-on" : ""}
              onClick={() => setLayout("force")}
              title="力导向星群图谱"
            >
              <Sparkles size={12} /> 星群
            </button>
            <button
              type="button"
              className={layout === "radial" ? "is-on" : ""}
              onClick={() => setLayout("radial")}
              title="风险同心圆靶图"
            >
              <CircleDot size={12} /> 同心圆
            </button>
            <button
              type="button"
              className={layout === "layered" ? "is-on" : ""}
              onClick={() => setLayout("layered")}
              title="三列资金拓扑流"
            >
              <Columns3 size={12} /> 三列流
            </button>
          </div>

          <div className="sc-mini-switch" role="group" aria-label="筛选图谱风险层级">
            <button type="button" className={filter === "ALL" ? "is-on" : ""} onClick={() => setFilter("ALL")}>
              全部
            </button>
            <button type="button" className={filter === "HIGH" ? "is-on" : ""} onClick={() => setFilter("HIGH")}>
              高危
            </button>
            <button
              type="button"
              className={filter === "CONTRAST" ? "is-on" : ""}
              onClick={() => setFilter("CONTRAST")}
            >
              对比
            </button>
          </div>

          {activeAccountId && (
            <button
              type="button"
              className="sc-ghost-link"
              onClick={() => onDeepDive(activeAccountId)}
              title="查看当前账户完整流水表"
            >
              明细 <ArrowUpRight size={14} />
            </button>
          )}
        </div>
      </div>

      <div className="sc-graph-canvas sc-fg-canvas">
        <div className="sc-graph-legend">
          <span>
            <i style={{ background: "#DC2626" }} />
            高风险 ({network.highCount})
          </span>
          <span>
            <i style={{ background: "#F59E0B" }} />
            中风险 ({network.mediumCount})
          </span>
          <span>
            <i style={{ background: "#10B981" }} />
            低风险 ({network.lowCount})
          </span>
          <span>
            <i className="is-ring" />
            外部关联户 ({network.bridgeCount})
          </span>
        </div>
        <div className="sc-graph-hint">圆大小 / 线粗 = 资金量</div>

        {hoveredNode && (
          <div className="sc-flow-pill-legend" aria-label="当前悬停流向色标">
            <span>
              <i style={{ background: "#0D9488" }} />
              转入
            </span>
            <span>
              <i style={{ background: "#DC2626" }} />
              转出
            </span>
            <span>
              <i style={{ background: "#D97706" }} />
              双向
            </span>
          </div>
        )}

        {/* Live 2D ForceGraph Canvas Mount */}
        <div ref={hostRef} className="sc-fg-host" aria-label="力导向知识图谱画布" />

        {/* Sleek Floating Zoom Controls */}
        <div className="sc-fg-controls" role="group" aria-label="画布缩放控制">
          <button
            type="button"
            aria-label="放大图谱"
            onClick={() => {
              const fg = graphRef.current;
              if (fg) fg.zoom(fg.zoom() * 1.32, 220);
            }}
          >
            <ZoomIn size={15} />
          </button>
          <button
            type="button"
            aria-label="缩小图谱"
            onClick={() => {
              const fg = graphRef.current;
              if (fg) fg.zoom(fg.zoom() / 1.32, 220);
            }}
          >
            <ZoomOut size={15} />
          </button>
          <button
            type="button"
            aria-label="重置居中视图"
            onClick={() => graphRef.current?.zoomToFit(320, 44)}
          >
            <Maximize2 size={14} />
          </button>
        </div>
      </div>

      {/* Live Hover / Selected Node Inspector Dock */}
      {inspectNode && inspectAttached && (
        <div
          className={
            "sc-node-dock is-" +
            (inspectNode.riskLevel === "BRIDGE" ? "bridge" : inspectNode.riskLevel.toLowerCase())
          }
        >
          <div className="sc-node-dock-info">
            <span
              className={
                "sc-dock-ico is-" +
                (inspectNode.riskLevel === "BRIDGE" ? "bridge" : inspectNode.riskLevel.toLowerCase())
              }
            >
              {inspectNode.riskLevel === "HIGH" ? (
                <ShieldAlert size={20} />
              ) : inspectNode.riskLevel === "MEDIUM" ? (
                <AlertTriangle size={20} />
              ) : inspectNode.riskLevel === "LOW" ? (
                <ShieldCheck size={20} />
              ) : (
                <ArrowLeftRight size={20} />
              )}
            </span>
            <div>
              <strong>
                {inspectNode.riskLevel === "BRIDGE"
                  ? `外部关联账户 ${inspectNode.shortLabel}（未评级）`
                  : `${riskNames[inspectNode.riskLevel]}账户 ${inspectNode.shortLabel}（${probability(inspectNode.riskScore ?? 0)}）`}
              </strong>
              <small>
                {inspectNode.riskLevel === "BRIDGE" ? (
                  <>
                    聚合往来 <b className="mono">{compactYuan(inspectNode.totalVolume)}</b> · 连接{" "}
                    <b>{inspectNode.connectedTotalCount}</b> 个账户（含{" "}
                    <b style={{ color: "#DC2626" }}>{inspectNode.connectedHighCount} 户高危</b>）
                  </>
                ) : (
                  <>
                    流水总额 <b className="mono">{compactYuan(inspectNode.totalVolume)}</b> ·{" "}
                    {number(inspectNode.txCount)} 笔
                    {inspectNode.equalPairCount > 0 ? ` · 10分钟原额转出 ${inspectNode.equalPairCount} 组` : ""}
                    {inspectNode.balMedian != null ? ` · 余额中位数 ${compactYuan(inspectNode.balMedian)}` : ""}
                  </>
                )}
              </small>
            </div>
          </div>
          <div className="sc-node-dock-actions">
            <button
              type="button"
              className={"sc-dock-btn" + (isInspectAttached ? " is-selected" : "")}
              onClick={() => onAttachNode(inspectAttached)}
            >
              {isInspectAttached ? "✓ 已在对话框" : "+ 加入对话框"}
            </button>
            <button
              type="button"
              className={
                "sc-dock-btn is-primary is-tone-" +
                (inspectNode.riskLevel === "BRIDGE" ? "bridge" : inspectNode.riskLevel.toLowerCase())
              }
              onClick={() => onAskNodeNow(inspectNode, inspectAttached)}
            >
              <Send size={14} /> 立即问 AI
            </button>
          </div>
        </div>
      )}
    </section>
  );
});
