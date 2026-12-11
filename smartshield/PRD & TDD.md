# 《智盾（SmartShield）：涉赌涉诈账户可解释风控与智能研判工作台》产品需求与技术设计文档（PRD & TDD v2.0）

| 文档属性 | 内容说明 |
| --- | --- |
| **产品名称** | 智盾（SmartShield）—— 涉赌涉诈账户可解释风控与智能研判工作台 |
| **版本号** | **v2.0（全量数据口径对齐 & Grill-me 架构定稿版）** |
| **产品定位** | 现代 B2B 金融风控决策辅助 SaaS（Stripe Radar / Linear 交互质感） |
| **业务背景** | 基于兴业银行 DCIC2023 涉赌涉诈账户识别赛题全量 4 张仿真数据表，打通“模型算分 $\rightarrow$ 归因取证 $\rightarrow$ 资金溯源 $\rightarrow$ AI 研判 $\rightarrow$ 分级处置 $\rightarrow$ 攻防验证”的完整风控业务闭环 |
| **核心技术栈** | **前端**：Vite + React + TypeScript + Tailwind CSS + shadcn/ui + Recharts + React Flow + Framer Motion<br>

<br>**后端**：FastAPI + Pandas/NumPy + LightGBM + TreeSHAP + DeepSeek API（OpenAI SDK 兼容流式） |

---

## 一、 业务定位、目标用户与核心痛点

### 1.1 目标用户画像

* **核心用户（中小商业银行/第三方支付机构反洗钱与反诈分析师）**：面临严格的“断卡行动”与反洗钱监管考核，缺乏头部大行的自研算力与工程团队，急需低成本、开箱即用、可解释的智能研判工作台。
* **延伸用户（银行网点柜员与风控申诉客服）**：处理账户冻结申诉时，需要快速看懂系统的风控拦截依据，并获取有针对性的客户外呼核实话术。

### 1.2 核心痛点与产品解法

| 业务痛点 | 传统方案的缺陷 | 智盾（SmartShield）的解决机制 |
| --- | --- | --- |
| **模型黑盒，无法合规落责** | 仅输出 0~1 的欺诈概率，冻结账户时缺乏可追溯的业务依据，易引发监管问责与客户投诉。 | **交互式 SHAP 归因 + 1-hop 资金拓扑图**，将数值特征映射为中文业务风险标签与可视化资金证据链。 |
| **“一刀切”导致高误伤率** | 静态规则引擎易误冻高频、大额交易的正常小微商户，解冻与客诉成本极高。 | **留出验证集阈值 ROI 回测沙盘**，量化止损收益与误伤成本的动态权衡，支持分级管控。 |
| **老账户突发跑分难捕获** | 仅看长期全量统计，容易被正常老账户的历史交易稀释，难以及时发现被黑产收购的“休眠卡/老卡”突变。 | 引入**最近 24 小时 / 最近 10 笔短时滑动窗口特征**，并在攻防沙盒中实时验证突变捕获能力。 |
| **人工查流水、写报告耗时** | 肉眼翻看数百条流水归纳作案手法，撰写《可疑交易报告（STR）》耗时数小时。 | **DeepSeek AI 研判 Copilot**，SSE 流式生成结构化 STR 报告与核实话术，支持**引用徽章点击联动高亮原始流水**。 |

---

## 二、 真实数据概览、统计发现与 ETL 清洗规范

### 2.1 数据表结构与真实字段字典

底层数据完整覆盖 DCIC2023 赛题的 4 张数据表（共 **6,000 个账户**、**816,270 笔交易流水**，时间跨度 `2020-03-01` 至 `2020-05-31`，所有字段均为 **0 缺失值**）：

| 数据实体 | 行数 | 实际字段名与格式（按原表精确对齐） | 业务与建模作用 |
| --- | --- | --- | --- |
| **账户静态信息表** | 6,000 | `zhdh`（主键，16位字符）、`khrq`（开户日期，`1995-09-06`~`2020-05-28`）、`khjgdh`（开户机构，425个）、`xb`（性别：0男 / 1女）、**`年龄`**（整型，12~84岁） | 提供账户基础画像与开户时长特征 |
| **训练集标签表** | 1,200 | `zhdh`（外键）、`black_flag`（`1` 涉赌涉诈 300 户占 25%；`0` 低风险 900 户占 75%） | 提供监督学习目标与留出集 ROI 真实回测标签 |
| **测试账户表** | 4,800 | `zhdh`（无标签存量待排查账户） | 扩充存量排查队列与全量资金排查演示 |
| **交易流水明细表** | 816,270 | `jylsxh`（32位流水主键）、`zhdh`（账户外键）、`dfzh`（对方账号，132,121个）、`jdbj`（借贷标记：0出账 / 1入账）、`jyje`（原始交易金额）、`zhye`（账户余额）、`dfhh`（对方行号，2,816个）、`jyrq`（交易日期）、`jysj`（交易时间 `HH:mm:ss`）、`jyqd`（交易渠道，21种）、`zydh`（摘要代号，158种）、`dfmccd`（对方名称长度） | 核心行为数据源，用于构建四维+短窗口特征与资金拓扑图 |

### 2.2 全量描述性统计核心发现（风险 300 户 vs 低风险 900 户）

基于全量 816,270 笔流水的分组统计，明确了最具业务区分度的核心信号：

* **10 分钟等额收付（头号王炸特征）**：同一账户先入后出、间隔 $>0$ 秒且 $\le 600$ 秒、正金额到分相等、对手方不同（每条流水最多配对一次）。风险组有等额收付的账户占比高达 **68.67%**（均值 4.13 组，中位数 1.5 组），低风险组仅 **38.89%**（均值 1.60 组，中位数 0.0 组）。
* **活跃天数与爆发密度**：两组户均总笔数接近（141.1 笔 vs 136.6 笔），但风险组活跃天数中位数仅 **13 天**（低风险组 **35 天**），呈现极强的“短时集中爆发/短命卡”特征。
* **对手方离散度**：风险组对手方数中位数 **26 个**（均值 57.1），低风险组仅 **16 个**（均值 21.9）。
* **资金沉淀（记录余额）**：风险组逐笔记录余额中位数 **¥2,123.74**（均值 ¥11,354.83），低风险组为 **¥5,558.69**（均值 ¥47,142.39），资金过渡特征显著。
* **单笔体量与凌晨活跃度**：风险组单笔绝对金额中位数 **¥462.54**（低风险组 ¥100.00）；凌晨（`00:00–05:59`）逐笔交易占比 **11.87%**（低风险组 5.18%）；入账笔数占比 **41.61%**（低风险组 33.92%）；客户年龄中位数 **30 岁**（低风险组 37 岁）。

### 2.3 ETL 清洗与数据暗坑规避规范（强制执行）

1. **中英文字段统一**：静态表实际列名为中文 `年龄`（原字段说明文档写作 `nl`），ETL 加载时统一映射为 `age`。
2. **同秒并发流水稳定排序**：全量存在 **9,567 笔（1.17%）同账户同一秒**的交易流水。时间序列计算必须按 `(zhdh, jyrq, jysj, jylsxh)` 稳定排序，计算“10 分钟等额收付”严格执行 `0 < dt <= 600` 秒。
3. **负金额流水处理**：全量存在 **2,003 笔（0.25%）`jyje < 0**`（最小 `-510,000.00`，疑似冲正/退款）。所有交易规模、流出总额与拓扑图边权重统一使用 `abs(jyje)`，并额外提取 `neg_amt_cnt` 保留异常信号。
4. **极端重尾分布处理**：最大单笔金额达 **¥50,000,000**（P99 为 ¥84,000），Top 1% 交易占全量绝对金额的 **54.32%**。模型金额类特征配合中位数与 `log1p` 变换防树分裂偏移。
5. **缺失日期对齐**：`2020-03-30` 全量 0 笔交易（92 天跨度中仅 91 个自然日有数据），前端若绘制日度趋势图需自动补零对齐日期轴。

---

## 三、 面向业务的特征工程体系（~25 个精简强解释特征）

为兼顾高 AUC、SHAP 可解释性以及沙盒 1 秒内实时重算，离线训练与在线沙盒**严格共用同一套向量化特征提取函数**（`services/feature_eng.py`），按“四维全量 + 短时滑动窗口 + 静态画像”构建约 25 个核心特征：

| 特征模块 | 核心特征指标（示例） | 对应的前端中文风险标签 |
| --- | --- | --- |
| **一、快进快出与沉淀** | `equal_in_out_10m_cnt`（10分钟等额收付组数）、`equal_in_out_10m_ratio`、`bal_median`（余额中位数）、`bal_to_amt_ratio`（笔均余额/交易额比）、`in_out_amt_ratio`（进出账金额比） | `高频10分钟等额快进快出`、`账户零沉淀过渡特征` |
| **二、时间与爆发密度** | `active_days`（活跃天数）、`tx_per_active_day`（活跃日均笔数）、`night_tx_ratio`（00:00–05:59笔数占比）、`night_amt_ratio`、`tx_interval_median`（相邻交易间隔中位数） | `短时集中脉冲爆发`、`凌晨高频异常活跃` |
| **三、金额结构特征** | `abs_amt_median`（单笔绝对金额中位数）、`abs_amt_sum_log`（总流水对数）、`round_amt_ratio`（100/500/1000整数倍占比）、`small_test_cnt`（小额试探笔数）、`neg_amt_cnt`（负金额冲正笔数） | `高频整数大额交易`、`疑似小额试探测卡` |
| **四、对手方网络与渠道** | `counterparty_nunique`（对手方去重数）、`counterparty_tx_ratio`（对手分散度）、`in_tx_ratio`（入账笔数占比）、`top1_counterparty_ratio`（最大对手集中度）、`channel_nunique`（渠道数） | `陌生对手方高度离散`、`疑似资金归集/分发通道` |
| **五、短时滑动窗口（抗稀释核心）** | `last_24h_tx_cnt`、`last_24h_night_ratio`、`last_24h_equal_10m_cnt`、`last_10_tx_bal_median`、`last_10_tx_in_out_ratio` | `近24小时突发跑分突变`、`近期余额骤降零沉淀` |
| **六、账户静态画像** | `age`（客户年龄）、`account_age_days`（开户至 2020-05-31 天数） | `短期新开账户风险` |

---

## 四、 核心功能模块与现代 SaaS 交互设计

![1796720259680](image/HANDOFF/1796720259680.png)


### 4.1 全局设计规范

* **金融级排版**：所有金额、账户 ID（`zhdh`）、时间戳、风险分统一使用等宽字体（`Geist Mono` / `JetBrains Mono`）并开启 `tabular-nums`，防止滑块拖动或沙盒重算时数字抖动。
* **全局快捷指令（`Cmd + K`）**：集成 shadcn `Command` 组件，支持键盘一键检索账户 ID、或直接跳转“典型跑分案例 A”、“正常高频小微商户 B”、“黑产攻防沙盒”。

### 4.2 五大功能模块详设

#### F1：全局风控大盘与阈值 ROI 回测沙盘

* **样本与计算口径（方案 A 定稿）**：从 1,200 户有标签训练集中严格分层切分 **30%（360 户，含 90 户真实黑名单、270 户正常户）** 作为模型从未见过的留出验证集（Out-of-Sample Validation Set），基于真实 `black_flag` 进行策略上线前历史回测。
* **交互组件**：shadcn `Slider`（阈值 $\tau \in [0.10, 0.90]$）+ `Card`（KPI 指标卡）+ `Recharts`（风险概率分布直方图 + 当前阈值垂直参考线）。
* **实时联动 KPI**：
* 命中高危账户数（预警量）与精确率/召回率（Precision / Recall）
* **预计拦截涉诈资金总额（止损收益）**：$\sum_{i \in TP(\tau)} \text{涉诈账户绝对出账总额}_i$
* **预计误伤正常客户数（误杀量）**：$FP(\tau)$
* **预计人工复核与客诉成本**：$FP(\tau) \times \text{单户核实基准成本（可配置，默认 200 元）}$



#### F2：存量排查队列与双案例对比视图

* **交互组件**：`TanStack Table`（支持按风险分降序、风险等级 `Badge`、数据集来源“验证集/测试集”、处置状态筛选）+ 右侧主工作区/平滑抽屉 `Sheet`。
* **内置双案例快捷入口**：
* **案例 A（典型“跑分/水房”涉诈户）**：高分预警，呈现 10 分钟等额收付密集、活跃天数短、凌晨活跃、余额极低特征。
* **案例 B（高流水正常小微商户）**：总流水与笔数同样极高，但活跃天数长（均匀分布）、集中在白天、余额沉淀稳定、无高频等额快进快出，模型准确判为低风险。



#### F3：单账户可解释归因与 1-hop 资金链路拓扑

* **原生交互式 SHAP 归因图**：使用 **shadcn Charts（Recharts）** 渲染双向水平柱状图，Hover 展示特征中文名、原始业务值与 SHAP 贡献度；顶部自动生成 Top-3 高危中文业务标签徽章。
* **1-hop 资金流向拓扑图（React Flow）**：
* 以当前账户为中心节点，后端按“异常优先级 + 交易总额”自动聚合截断，保留 **Top 5 转入对手 + Top 5 转出对手**，其余长尾对手折叠为 `其他 N 个转入/转出账户` 汇总节点，彻底杜绝“毛线球”卡顿。
* 节点大小映射交易总额，连线粗细映射笔数，包含凌晨交易或 10 分钟等额收付的连线以**红色虚线**高亮。


* **异常交易流水明细表**：展示 `jylsxh`、时间、借贷方向、金额、交易后余额、对手账号及异常标记（自动高亮“10 分钟等额收付配对”与“凌晨大额交易”行），支持接收 AI 报告的引用点击事件并平滑滚动高亮。

#### F4：DeepSeek AI 智能研判 Copilot 与处置闭环

* **流式渲染与证据联动（方案 A 定稿）**：
* 后端通过标准 `openai` SDK 调用 **DeepSeek API**，经 SSE 流式输出规范 Markdown 报告（含 `### 【账户定性】`、`### 【异常行为特征】`、`### 【处置建议】`、`### 【客服外呼核实话术】` 四个区块）。
* Prompt 注入真实 SHAP Top-5 与异常流水 `jylsxh`，严禁编造数据，并要求模型在提及具体交易时输出内联标记 `[[TX_流水号后6位]]`。
* 前端边流式渲染边将 `[[TX_xxx]]` 解析为可点击的引用 `Badge`，点击后左侧流水明细表自动定位并闪烁高亮对应记录。


* **防断网兜底机制**：后端配置 `MOCK_LLM=true/false` 环境变量，支持无网环境下按字流式回放高质量预置报告，确保答辩零翻车。
* **操作闭环（Actionable UI）**：面板底部提供“一键止付冻结”**、**“加入灰名单”**、**“标记为误报”三个按钮，点击弹出 shadcn `AlertDialog` 二次确认，确认后实时更新账户列表状态徽章。

#### F5：黑产攻击模拟沙盒（现场互动压轴）

* **抗稀释机制**：依靠**最近 24 小时 / 最近 10 笔短窗口特征**，沙盒注入流水默认时间戳自动锚定为**该账户最后一笔交易日期 + 1 天**，确保仅注入 3~5 笔跑分流水即可真实拉满短窗口特征。
* **交互流程**：
1. 选择一个白名单低风险正常账户（如评分 0.12）。
2. 手动添加 1~5 条伪造流水，或点击“一键填充凌晨跑分攻击模板”（如凌晨 03:10 连续转入 3 笔 ¥5,000 并在 2 分钟内等额转出至陌生对手）。
3. 点击“实时重算”，后端合并历史与新增流水，1 秒内跑完真实特征提取 + LightGBM 推理 + TreeSHAP。


* **动效反馈**：`Framer Motion` 驱动风险分数字滚动飙升（如 `12.3` $\rightarrow$ `88.4`），SHAP 图与 1-hop 资金图谱实时刷新，右下角弹出 shadcn `Sonner` 红色高危预警弹窗。

---

## 五、 技术架构与工程设计（TDD）

### 5.1 整体架构（离线预计算 + 在线实时推理双轨）

* **离线管线（`backend/scripts/offline_pipeline.py`）**：
1. 读取全量 4 张原始表，执行 ETL 清洗（重命名 `年龄` $\rightarrow$ `age`、稳定排序、处理负金额）。
2. 按 70% / 30% 分层切分 1,200 户有标签数据（训练集 840 户、留出验证集 360 户），在训练集上训练 LightGBM 模型并导出 `lgb_model.txt`。
3. 对全量 6,000 户（含 360 户验证集与 4,800 户测试集）跑完特征提取、预测打分与 `TreeExplainer` SHAP 值预计算，导出 `accounts_summary.parquet`、`shap_values.parquet`、`transactions_clean.parquet`。


* **后端服务（FastAPI）**：启动时将预计算 Parquet 与模型文件加载至内存，查询与 ROI 重算延迟 $< 300\text{ms}$；沙盒实时重算延迟 $< 1.5\text{s}$。
* **前端应用（Vite + React + TS）**：使用 `TanStack Query` 管理状态与缓存，`tailwindcss` + `shadcn/ui` 负责视觉规范。

### 5.2 项目目录结构

```text
smartshield/
├── backend/
│   ├── .env.example             # DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, MOCK_LLM
│   ├── app/
│   │   ├── main.py              # FastAPI 入口、CORS、启动预加载内存数据
│   │   ├── config.py            # 环境变量与业务阈值配置
│   │   ├── schemas.py           # Pydantic 请求/响应模型
│   │   ├── routers/
│   │   │   ├── dashboard.py     # GET /dashboard/roi (基于360户留出验证集)
│   │   │   ├── accounts.py      # GET /accounts, GET /accounts/{id}, PATCH /accounts/{id}/action
│   │   │   ├── sandbox.py       # POST /sandbox/simulate (真实短窗口重算)
│   │   │   └── copilot.py       # POST /copilot/analyze (DeepSeek SSE 流式)
│   │   └── services/
│   │       ├── feature_eng.py   # 离线与在线共用的 ~25 维向量化特征管线
│   │       ├── graph_builder.py # 1-hop Top5转入/Top5转出+长尾折叠构图逻辑
│   │       ├── inference.py     # LightGBM + TreeSHAP 实时推理封装
│   │       └── llm_agent.py     # DeepSeek 流式调用与防断网 Mock 兜底
│   ├── data/                    # 原始数据与导出的 Parquet/模型产物
│   └── scripts/
│       └── offline_pipeline.py  # 离线清洗、训练、留出集评估与全量预计算
└── frontend/
    ├── src/
    │   ├── components/
    │   │   ├── ui/              # shadcn/ui (Table, Sheet, Command, Slider, Badge, AlertDialog, Sonner)
    │   │   ├── dashboard/       # 阈值 ROI 滑块、KPI 卡片、分布直方图
    │   │   ├── investigation/   # Recharts SHAP 图、React Flow 1-hop 图谱、流水表、Copilot 面板
    │   │   └── sandbox/         # 攻击模拟表单与 Framer Motion 飙升仪表盘
    │   ├── types/api.ts         # TypeScript 契约类型定义
    │   └── lib/api.ts           # Fetch / SSE 客户端封装
    └── package.json

```

### 5.3 核心 API 接口契约

| 方法 | 路径 | 功能描述 | 响应形式 |
| --- | --- | --- | --- |
| `GET` | `/api/v1/dashboard/roi?threshold=0.65&unit_cost=200` | 基于 360 户留出验证集，实时返回止损额、误伤户数、复核成本、Precision/Recall 及概率分布直方图 | JSON |
| `GET` | `/api/v1/accounts?split=val&risk_level=HIGH&page=1` | 分页获取账户排查列表，支持按数据集（验证集/测试集）、风险等级、处置状态筛选 | JSON |
| `GET` | `/api/v1/accounts/{zhdh}` | 获取单户详情：静态画像、风险分、SHAP Top-8、中文风险标签、1-hop 资金图谱、异常标记流水 | JSON |
| `PATCH` | `/api/v1/accounts/{zhdh}/action` | 更新处置状态（`FROZEN` / `GRAYLIST` / `FALSE_POSITIVE` / `PENDING`） | JSON |
| `POST` | `/api/v1/sandbox/simulate` | 接收 `zhdh` 与注入流水列表（支持自动锚定最后交易日+1天），实时重算并返回新旧分数、SHAP 与 1-hop 图谱 | JSON |
| `POST` | `/api/v1/copilot/analyze` | 接收 `zhdh`（及可选沙盒重算上下文），流式输出含 `[[TX_xxx]]` 标记的 Markdown 研判报告 | `text/event-stream` (SSE) |

### 5.4 核心 TypeScript 类型定义

```typescript
export type RiskLevel = "HIGH" | "MEDIUM" | "LOW";
export type ActionStatus = "PENDING" | "FROZEN" | "GRAYLIST" | "FALSE_POSITIVE";
export type DataSplit = "VAL" | "TEST";

export interface ShapFeature {
  featureKey: string;        // 如 "equal_in_out_10m_cnt"
  displayName: string;       // 如 "10分钟等额收付组数"
  rawValue: number | string; // 如 "18 组"
  shapValue: number;         // 正值推高风险，负值拉低风险
  riskTag?: string;          // 如 "高频10分钟等额快进快出"
}

export interface FundGraphNode {
  id: string;
  label: string;
  totalAmount: number;
  txCount: number;
  role: "CENTER" | "IN_PEER" | "OUT_PEER" | "OTHER_AGG";
}

export interface FundGraphEdge {
  id: string;
  source: string;
  target: string;
  txCount: number;
  totalAmount: number;
  isAnomaly: boolean;        // 包含凌晨交易或10分钟等额收付则标红虚线
}

export interface TransactionRecord {
  txId: string;              // 对应 jylsxh
  shortId: string;           // 后6位，用于 AI 报告 [[TX_xxxxxx]] 联动
  date: string;              // jyrq
  time: string;              // jysj
  amount: number;            // abs(jyje)
  rawAmount: number;         // 保留符号，用于标注冲正
  balanceAfter: number;      // zhye
  direction: "IN" | "OUT";   // jdbj: 1 -> IN, 0 -> OUT
  counterpartyId: string;    // dfzh
  anomalyTags: string[];     // 如 ["10分钟等额收付", "凌晨交易"]
}

export interface AccountDetailResponse {
  accountId: string;         // zhdh
  split: DataSplit;
  trueLabel?: 0 | 1;         // 仅验证集返回，用于回测展示
  profile: { openDate: string; branchId: string; gender: "M" | "F"; age: number };
  riskScore: number;         // 0 ~ 1
  riskLevel: RiskLevel;
  actionStatus: ActionStatus;
  riskTags: string[];
  shapFeatures: ShapFeature[];
  fundGraph: { nodes: FundGraphNode[]; edges: FundGraphEdge[] };
  transactions: TransactionRecord[];
}

```

---

## 六、 课堂答辩 4 步演示路径

1. **痛点切入与策略回测（1 分钟）**：在首页大盘拖动阈值 `Slider`，展示基于 360 户真实留出验证集的 `tabular-nums` 止损金额与误伤成本实时博弈。
2. **精准度与可视化取证（1 分钟）**：按 `Cmd + K` 切换“典型涉诈跑分户 A”与“正常高频小微商户 B”，用 Recharts SHAP 图（突出 **10 分钟等额收付** 与 **活跃天数密度**）+ React Flow 1-hop 拓扑图证明模型并非“一刀切”。
3. **DeepSeek 智能研判与闭环处置（1 分钟）**：点击“AI 智能研判”，SSE 流式生成《可疑交易报告》与 3 条核实话术；点击报告中的 `[[TX_xxx]]` 引用徽章联动高亮左侧流水，最后点击“一键止付冻结”完成状态闭环。
4. **现场黑产攻防互动（1.5 分钟）**：切入“黑产攻击模拟沙盒”，向正常老账户注入 3 笔凌晨 10 分钟等额快进快出流水，依靠短窗口特征现场见证风险分通过 `Framer Motion` 从绿色飙升至红色、SHAP 与拓扑图实时刷新并弹出高危警报。
