# risk-dashboard Specification

## Purpose
分析师在三百六十个有真实标签的留出账户上调整拦截阈值和单户复核成本，核对预警规模、精确率、召回率及历史出账估算，为课堂策略演示提供可复算的依据。

## Requirements

### Requirement: 留出集策略回测

系统 SHALL 仅对 VAL 按 riskScore ≥ threshold 计预警、TP、FP、精确率、召回率、TP 历史绝对出账合计和 FP×复核单价，返回固定风险概率分箱。

#### Scenario: 调节阈值

- **WHEN** 阈值为 0.10–0.90，单价默认为 200 元或设为零
- **THEN** 图表、预警和成本随输入更新；分箱合计为 360，空分母返回零，越界输入被拒绝

#### Scenario: 真实标签与小数成本

- **WHEN** 正常标签中的五户被预警，单价为 0.50 元
- **THEN** 复核成本显示 2.50 元；风险分箱按真实标签着色；参数切换或查询失败时，界面仅显示与当前请求匹配的统计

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

### Requirement: 策略预设、对数分布视图与双案例反差预览

工作台大盘 SHALL 提供风险概率分布直方图的线性与对数刻度切换、至少三档常用拦截阈值快捷预设、止损收益与复核成本的直观对比视图，并在双案例入口卡片展示案例 A 与案例 B 的核心反差指标。

#### Scenario: 切换刻度与策略预设

- **WHEN** 分析师在风控概览点击“对数刻度”切换或点击三档阈值预设胶囊
- **THEN** 概率分布直方图清晰呈现低频高危分箱分布，阈值参考线、拦截区高亮、KPI 指标与收益成本对比条同步更新
