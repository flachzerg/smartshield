## Why

当前可复算 6,000 个账户的风险分数和证据。完成课程工作台需要让分析师在同一次操作中调节阈值、查看原流水、形成研判并验证模型对新交易的响应。

## What Changes

- F1 实现留出集阈值回测与实时成本测算，F2 提供带真实双案例和处置状态的排查队列。
- F3 联动账户 SHAP、单跳资金图和证据流水。F4 输出可引用的流式报告并确认处置。
- F5 复用既有特征、模型与 TreeSHAP 为临时场景重算，比较实际变化。
- 交付 FastAPI 服务、React 工作台、离线答辩模式、启动及端到端验收说明。

## Capabilities

### New Capabilities

- `risk-dashboard` 留出集策略回测。
- `account-queue` 排查、案例及处置。
- `account-evidence` 单户归因与资金证据。
- `investigation-copilot` 有证据引用的在线或离线研判。
- `risk-sandbox` 独立场景模拟。

### Modified Capabilities

无。复用既有 `offline-risk-pipeline`。

## Impact

服务启动时加载既有模型和 Parquet，浏览器通过同源 API 获取数据。风险处置仅作用于课程 Demo。依赖由 uv 与 npm 锁定。
