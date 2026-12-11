## Why

10 分钟课堂路演中，后排观众难以在三屏间频繁切换并阅读密集表格。需要新增一个独立的 50/50 路演演示台（`#showcase`），左半屏将双案对照、动态资金脉冲与 40ms 现场攻防压缩为高反差可视动效，右半屏常驻真实反诈研判 Agent 对话工作室，实现一屏讲透“为什么判黑、怎么找证据、如何实时拦住”。

## What Changes

- 新增独立路由 `#showcase`（侧边栏首项“路演演示台”与 `Ctrl/Cmd+K` 入口），默认根路由 `#dashboard` 保持不变以兼容既有自动化验收。
- 左半屏实现三幕渐进式演示（支持 `Alt+1/2/3` 快捷键）：双案对照蝶形 PK 与零闪烁 ROI 微调滑块、带流动脉冲光斑的 1-hop 资金图与点击引用浮窗 Spotlight、一键攻防注入与双环跃迁冲击波。
- 右半屏常驻 `EvidenceReport` / `InvestigationChat` 对话工作室，随当前演示幕与沙盒重算上下文自动切换真实证据并支持点击 `[[TX_xxxxxx]]` 跨半屏联动聚焦。

## Capabilities

### New Capabilities

- `classroom-showcase`：50/50 分屏路演演示台，聚合真实模型数据的三幕视觉压缩展示与右半屏常驻 Agent 研判对话联动。

### Modified Capabilities

无。

## Impact

仅新增 `frontend/src/components/Showcase.tsx`、`showcase.css` 并在 `App.tsx` 挂载懒加载路由，全部数据来自既有真实后端接口，零后端改动、零新依赖。
