## 1. Copilot STR 专业化与短风险标签（Task B1 & B3）

- [x] 1.1 在 `app/services/evidence.py` 为 27 维特征补充 4–8 字精炼中文短标签 `shortTag`、带业务单位的 `formattedValue`，在 `Detail` 新增 `headlineTags`（最多 3 项去重），更新 `app/schemas.py` 保持向后兼容。
- [x] 1.2 在 `app/services/copilot.py` 的 `_report_context()` 格式化风险分、SHAP 与金额字段，并注入唯一可定位的 `verifiedEqualPairs`（Top 3），将其 citation 纳入 `_checked_text()` 白名单。
- [x] 1.3 优化 `SYSTEM_PROMPT` 与离线 `_local_report()`：精炼 STR 业务语态，消除原始长小数，使离线模式基于当前账户真实配对/异常流水动态生成 3 条带 `[[TX_xxxxxx]]` 引用的外呼核实话术。
- [x] 1.4 补充 `backend/tests/` 单测，验证案例 A、案例 B 与沙盒场景下的报告格式化、配对引用白名单与离线动态话术。

## 2. 沙盒多剧本动态适配与 SHAP 增量归因（Task B4）

- [x] 2.1 在 `app/services/scenarios.py` 与 `app/main.py` 新增 `GET /api/v1/sandbox/presets?account_id={zhdh}`，基于任意低风险账户实际末笔余额动态构造 3 套标准化攻防剧本（`night_equal_pairs`、`sweep_and_mule`、`burst_round_split`）。
- [x] 2.2 扩展 `POST /api/v1/sandbox/simulate` 响应，新增按 `abs(deltaShap)` 排序的 `shapDeltas`（Top 6，含 `oldRawValue`、`newRawValue`、`oldShap`、`newShap`、`deltaShap`、`isShortWindow`）。
- [x] 2.3 在 `Workbench.cases()` 中以惰性缓存补充经真实模型验证的 `sandboxTargets`（3–5 个低风险靶子账户及其基准分与剧本重算分）。
- [x] 2.4 补充沙盒单测，验证任意低风险账户动态剧本、SHAP 增量严格等于 `newShap - oldShap` 及历史只读隔离。

## 3. 大盘权衡曲线、重尾稳健口径、图谱元数据与队列复位（Task B2, B5 & B6）

- [x] 3.1 扩展 `Workbench.roi()` 与 `schemas.Roi`，新增 `roiRatio`、`netBenefit`、`top1InterceptedShare`、`trimmedInterceptedAmount` 及 17 点预计算权衡曲线 `curve`。
- [x] 3.2 扩展 `Workbench.cases()` 与 `schemas.Cases`，新增包含案例 A/B 核心反差指标的 `caseSummaries`。
- [x] 3.3 扩展 `app/services/evidence.py` 的 1-hop 资金图谱，为中心节点补充 `closingBalance`，为节点/边补充 `anomalyTxCount`、`nightTxCount`、`equalPairCount`、`anomalyReasons` 且保持金额笔数守恒。
- [x] 3.4 扩展 `Workbench.queue()` 返回 `facets` 计数，并新增 `POST /api/v1/demo/reset-actions` 原子清空本地处置记录。
- [x] 3.5 运行后端全量 `unittest`、`verify_workbench` 与 `openspec validate --all --strict`，确认零回归与全部契约达标。

## 验收记录

后端 43 项测试通过。实测版本提供 4 个沙盒靶子账户。使用已发布模型逐一提交各自剧本，核对风险分、SHAP 差值与历史隔离。正式接口各预热后重复 20 次，沙盒 HTTP p95 为 109.57 ms，核心重算 p95 为 34.07 ms。另以案例 A 真实调用在线服务，收到 506 个文本片段及一个完成事件，报告中的 11 个不同引用均可唯一定位。复位通过独立临时处置状态文件验证。接口口径见项目目录的 BACKEND_ENHANCEMENT_SPEC.md。
