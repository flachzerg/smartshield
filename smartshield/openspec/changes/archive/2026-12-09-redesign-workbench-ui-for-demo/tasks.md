## 1. 全局浅色金融设计 Token 与导航外壳重构

- [x] 1.1 在 `frontend/src/styles.css` 重建浅色瑞士银行审计台设计 Token（暖石膏底 `#F6F5F1`、纯白卡片 `#FFFFFF`、炭黑墨水 `#161615`、朱砂红 `#C42B2B` / 森林绿 `#11694E` / 焦糖琥珀 `#B45309` / 深青灰 `#1D4E56`，零蓝紫霓虹，修正中文字距与等宽数字排版），并在 `frontend/index.html` 与 `App.tsx` 完善分析师标识与统一中文语态。
- [x] 1.2 优化侧边栏导航（展示高危计数徽标、快捷排查队列入口、模型 AUC 状态卡）与顶栏 `Ctrl/Cmd+K` 搜索入口。

## 2. 风控概览大盘重构（Screen 1）

- [x] 2.1 升级 `Dashboard.tsx` 顶部 4 张纯白 KPI 卡片视觉层级，补充 ROI 投入产出比及重尾稳健口径提示（向后兼容降级）。
- [x] 2.2 升级留出集风险概率直方图：新增“对数刻度 / 线性刻度”切换与阈值右区淡红阴影；在右侧策略参数卡补充三档阈值预设胶囊与“止损收益 vs 复核成本”水平对比条。
- [x] 2.3 升级底部双案例对比卡，展示案例 A/B 核心反差指标胶囊（支持后端 `caseSummaries` 自动升级并具备无硬编码降级）。

## 3. 单账户研判与 Copilot 工作台重构（Screen 2）

- [x] 3.1 重构 `Investigation.tsx`、`Evidence.tsx` 与 `investigation.css` 为 65% / 35% 非对称主从布局，在详情页顶部增加“案例 A / 案例 B 一键切换”胶囊，并在头部摘要卡展示 3 个精炼短风险徽章。
- [x] 3.2 升级 `EvidenceCharts.tsx` 的 SHAP 图（自适应坐标域 + 柱尾直接渲染数值标签）与 React Flow 1-hop 拓扑图（`proOptions={{ hideAttribution: true }}` 去水印、纸白点阵画布、节点直接展示金额与笔数、消除文字折行、中心节点展示余额与悬停高亮）。
- [x] 3.3 精简交易流水表调试列、单行对齐 16 位对手账号，保留 `10 分钟等额收付` 独立证据区与 `[[TX_xxxxxx]]` 点击跨分页精准定位及琥珀荧光笔高亮动画。
- [x] 3.4 升级 `EvidenceReport.tsx` 为浅色审计卡片式 STR 报告，采用内部滚动 + 底部 Sticky 固定三级处置按钮栏，并将当前定位引用徽章同步标为琥珀激活态。

## 4. 黑产攻防模拟沙盒重构（Screen 3）

- [x] 4.1 重构 `Sandbox.tsx` 与 `sandbox.css` 为单行基准户条 + 首屏左右分栏（左 46% 三剧本攻击注入台与炭黑主按钮 / 右 54% 森林绿→朱砂红双环跃迁卡 + 短窗口 SHAP 增量榜 + 新增异常链路预览）。
- [x] 4.2 将高危预警 Toast 移至右上角固定位置，彻底修复原右下角弹窗遮挡“实时重算”按钮的 Bug，并保留底部展开完整重算证据与 Copilot 研判入口。

## 5. 回归验证与视觉截图验收

- [x] 5.1 运行 `npm test --prefix smartshield/frontend`、`npm run build --prefix smartshield/frontend` 与桌面/移动端无头 Chromium 视觉验收，逐屏核对实机渲染截图并确认 `openspec validate --all --strict` 通过。

## 2026-12-09 前端重构验收记录

- **单测与构建**：`npm test --prefix smartshield/frontend` 4/4 通过；`tsc --noEmit && vite build` 零错误完成生产构建。
- **实机渲染与交互核查**（`1440×920` 桌面端 + `390×844` 移动端，截图存 `tmp/redesign-verification/`）：
  - 大盘 `01-dashboard.png`：暖白浅色机构风、对数/线性切换、三档阈值预设、ROI `16,004 : 1` 对比条、双案例卡片全部正常渲染。
  - 研判页 `02a-investigation-top.png` & `02b-investigation-citation.png`：顶部案例 A/B 一键切换、SHAP 柱尾数值（`+1.72` 等）清晰可读、React Flow 水印已彻底隐藏（`watermark present: false`）且节点均显示金额与笔数无文字溢出、点击 `TX_5599B5` 同步高亮流水行与 Copilot 引用徽章、底部三级处置栏常驻固定。
  - 沙盒 `03-sandbox-high.png`：首屏左右分栏完整呈现 `12.0% → 68.0%`（`+56.02` 个百分点）跃迁、SHAP 飙升榜与新增 1-hop 链路；右上角高危 Toast 与提交按钮零重叠（`intersects: false`, `alertTop: 66`, `submitTop: 806`）。
  - 移动端 `04-mobile-sandbox.png`：三条主路由横向溢出均为 `0px`，零运行时 JS 错误。
- **OpenSpec 严格校验**：`openspec validate --all --strict` 全部 8 项通过。
