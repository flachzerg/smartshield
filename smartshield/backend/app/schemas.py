"""Typed HTTP input and output contracts for the SmartShield analyst workbench."""

from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StrictInt, StringConstraints, WithJsonSchema


RiskLevel = Literal["HIGH", "MEDIUM", "LOW"]
ActionStatus = Literal["PENDING", "FROZEN", "GRAYLIST", "FALSE_POSITIVE"]
DataSplit = Literal["VAL", "TEST"]
Identifier = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=128)]
MoneyAmount = Annotated[StrictInt | Annotated[Decimal, Field(strict=True)], Field(gt=0),
                        WithJsonSchema({"type": "number", "exclusiveMinimum": 0})]


class Input(BaseModel):
    """Reject unknown request properties and non-finite numbers."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class ActionRequest(Input):
    """Select one demo disposition for the addressed account."""

    status: ActionStatus


class ActionResult(BaseModel):
    """Return the saved action for synchronizing the UI."""

    accountId: str
    actionStatus: ActionStatus


class SimTransaction(Input):
    """Describe one temporary next-day transfer using its local wall-clock time."""

    time: str = Field(pattern=r"^(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d$")
    direction: Literal["IN", "OUT"]
    amount: MoneyAmount
    counterpartyId: Identifier


ScenarioRows = Annotated[list[SimTransaction], Field(min_length=1, max_length=5)]


class ScenarioRequest(Input):
    """Request an isolated scenario for a base account."""

    zhdh: Identifier
    transactions: ScenarioRows


class ReportRequest(Input):
    """Request a report using persisted or recomputed account evidence."""

    zhdh: Identifier
    transactions: ScenarioRows | None = None


class ChatTurn(Input):
    """Represent one completed analyst question and assistant answer."""

    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=12000)]


class ChatRequest(ReportRequest):
    """Ask a question scoped to the current account with up to six completed prior turns."""

    question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=2000)]
    history: list[ChatTurn] = Field(default_factory=list, max_length=6)


class Bin(BaseModel):
    """Count both holdout classes in a fixed score interval."""

    lower: float
    upper: float
    positive: int
    negative: int


class ThresholdPoint(BaseModel):
    """Describe a holdout operating point at the requested review cost."""

    threshold: float
    alerts: int
    tp: int
    fp: int
    precision: float
    recall: float
    interceptedAmount: float
    reviewCost: float


class Roi(BaseModel):
    """Expose threshold-dependent validation results and threshold-independent score bins."""

    threshold: float
    unitCost: float
    sampleSize: int
    positives: int
    alerts: int
    tp: int
    fp: int
    precision: float
    recall: float
    interceptedAmount: float
    reviewCost: float
    bins: list[Bin]
    roiRatio: float | None
    netBenefit: float
    top1InterceptedShare: float
    trimmedInterceptedAmount: float
    curve: list[ThresholdPoint]


class AccountItem(BaseModel):
    """Summarize an account visible in the analyst queue."""

    accountId: str
    split: DataSplit
    riskScore: float
    riskLevel: RiskLevel
    actionStatus: ActionStatus
    txCount: int
    outgoingAmount: float


class QueueFacets(BaseModel):
    """Count all matching rows before pagination."""

    bySplit: dict[str, int]
    byRiskLevel: dict[str, int]
    byActionStatus: dict[str, int]


class AccountPage(BaseModel):
    """Return one ordered page and the total after filtering."""

    facets: QueueFacets
    items: list[AccountItem]
    total: int
    page: int
    pageSize: int


class ScenarioTransfer(BaseModel):
    """Expose an editable example transfer as a JSON number in currency units."""

    time: str
    direction: Literal["IN", "OUT"]
    amount: float
    counterpartyId: str


class SandboxPreset(BaseModel):
    """Bind a verified example to its baseline account."""

    accountId: str
    transactions: list[ScenarioTransfer]


class PresetScenario(BaseModel):
    """Describe one editable scenario for the selected baseline."""

    id: str
    name: str
    description: str
    transactions: list[ScenarioTransfer]


class SandboxPresets(BaseModel):
    """Bind available scenarios to the historical closing balance and next day."""

    accountId: str
    anchorDate: str
    closingBalance: float
    presets: list[PresetScenario]


class SandboxTarget(BaseModel):
    """Report a validation account and its measured scenario score."""

    accountId: str
    txCount: int
    closingBalance: float
    baselineScore: float
    projectedScore: float
    presetId: str


class CaseSummary(BaseModel):
    """Return observed account measures for the two labeled demonstration cases."""

    accountId: str
    riskScore: float
    riskLevel: RiskLevel
    trueLabel: Literal[0, 1]
    txCount: int
    activeDays: int
    equalPairCount: int
    balMedian: float
    nightTxRatio: float
    outgoingAmount: float
    headlineTags: list[str]


class Cases(BaseModel):
    """Identify the verified positive and contrasting high-activity negative examples."""

    caseSummaries: dict[str, CaseSummary]
    sandboxTargets: list[SandboxTarget]
    caseA: str
    caseB: str
    caseSandbox: str
    caseHighSandbox: SandboxPreset | None = None


class ShapFeature(BaseModel):
    """Describe a feature observation and its signed raw-score contribution."""

    featureKey: str
    displayName: str
    rawValue: float | str
    shapValue: float
    formattedValue: str
    shortTag: str | None = None
    riskTag: str | None = None


class FlowCounts(BaseModel):
    """Count observed transfer legs, including overlapping anomaly reasons."""

    anomalyTxCount: int
    nightTxCount: int
    equalPairCount: int
    anomalyReasons: list[str]


class GraphNode(FlowCounts):
    """Represent the selected account, a directional peer or a folded tail."""

    id: str
    label: str
    totalAmount: float
    txCount: int
    closingBalance: float | None = None
    role: Literal["CENTER", "IN_PEER", "OUT_PEER", "OTHER_AGG"]


class GraphEdge(FlowCounts):
    """Aggregate the transfers in one directed connection."""

    id: str
    source: str
    target: str
    txCount: int
    totalAmount: float
    isAnomaly: bool


class Graph(BaseModel):
    """Represent directional one-hop fund movements."""

    nodes: list[GraphNode]
    edges: list[GraphEdge]


class Transaction(BaseModel):
    """Present the source transaction values and attached evidence signals."""

    txId: str
    shortId: str
    date: str
    time: str
    amount: float
    rawAmount: float
    balanceAfter: float
    direction: Literal["IN", "OUT"]
    counterpartyId: str
    anomalyTags: list[str]
    sourceRow: int | None = None
    isSimulated: bool = False


class Profile(BaseModel):
    """Return static attributes from the published account roster."""

    openDate: str
    branchId: str
    gender: Literal["M", "F"]
    age: int


class PairLeg(BaseModel):
    """Locate an exact ledger record by full ID and zero-based source row when historical."""

    txId: str
    sourceRow: int | None = None


class EqualPair(BaseModel):
    """Identify one matched incoming and outgoing record with its common amount and time gap."""

    incoming: PairLeg
    outgoing: PairLeg
    amount: float = Field(gt=0)
    elapsedSeconds: int = Field(gt=0, le=600)


class EqualPairEvidence(BaseModel):
    """Separate the observed pair count from its signed log-odds effect and magnitude rank."""

    count: int = Field(ge=0)
    shapValue: float
    absoluteRank: int = Field(ge=1)
    featureCount: int = Field(ge=1)
    pairs: list[EqualPair]


class Detail(BaseModel):
    """Combine model evidence, raw transactions and analyst disposition."""

    accountId: str
    split: DataSplit
    trueLabel: Literal[0, 1] | None = None
    profile: Profile
    riskScore: float
    riskLevel: RiskLevel
    actionStatus: ActionStatus
    headlineTags: list[str]
    riskTags: list[str]
    shapFeatures: list[ShapFeature]
    equalPairEvidence: EqualPairEvidence
    fundGraph: Graph
    transactions: list[Transaction]


class ShapDelta(BaseModel):
    """Compare one contribution and feature observation across the simulation."""

    featureKey: str
    displayName: str
    oldRawValue: float
    newRawValue: float
    oldShap: float
    newShap: float
    deltaShap: float
    isShortWindow: bool


class Simulation(BaseModel):
    """Return the measured model result and new evidence without changing the source account."""

    shapDeltas: list[ShapDelta]
    oldScore: float
    newScore: float
    computeMs: float
    detail: Detail


class ShowcaseNetworkNode(BaseModel):
    """Represent one real scored account or shared counterparty hub in the multi-account network."""

    id: str
    shortLabel: str
    kind: Literal["ACCOUNT", "BRIDGE"]
    riskLevel: Literal["HIGH", "MEDIUM", "LOW", "BRIDGE"]
    riskScore: float | None = None
    totalVolume: float
    txCount: int
    equalPairCount: int = 0
    nightTxRatio: float = 0.0
    balMedian: float | None = None
    headlineTags: list[str] = Field(default_factory=list)
    connectedHighCount: int = 0
    connectedTotalCount: int = 0


class ShowcaseNetworkEdge(BaseModel):
    """Aggregate real transfers between a scored account and a shared counterparty hub."""

    id: str
    source: str
    target: str
    totalAmount: float
    txCount: int
    inAmount: float
    outAmount: float
    direction: Literal["IN", "OUT", "BOTH"]
    riskLevel: RiskLevel


class ShowcaseNetwork(BaseModel):
    """Return an automatically selected real multi-account subgraph mixing high, medium and low risk."""

    defaultFocusId: str
    highCount: int
    mediumCount: int
    lowCount: int
    bridgeCount: int
    nodes: list[ShowcaseNetworkNode]
    edges: list[ShowcaseNetworkEdge]
