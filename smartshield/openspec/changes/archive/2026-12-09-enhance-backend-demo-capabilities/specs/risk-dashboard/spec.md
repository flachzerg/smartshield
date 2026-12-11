## ADDED Requirements

### Requirement: 阈值权衡曲线与重尾稳健止损口径

系统 SHALL 在 `GET /api/v1/dashboard/roi` 响应中向后兼容地补充净止损收益（`netBenefit`）、投入产出比（`roiRatio`，复核成本为零时为 `null`）、命中正例最大单户占比（`top1InterceptedShare`）、基于验证集 P95 封顶的稳健止损估算（`trimmedInterceptedAmount`）及 0.10 至 0.90 步长 0.05 的 17 点策略权衡曲线（`curve`）。

#### Scenario: 核对曲线一致性与重尾截尾约束

- **WHEN** 请求 `threshold=0.65` 且 `unit_cost=200` 的大盘 ROI 回测
- **THEN** `curve` 中 `threshold=0.65` 的节点与主响应指标完全一致，`trimmedInterceptedAmount <= interceptedAmount`，且 `0 <= top1InterceptedShare <= 1`

### Requirement: 双案例对比速览摘要

系统 SHALL 在 `GET /api/v1/cases` 响应中向后兼容地补充案例 A 与案例 B 的核心反差摘要（`caseSummaries`），包含风险分、风险等级、真标签、交易笔数、活跃天数、10 分钟等额收付组数、余额中位数、凌晨占比、出账总额与精炼短标签。

#### Scenario: 核对双案例速览与单户详情对账

- **WHEN** 请求 `/api/v1/cases` 与对应账户的 `/api/v1/accounts/{id}`
- **THEN** `caseSummaries.caseA` 与 `caseSummaries.caseB` 的所有统计指标与单户详情严格一致
