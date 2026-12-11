## ADDED Requirements

### Requirement: 结构化短风险标签与带单位观测值

系统 SHALL 为全部 27 维模型特征提供精炼的中文业务短标签（4–8 字）与带业务单位的格式化展示值，并在单户详情中向后兼容地返回最多三项去重短标签（`headlineTags`），同时保留原有 `riskTags` 与原始数值字段。

#### Scenario: 核对高危与低风险账户的短标签

- **WHEN** 请求任意可见账户的详情接口
- **THEN** 每个 `shapFeatures` 条目均包含可读的 `formattedValue`，正向贡献特征包含 `shortTag`，`headlineTags` 最多返回三项不重复的短标签

### Requirement: 单跳资金图谱中心余额与异常明细元数据

系统 SHALL 在 1-hop 资金图谱的中心节点提供最后一笔交易后的期末余额（`closingBalance`），并在节点和有向边上提供异常笔数（`anomalyTxCount`）、凌晨交易笔数（`nightTxCount`）、等额配对笔数（`equalPairCount`）及异常原因列表（`anomalyReasons`），同时保持原有 Top-5 聚合与总金额笔数守恒。

#### Scenario: 核对长尾折叠与异常边明细

- **WHEN** 账户同时存在超过五名同向对手及凌晨或等额配对交易
- **THEN** 长尾聚合边正确汇总长尾对手的 `nightTxCount` 与 `equalPairCount`，中心节点返回真实期末余额，所有边的总金额与笔数仍与原流水守恒
