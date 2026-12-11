# account-queue Specification

## Purpose
分析师可在验证及测试账户中按分数、来源和处置状态定位待复核对象，切换真实高风险与正常高流水案例，并在确认后保存处置结果供下次查询。

## Requirements

### Requirement: 可搜索的排查队列与处置

系统 SHALL 仅展示 VAL 和 TEST，按风险分降序，可按来源、等级、状态筛选、按账号搜索和翻页。案例 A、B 分别取真实正负验证样本，命令面板可通过 Ctrl/Cmd+K 打开。

#### Scenario: 处置确认与刷新

- **WHEN** 选择任一处置后取消或确认
- **THEN** 取消维持原值；确认后详情、列表和服务重启后的查询呈现同一状态；训练户不可访问

#### Scenario: 案例快捷入口

- **WHEN** 通过快捷指令搜索“案例A”或“案例 B”
- **THEN** 跳转到已加载的真实验证账户；不存在的账号返回空匹配，训练账户不出现在匹配结果

### Requirement: 队列多维计数与演示处置复位

系统 SHALL 在 `GET /api/v1/accounts` 响应中向后兼容地返回各数据来源、风险等级与处置状态的聚合计数（`facets`），并提供 `POST /api/v1/demo/reset-actions` 原子清空本地演示处置状态文件与内存映射，以便路演前快速复位。

#### Scenario: 核对计数更新与一键复位

- **WHEN** 分析师确认处置一个高危账户后查询队列，随后调用 `/api/v1/demo/reset-actions`
- **THEN** 处置后 `facets.byActionStatus` 实时反映已处置计数；调用复位接口后返回清除条数，后续查询全部账户恢复为 `PENDING`，且已发布模型与历史流水不受影响
