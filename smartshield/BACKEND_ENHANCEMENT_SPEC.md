# SmartShield 后端联调契约

服务默认位于 `http://127.0.0.1:8017`。以下路径以 `/api/v1` 为前缀。字段类型、必填项和请求格式可在本机 `/docs` 或 `/openapi.json` 查看。金额单位为元，风险分与占比均为 0–1 小数，SHAP 为模型原始对数几率贡献。

| 接口 | 返回与使用口径 |
| --- | --- |
| `GET /dashboard/roi` | `curve` 含 0.10 至 0.90 的 17 个阈值点，每点按当前 `unit_cost` 计费。`netBenefit` 为命中正例历史出账减误报复核成本，`roiRatio` 为两者相除，成本为零时返回 `null`。`top1InterceptedShare` 为最大命中户占比，零止损时取 0。`trimmedInterceptedAmount` 使用全体验证户出账额的 P95 对每个命中户分别封顶后求和。 |
| `GET /cases` | `caseSummaries.caseA` 与 `caseSummaries.caseB` 提供标签、风险分和行为统计。`sandboxTargets[]` 返回基准分、期末余额、笔数、`presetId` 及实测 `projectedScore`。切换剧本或编辑金额后需要重新提交计算。 |
| `GET /accounts` | `facets.bySplit`、`byRiskLevel`、`byActionStatus` 按全部当前筛选条件统计，覆盖所有匹配页。各维度计数之和等于 `total`，空分类返回 0。 |
| `GET /accounts/{id}` | `headlineTags` 最多三项，按正向贡献排序。`shapFeatures[]` 带 `formattedValue`，正向项另有 `shortTag`。资金图中心的 `closingBalance` 来自最后一笔交易。节点、边的 `equalPairCount` 按参与配对的流水笔数计，详情的 `equalPairEvidence.count` 按组计。`nightTxCount` 和 `equalPairCount` 可重叠，`anomalyTxCount` 对同一笔去重。 |
| `GET /sandbox/presets?account_id={id}` | 返回 `accountId`、次日 `anchorDate`、`closingBalance` 和 `presets[]`。有历史的低风险账户可用 `night_equal_pairs`、`burst_round_split`，余额大于零时另有 `sweep_and_mule`。每个剧本的 `transactions` 可直接传给模拟接口。未知或训练账户返回 404，风险等级或流水条件不满足返回 422。 |
| `POST /sandbox/simulate` | 提交 `zhdh`、`transactions`。`shapDeltas` 从全量 27 项中按 `abs(newShap - oldShap)` 降序取前 6 项，含原始观测值、重算观测值和 `isShortWindow`。每次都从原账户重新计算。 |
| `POST /investigation/chat` | 反诈研判助手对话。提交 `zhdh`、`question`、可选的最近 6 轮 `history: [{question, answer}]` 和沙盒 `transactions`。普通回复逐段返回 `delta`。助手调用报告工具时先返回 `{"tool":"generate_investigation_report"}`，随后流式返回报告，成功以 `done` 结束。 |
| `POST /copilot/analyze` | SSE 事件为 `delta`、`done` 或 `error`。成功以 `done` 结束。服务端选取至多 5 笔可唯一定位的异常流水以及最多 3 组双方均可定位的已核验配对。引用可以来自任一集合。离线外呼问题按账户实际证据生成。 |
| `POST /demo/reset-actions` | 无请求体，返回 `resetCount`。成功后本地处置恢复为 `PENDING`，重复调用返回 0。 |

## 可复现的联调样本

`GET /cases` 的默认沙盒账户为 `FD3514FBFDA5B208`。请求该账户的预设，将 `sweep_and_mule.transactions` 作为 `POST /sandbox/simulate` 的 `transactions` 提交，`zhdh` 填该账户 ID。当前模型基准分为 0.120261，重算分为 0.680496。选 `night_equal_pairs` 时重算分为 0.476125。

在默认阈值 0.65、单户复核成本 200 元下，命中正例历史出账为 16,003,928.72 元，净止损估算为 16,002,928.72 元，P95 封顶后为 12,682,172.59 元。
