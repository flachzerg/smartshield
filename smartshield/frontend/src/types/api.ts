export type RiskLevel = "HIGH" | "MEDIUM" | "LOW";
export type ActionStatus = "PENDING" | "FROZEN" | "GRAYLIST" | "FALSE_POSITIVE";
export type DataSplit = "VAL" | "TEST";

export interface AccountItem {
  accountId: string;
  split: DataSplit;
  riskScore: number;
  riskLevel: RiskLevel;
  actionStatus: ActionStatus;
  txCount: number;
  outgoingAmount: number;
}

export interface QueueFacets {
  bySplit?: Record<string, number>;
  byRiskLevel?: Record<string, number>;
  byActionStatus?: Record<string, number>;
}

export interface AccountPage {
  items: AccountItem[];
  total: number;
  page: number;
  pageSize: number;
  facets?: QueueFacets;
}

export interface CaseSummary {
  accountId: string;
  riskScore: number;
  riskLevel: RiskLevel;
  trueLabel?: 0 | 1 | null;
  txCount: number;
  activeDays: number;
  equalPairCount: number;
  balMedian: number;
  nightTxRatio: number;
  outgoingAmount: number;
  headlineTags?: string[];
}

export interface SandboxTarget {
  accountId: string;
  baselineScore: number;
  txCount: number;
  closingBalance: number;
  projectedScore: number;
}

export interface CaseIds {
  caseA: string;
  caseB: string;
  caseSandbox: string;
  caseHighSandbox?: { accountId: string; transactions: SimTransaction[] } | null;
  caseSummaries?: Record<string, CaseSummary>;
  sandboxTargets?: SandboxTarget[];
}

export interface ShapFeature {
  featureKey: string;
  displayName: string;
  rawValue: number | string;
  shapValue: number;
  riskTag?: string | null;
  shortTag?: string | null;
  formattedValue?: string | null;
}

export interface ShapDelta {
  featureKey: string;
  displayName: string;
  oldRawValue: number | string;
  newRawValue: number | string;
  oldShap: number;
  newShap: number;
  deltaShap: number;
  isShortWindow: boolean;
}

export interface TransactionRecord {
  txId: string;
  shortId: string;
  date: string;
  time: string;
  amount: number;
  rawAmount: number;
  balanceAfter: number;
  direction: "IN" | "OUT";
  counterpartyId: string;
  anomalyTags: string[];
  sourceRow?: number | null;
  isSimulated?: boolean;
}

export interface FundGraphNode {
  id: string;
  label: string;
  totalAmount: number;
  txCount: number;
  role: "CENTER" | "IN_PEER" | "OUT_PEER" | "OTHER_AGG";
  closingBalance?: number | null;
  anomalyTxCount?: number;
}

export interface FundGraphEdge {
  id: string;
  source: string;
  target: string;
  txCount: number;
  totalAmount: number;
  isAnomaly: boolean;
  nightTxCount?: number;
  equalPairCount?: number;
  anomalyReasons?: string[];
}

export interface FundGraph {
  nodes: FundGraphNode[];
  edges: FundGraphEdge[];
}

export interface ShowcaseNetworkNode {
  id: string;
  shortLabel: string;
  kind: "ACCOUNT" | "BRIDGE";
  riskLevel: "HIGH" | "MEDIUM" | "LOW" | "BRIDGE";
  riskScore: number | null;
  totalVolume: number;
  txCount: number;
  equalPairCount: number;
  nightTxRatio: number;
  balMedian: number | null;
  headlineTags: string[];
  connectedHighCount: number;
  connectedTotalCount: number;
}

export interface ShowcaseNetworkEdge {
  id: string;
  source: string;
  target: string;
  totalAmount: number;
  txCount: number;
  inAmount: number;
  outAmount: number;
  direction: "IN" | "OUT" | "BOTH";
  riskLevel: RiskLevel;
}

export interface ShowcaseNetwork {
  defaultFocusId: string;
  highCount: number;
  mediumCount: number;
  lowCount: number;
  bridgeCount: number;
  nodes: ShowcaseNetworkNode[];
  edges: ShowcaseNetworkEdge[];
}

export interface PairLeg {
  txId: string;
  sourceRow?: number | null;
}

export interface EqualPair {
  incoming: PairLeg;
  outgoing: PairLeg;
  amount: number;
  elapsedSeconds: number;
}

export interface EqualPairEvidence {
  count: number;
  shapValue: number;
  absoluteRank: number;
  featureCount: number;
  pairs: EqualPair[];
}

export interface AccountDetail {
  accountId: string;
  split: DataSplit;
  trueLabel?: 0 | 1 | null;
  riskScore: number;
  riskLevel: RiskLevel;
  actionStatus: ActionStatus;
  profile: { openDate: string; branchId: string; gender: "M" | "F"; age: number };
  riskTags: string[];
  headlineTags?: string[];
  shapFeatures: ShapFeature[];
  equalPairEvidence: EqualPairEvidence;
  fundGraph: FundGraph;
  transactions: TransactionRecord[];
}

export interface SimTransaction {
  time: string;
  direction: "IN" | "OUT";
  amount: number;
  counterpartyId: string;
}

export interface SandboxPresetScenario {
  id: string;
  name: string;
  description: string;
  expectedPattern?: string;
  transactions: SimTransaction[];
}

export interface SandboxPresetsResponse {
  accountId: string;
  anchorDate: string;
  closingBalance: number;
  presets: SandboxPresetScenario[];
}

export interface Simulation {
  oldScore: number;
  newScore: number;
  computeMs: number;
  detail: AccountDetail;
  shapDeltas?: ShapDelta[];
}

export interface RiskBin {
  lower: number;
  upper: number;
  positive: number;
  negative: number;
}

export interface ThresholdPoint {
  threshold: number;
  alerts: number;
  tp: number;
  fp: number;
  precision: number;
  recall: number;
  interceptedAmount: number;
  reviewCost: number;
}

export interface Roi {
  threshold: number;
  unitCost: number;
  sampleSize: number;
  positives: number;
  alerts: number;
  tp: number;
  fp: number;
  precision: number;
  recall: number;
  interceptedAmount: number;
  reviewCost: number;
  bins: RiskBin[];
  roiRatio?: number | null;
  netBenefit?: number;
  top1InterceptedShare?: number;
  trimmedInterceptedAmount?: number;
  curve?: ThresholdPoint[];
}
