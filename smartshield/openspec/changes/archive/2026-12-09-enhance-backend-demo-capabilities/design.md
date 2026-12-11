## Context

本变更基于 `PRD & TDD.md` 与现已归档的 `deliver-risk-workbench`、`verify-classroom-demonstration` 基线推进，旨在补齐六项后端核心增强能力，为重设计后的现代金融风控工作台提供完整、可复核、无幻觉的数据接口支撑。

## Goals / Non-Goals

- **Goals**
  - 消除研判报告中的未格式化长小数与过度法务化的免责腔，确保在线与离线模式均输出专业 STR 研判意见及带真实流水引用的外呼话术。
  - 提供全量向后兼容的大盘策略权衡曲线、重尾截尾稳健口径、双案例对比摘要、短风险徽章、图谱异常明细、沙盒多剧本与 SHAP 增量归因。
  - 为路演彩排提供队列计数聚合与本地处置状态一键复位，同时保持 100% 真实模型推理与现有单测全绿。
- **Non-Goals**
  - 不重训 LightGBM 模型，不修改 27 维特征定义与 0.35 / 0.65 风险分级边界。
  - 不在后端引入外部数据库或新的 Python 运行时依赖。
  - 不改动前端界面（前端视觉与交互重设计在独立变更 `redesign-workbench-ui-for-demo` 中推进）。

## Decisions

1. **Task B1 · Copilot 格式化上下文与核验配对注入（`app/services/copilot.py`）**
   - `_report_context()` 补充可读展示字段：`riskScorePct`（如 `"97.4%"`）、`shapFeatures[].formattedValue`（带业务单位）与 `formattedShap`（`"+1.72"`），并从 `detail["equalPairEvidence"]["pairs"]` 筛选入/出流水短号均唯一可定位的 Top 3 组作为 `verifiedEqualPairs`（含 `amount`、`elapsedSeconds`、`incomingCitation`、`outgoingCitation`、`incomingTime`、`outgoingTime`）。
   - 将 `verifiedEqualPairs` 与 `transactions` 中的全部 `[[TX_xxxxxx]]` 一并纳入 `_checked_text()` 白名单，保持严格防幻觉校验。
   - 优化 `SYSTEM_PROMPT` 与离线 `_local_report()`：允许基于 `verifiedEqualPairs` 陈述已核实的等额收付事实，删除冗长免责腔，正文控制在 350–550 字；离线模式动态拼装 3 条结合当前账户具体时间、金额与 `[[TX_xxxxxx]]` 引用的外呼核实提问。
2. **Task B2 · 大盘权衡曲线、重尾稳健口径与双案例摘要（`app/services/workbench.py` + `app/schemas.py`）**
   - `GET /api/v1/dashboard/roi` 新增可选字段：`roiRatio`（`interceptedAmount / reviewCost`，分母为 0 时 `None`）、`netBenefit`、`top1InterceptedShare`（命中 TP 中最大单户占比）、`trimmedInterceptedAmount`（验证集出账额按 P95 封顶后的稳健止损额）及 `curve`（`0.10` 至 `0.90` 步长 `0.05` 共 17 个固定点的权衡曲线，含 `threshold`, `alerts`, `tp`, `fp`, `precision`, `recall`, `interceptedAmount`, `reviewCost`）。
   - `GET /api/v1/cases` 新增 `caseSummaries`（`"caseA"`, `"caseB"`），包含 `accountId`, `riskScore`, `riskLevel`, `trueLabel`, `txCount`, `activeDays`, `equalPairCount`, `balMedian`, `nightTxRatio`, `outgoingAmount`, `headlineTags`。
3. **Task B3 · 27 维特征短风险标签与带单位展示值（`app/services/evidence.py`）**
   - 为全部 27 个特征定义 4–8 字业务短标签（如 `10分钟等额快进快出`、`短时脉冲集中爆发`、`末24h突发异动`、`账户低沉淀过渡`、`凌晨高频活跃`、`对手方高度离散`、`高频整数大额`、`疑似小额试探` 等）。
   - `ShapFeature` 新增 `shortTag`（仅正向贡献返回）与 `formattedValue`；`Detail` 新增去重 Top 3 的 `headlineTags`，原 `riskTags` 保持兼容。
4. **Task B4 · 沙盒多剧本动态适配与 SHAP 增量归因（`app/services/scenarios.py` + `app/services/workbench.py`）**
   - 新增 `GET /api/v1/sandbox/presets?account_id={zhdh}`：仅限可见且历史非空的 `LOW` 风险账户，动态读取最后一笔流水余额 `closingBalance` 与次日锚定日期 `anchorDate`，返回三套预设剧本：`night_equal_pairs`（4 笔凌晨 5,000 元等额收付）、`sweep_and_mule`（期末余额 `> 0` 时首笔 `03:09:00` 先全额转出清零再接 4 笔凌晨等额收付）、`burst_round_split`（5 笔凌晨大额整数分散归集）。
   - `POST /api/v1/sandbox/simulate` 新增 `shapDeltas`（按 `abs(deltaShap)` 降序 Top 6，每项含 `featureKey`, `displayName`, `oldRawValue`, `newRawValue`, `oldShap`, `newShap`, `deltaShap`, `isShortWindow`）。
   - `GET /api/v1/cases` 通过惰性缓存补充 `sandboxTargets`（3–5 个经真实模型实测的低风险代表靶子户，含 `accountId`, `baselineScore`, `txCount`, `closingBalance`, `projectedScore`）。
5. **Task B5 · 1-hop 资金图谱异常细节与中心余额元数据（`app/services/evidence.py`）**
   - `GraphNode` 新增 `closingBalance`（仅 `CENTER` 节点）与 `anomalyTxCount`；`GraphEdge` 新增 `nightTxCount`、`equalPairCount`、`anomalyReasons`（如 `["10分钟等额收付", "凌晨交易"]`），长尾折叠边准确汇总并保持金额与笔数守恒。
6. **Task B6 · 队列聚合计数与演示处置一键复位（`app/services/workbench.py` + `app/main.py`）**
   - `GET /api/v1/accounts` 新增 `facets`（`bySplit`, `byRiskLevel`, `byActionStatus`）。
   - 新增 `POST /api/v1/demo/reset-actions` 原子清空本地 `state/actions.json` 与内存处置状态，返回 `{"resetCount": int}`，不触碰模型产物。

## Risks / Trade-offs

- DeepSeek 在线模型对提示词长度与字数要求存在轻微随机波动，需通过结构化格式约束与回归校验保证四节与三条编号话术稳定输出。
- 靶子账户池 `sandboxTargets` 若在启动时对过多账户做全量试算会增加启动耗时，应限定在已筛选的高潜力候选子集上惰性缓存（`@cached_property`）以确保启动时间不受影响。
