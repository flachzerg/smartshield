## ADDED Requirements

### Requirement: 任意低风险账户动态攻防剧本

系统 SHALL 提供 `GET /api/v1/sandbox/presets?account_id={zhdh}` 接口，基于目标低风险账户真实最后一笔流水的期末余额与次日锚定日期，动态返回三套可编辑的攻防模拟剧本（凌晨等额试探、老卡清底突击跑分、整数分散归集），并在 `/cases` 返回经真实模型实测的靶子账户池（`sandboxTargets`）。

#### Scenario: 为任意低风险账户生成动态清底剧本

- **WHEN** 分析师在沙盒切换任意历史非空的低风险账户并请求预设剧本
- **THEN** 当该账户期末余额为正时，清底剧本首笔自动填入该账户真实期末余额作为转出金额并锚定次日；训练账户或中高风险账户请求预设被明确拒绝

### Requirement: 沙盒短窗口 SHAP 增量归因

系统 SHALL 在 `POST /api/v1/sandbox/simulate` 响应中向后兼容地返回按绝对变化排序的 Top-6 特征归因增量（`shapDeltas`），包含重算前后的原始业务值、SHAP 值、差值（`deltaShap`）及短窗口标记（`isShortWindow`）。

#### Scenario: 核对短窗口特征的真实增量

- **WHEN** 向低风险基准账户注入次日凌晨流水并完成重算
- **THEN** 返回的每项 `shapDeltas` 满足 `deltaShap == newShap - oldShap`（浮点误差小于 `1e-9`），且属于近 24 小时或末 10 笔的特征准确标记 `isShortWindow: true`
