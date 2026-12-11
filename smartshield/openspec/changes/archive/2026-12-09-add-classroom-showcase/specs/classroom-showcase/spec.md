## ADDED Requirements

### Requirement: 50/50 课堂路演演示台与三幕交互叙事

系统 SHALL 提供独立 `#showcase` 路由（不改变默认 `#dashboard` 入口），在桌面端以 50/50 分屏呈现左半屏三幕真实数据可视化与右半屏常驻反诈研判 Agent 对话工作室，支持 `Alt+1/2/3` 切幕，并确保移动端无横向溢出。

#### Scenario: 切幕展示并触发跨半屏证据与攻防联动

- **WHEN** 演讲者在路演演示台切换“双案对照 PK / 资金脉冲 & 归因 / 现场攻防”，在右半屏点击 `[[TX_xxxxxx]]` 引用或在第三幕点击高危剧本发起攻防重算
- **THEN** 左半屏按真实接口数据渲染动态对比、流动资金拓扑与 Evidence Spotlight 浮窗，攻防重算展示实测 `computeMs` 并将模拟上下文自动同步给右半屏 Agent 进行追问与 STR 生成
