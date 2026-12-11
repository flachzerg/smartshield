## 1. 50/50 路演演示台实现与接入

- [x] 1.1 在 `frontend/src/components/Showcase.tsx` 与 `showcase.css` 实现 50/50 分屏布局、三幕动态可视化（双案蝶形 PK、流动 SVG 1-hop 与 Evidence Spotlight、现场攻防双环冲击波）及右半屏常驻 Agent 联动。
- [x] 1.2 在 `frontend/src/App.tsx` 懒加载接入 `#showcase` 路由、侧边栏首项入口与 `Ctrl/Cmd+K` 快捷指令，保持 `#dashboard` 默认路由不变。
- [x] 1.3 通过 `npm test`、`npm run build` 与桌面/移动端无头 Chromium 全三幕 E2E 验收（截图存 `tmp/redesign-verification/05..07`）。
