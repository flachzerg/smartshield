## Context

面向大屏投影与 10 分钟 VC 路演，延续浅色瑞士银行审计台视觉体系，左半屏专注动态可视化叙事，右半屏将 AI 反诈研判助手提升为核心互动主角。

## Decisions

- **50/50 视口锁定分屏**：桌面端采用 `minmax(0, 1fr) minmax(0, 1fr)` 双栏锁定视口高度，移动端（`< 1024px`）自然回落为单栏堆叠，避免横向溢出。
- **三幕真实数据压缩**：
  - 幕 01（`双案对照 PK`）：消费 `/cases` 的 `caseSummaries` 与 `/dashboard/roi`（保留 `lastValid` 防闪烁），以数字滚动与蝶形镜像柱展示案例 A 与案例 B 的反差。
  - 幕 02（`资金脉冲 & 归因`）：基于真实 `fundGraph` 与 `shapFeatures` 渲染带流动虚线与光斑的 SVG 1-hop 星形图，支持节点悬停聚光；点击右半屏 `[[TX_xxxxxx]]` 时弹出琥珀荧光 Evidence Spotlight 卡并展示对应 10 分钟等额收付双腿。
  - 幕 03（`现场攻防`）：调用 `/sandbox/presets` 与 `/sandbox/simulate`，以双环跃迁与冲击波展示低危→中危/高危跃升，并展示接口实测 `computeMs`，同时自动将重算上下文接力给右半屏 Agent。
