## ADDED Requirements

### Requirement: 队列多维计数与演示处置复位

系统 SHALL 在 `GET /api/v1/accounts` 响应中向后兼容地返回各数据来源、风险等级与处置状态的聚合计数（`facets`），并提供 `POST /api/v1/demo/reset-actions` 原子清空本地演示处置状态文件与内存映射，以便路演前快速复位。

#### Scenario: 核对计数更新与一键复位

- **WHEN** 分析师确认处置一个高危账户后查询队列，随后调用 `/api/v1/demo/reset-actions`
- **THEN** 处置后 `facets.byActionStatus` 实时反映已处置计数；调用复位接口后返回清除条数，后续查询全部账户恢复为 `PENDING`，且已发布模型与历史流水不受影响
