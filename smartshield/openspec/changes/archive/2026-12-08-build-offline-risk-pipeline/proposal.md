## Why

工作台的阈值回测、单户研判和资金图都依赖同一批账户、流水和模型输出。先实现定稿设计第 2、3、5.1 节中的离线管线，使后续服务可以从真实可复算的数据启动。

## What Changes

- 从四张原表读取全量数据，核验账户关系、交易方向、签名金额及同秒排序。
- 建立离线训练与在线重算可共用的账户特征，保留等额收付证据和绝对出账金额。
- 落实账户级分层留出、LightGBM 训练、全量概率及 TreeSHAP 预计算，发布可供后端只读加载的一组成套产物。
- 本变更交付 Python 命令行和验收测试。工作台 API、前端、Copilot 和交互沙盒由后续变更消费这些产物。

## Capabilities

### New Capabilities

- `offline-risk-pipeline` 提供从 DCIC 原始数据到可核对的账户特征、模型和归因结果的可复现入口。

### Modified Capabilities

无。

## Impact

新增 `smartshield/backend/` 与 Demo 运行说明。数据准备沿用课程 Python、pandas 和 NumPy；完整构建使用 LightGBM、SHAP、scikit-learn、PyArrow。原始数据继续保存在 `bank_fraud/data/`。
