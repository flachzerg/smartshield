## Why

现有后端已严格跑通 DCIC 2023 全量数据清洗、27 维可解释特征、留出验证集 LightGBM/TreeSHAP 与五模块 API，但在课程路演演示中仍有六处可由后端补强的体验与口径短板：在线研判正文出现未格式化长小数且未注入已核验的等额收付配对、离线外呼话术未动态结合流水证据、大盘缺少重尾稳健口径与阈值权衡曲线、高危沙盒场景硬编码绑定单一账户、缺少短窗口 SHAP 增量对比与资金图谱异常细粒度元数据，以及排查队列缺少聚合计数与演示复位能力。

## What Changes

- 升级 `investigation-copilot`：向模型提供格式化指标与服务端核验的 `verifiedEqualPairs`，精炼 STR 研判提示词并让离线兜底模式动态生成带 `[[TX_xxxxxx]]` 引用的针对性外呼话术。
- 升级 `account-evidence`：补齐 27 维特征的精炼中文短风险标签（`headlineTags`、`shortTag`、`formattedValue`），并在 1-hop 资金图谱节点/边补充中心期末余额与异常原因细粒度统计。
- 升级 `risk-sandbox`：新增动态三剧本预设接口 `GET /api/v1/sandbox/presets`，扩展模拟响应返回 `shapDeltas`（标明短窗口特征增量），并在 `/cases` 提供经模型实测的靶子账户池 `sandboxTargets`。
- 升级 `risk-dashboard`：扩展 `/dashboard/roi` 返回 ROI 收益成本比、净止损收益、Top-1 占比与截尾稳健止损口径及 17 点阈值权衡曲线 `curve`；扩展 `/cases` 返回案例 A/B 速览指标 `caseSummaries`。
- 升级 `account-queue`：扩展 `/accounts` 返回多维计数 `facets`，并新增本地演示处置状态复位接口 `POST /api/v1/demo/reset-actions`。

## Capabilities

### New Capabilities

无。所有增强均在现有五大能力边界内向后兼容扩展。

### Modified Capabilities

- `investigation-copilot`：格式化研判上下文、核验配对注入与动态证据驱动的离线话术。
- `account-evidence`：结构化短风险徽章、带单位展示值与 1-hop 资金图谱异常细节元数据。
- `risk-sandbox`：任意低风险账户动态攻防剧本、SHAP 增量归因与验证靶子池。
- `risk-dashboard`：阈值权衡曲线、重尾稳健止损口径、ROI 比率与双案例核心反差摘要。
- `account-queue`：筛选计数聚合与本地演示处置状态一键重置。

## Impact

仅涉及 `smartshield/backend/` 的 schema、service、路由、单测与回归验证脚本，所有新增响应字段保持向后兼容，不改动离线训练模型产物、固定分级阈值（0.35 / 0.65）或已有公开字段含义。
