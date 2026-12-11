# SmartShield 课程 Demo

智盾提供阈值回测、账户排查、SHAP 与资金图、带证据引用的研判报告、真实模型沙盒。本目录包含[产品需求与技术设计](<PRD & TDD.md>)、[OpenSpec 规格与变更](openspec/)和[工程约定](AGENTS.md)。下列命令从仓库根目录 执行。

## 启动工作台

使用 Python 3.11、uv、Node.js 24 和 npm。已有 `smartshield/backend/data/model-v1/` 时，可以直接使用模型产物。首次从源码复现时，准备 `data/dcic2023/` 中的三张账户 CSV 和三个原始交易分卷，再执行下方的离线构建。前后端在同一台机器运行。

```powershell
uv sync --project smartshield/backend --locked --python 3.11
npm ci --prefix smartshield/frontend
npm run build --prefix smartshield/frontend
```

若模型目录尚未生成，运行一次：

```powershell
uv run --project smartshield/backend --no-sync python -m smartshield.backend.scripts.offline_pipeline build --output smartshield/backend/data/model-v1
```

启动单进程服务，在浏览器打开 [本地工作台](http://127.0.0.1:8017/)（课堂路演推荐直达 [50/50 路演演示台](http://127.0.0.1:8017/#showcase)）。此时 FastAPI 同时提供静态界面和 API，断网也可演示。可通过 `SMARTSHIELD_MODEL_DIR` 更换模型目录，通过 `SMARTSHIELD_STATE_FILE` 指定本地处置状态文件。

```powershell
# 推荐：一键课堂启动（自动检查构建、重置演示处置状态并打开 #showcase 路演演示台）
.\smartshield\scripts\start_demo.ps1 -ResetActions -Open

# 手动启动
uv run --project smartshield/backend --no-sync python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017
```

### 课堂演示路径

**方式 A · 50/50 路演演示台（推荐 10 分钟大屏演示，`http://127.0.0.1:8017/#showcase`）**

左半屏用三幕压缩动态可视化讲清问题与结论（支持 `Alt+1 / Alt+2 / Alt+3` 快捷键切换），右半屏常驻“反诈研判助手”实时对话与报告生成：

1. **幕 01 · 双案对照 PK**：同屏对比案例 A（`97.4%` 涉诈跑分户：144 笔、15 天爆发、19 组 10 分钟等额收付、余额中位数 51 元）与案例 B（`11.3%` 正常小微商户：992 笔、90 天稳定经营、0 组配对），配合底部微调滑块零闪烁查看留出集止损与误伤。
2. **幕 02 · 资金脉冲 & 归因**：动态 1-hop 资金流光图配合 Top-5 TreeSHAP 归因；在右半屏向助手追问或点击“生成研判报告”，点击任意 `[[TX_xxxxxx]]` 流水引用时左半屏弹出琥珀荧光 Evidence Spotlight 卡片核验 10 分钟等额收付双腿。
3. **幕 03 · 现场攻防**：点击白名单账户 `FD3514FBFDA5B208` 的攻防剧本（4 笔凌晨等额 → `47.6%` 中风险；5 笔清底+等额 → `68.0%` 高风险），实测几十毫秒内完成真实 LightGBM + TreeSHAP 重算，并自动把模拟上下文接力给右半屏助手生成涉诈研判。

**方式 B · 三工作台深度核查（问答与细节展示）**

1. 在风控概览拖动阈值、修改复核单价。初始阈值 0.65 时，360 户留出样本中有 62 户预警，57 户真实命中，5 户误报；止损估算为历史出账 16,003,928.72 元，按每户 200 元估算复核成本为 1,000 元。
2. 按 Ctrl/Cmd+K 选择案例 A，展开 19 组等额收付，分别点击“收款流水”和“付款流水”查看原记录。组数特征的绝对 SHAP 贡献排第 9/27。切到案例 B，对照 992 笔流水、90 个活跃日、零组配对及第 24/27 的归因排名。
3. 在案例 A 的“反诈研判助手”中输入“解释风险评分”，再追问“具体的流水依据是什么？”。输入“生成研判报告”或点击同名快捷按钮，助手会调用报告工具，逐段返回四节研判报告。查看报告引用的金额、收付方向及日期，点击流水引用核对原表。在线模式的报告根据当次生成结果展示。
4. 打开模拟沙盒，在默认账户 `FD3514FBFDA5B208` 点击“填充凌晨等额模板”，再点“实时重算”。两组 5,000 元收付使流水由 50 笔增至 54 笔，风险从 12.03% 升到 47.61%（中风险）。随后点击“填充期末余额转出场景”，再次重算。这个场景在相同四笔之前，于 03:09 转出期末余额 501.85 元，55 笔流水得到 68.05%，触发 65% 高风险提醒。两次重算各自从同一份 50 笔历史开始。

课堂样本按验证集回看选择。254 个已知正常、基准低风险账户中，四笔模板产生 250 个低风险、4 个中风险，该示例升幅最大。五笔场景要求期末余额为正，符合条件的 246 户中有 241 个低风险、3 个中风险和 2 个高风险。筛选计数可用 `python -m smartshield.backend.scripts.check_sandbox_cohort --help` 查看复算入口。

### 在线研判

默认 `MOCK_LLM=true`，报告按当前账户的真实证据在本地流式生成。需要真实 DeepSeek 时，复制同目录后端的 `.env.example` 为仅本机保存的 `.env`，配置自己的凭据、模型名与 `MOCK_LLM=false`，再用以下命令启动。在线模式会向配置的服务发送当前样本的研判上下文。

示例使用官方 OpenAI 兼容地址和模型 `deepseek-flash`，可以通过 `DEEPSEEK_MODEL` 覆盖。[DeepSeek 官方接口说明](https://api-docs.deepseek.com/)

```powershell
uv sync --project smartshield/backend --locked --extra online
uv run --project smartshield/backend --no-sync --env-file smartshield/backend/.env python -m uvicorn smartshield.backend.app.main:app --host 127.0.0.1 --port 8017
```

### 验收与发布前自检

```powershell
# 一键预发布门禁检查（不打 Tag、不生成发布包）
.\smartshield\scripts\preflight_release.ps1

# 或分步运行各项检查
uv sync --project smartshield/backend --locked --extra online --group dev
uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests -v
npm test --prefix smartshield/frontend
uv run --project smartshield/backend --no-sync python -m smartshield.backend.scripts.verify_workbench
Push-Location smartshield
try { openspec validate --all --strict } finally { Pop-Location }
```

上台前检查与后续打包清单见 [发布准备清单](RELEASE_CHECKLIST.md)。

性能检查需要已启动的本地服务。浏览器验收脚本 `smartshield/frontend/tests/demo_browser.py` 使用本机已有的 Python Playwright 与 Chromium，在离线模式下验证桌面、手机布局和完整操作路径。可传 `--base-url`、`--browser`、`--screenshots`。脚本结束时恢复案例原处置状态。课堂三项可分别运行同目录的 `equal_pair_browser.py`、`online_report.py --live-case-a`、`sandbox_threshold_browser.py`。其中 `--live-case-a` 会从正式界面发起一次真实在线请求。

## 离线数据准备

`build` 从原始数据直接训练和评分。若只需要复查清洗与特征，运行下列命令得到含 27 个特征的 `account_features.csv` 和 `quality.json`。在已有 pandas、NumPy 的课程 Python 中也能单独运行 `prepare`。

```powershell
uv run --project smartshield/backend --no-sync python -m smartshield.backend.scripts.offline_pipeline prepare --output smartshield/backend/data/prepared-v1
```

再次运行时指定新的输出目录，例如 `model-v2`。命令校验产物后一次性发布目录。环境、原始数据与可再生产物均在本地保留，Git 管理源码、锁文件和规格。

## 完整构建产物

| 文件 | 用途 |
| --- | --- |
| `accounts_summary.parquet` | 以字符串 `zhdh` 为索引的 6,000 户静态资料、特征、分区、可空标签与 `risk_score`。阈值回测限定 `split == "VAL"`，用 `outgoing_abs_sum` 计算命中账户的历史绝对出账额。 |
| `shap_values.parquet` | 同索引的 27 列 TreeSHAP 和 `base_value`，逐行求和得到模型原始 log-odds。 |
| `transactions_clean.parquet` | 同账户按时刻、流水号稳定排序，保留带符号金额、绝对金额、凌晨标记、配对流水号和源行号。源行号从零起算。 |
| `lgb_model.txt` | 可由 LightGBM Booster 直接加载的二分类模型。 |
| `quality.json` 与 `metrics.json` | 全量计数、分层划分，以及只在 360 户验证集计算的 ROC AUC 和平均精确率。 |

使用 `pandas.read_parquet()` 读取数据，项目锁定 PyArrow 作为 Parquet 引擎。固定种子 6127，训练集为 840 户，验证集含 90 个正例和 270 个负例。4,800 户测试账户的标签留空。

## 复核口径

每条原流水最多参与一次 10 分钟等额收付，匹配到分、先入后出、对手不同、间隔属于 (0, 600] 秒。多笔符合时使用最近的可用入账。负金额保留在规模和冲正计数中。近 24 小时以各账户最新交易为截止点，最近 10 笔采用相同的稳定排序。当前小额试探阈值为正金额不超过 10 元，配对参与率按参与笔数 / 总笔数计算，无分母的比例取零。

## 开发工具披露

Demo 的 OpenSpec 规格、前后端界面重构、50/50 路演演示台与自动化测试由团队借助 OpenAI Codex 与 Antigravity（Gemini）协作开发。模型与数据层使用 pandas、NumPy、PyArrow、LightGBM、SHAP 和 scikit-learn。服务使用 FastAPI 与 Uvicorn，在线研判使用 OpenAI 兼容 SDK。界面使用 React、Vite、TypeScript、Recharts 和 React Flow。表格、滑块、确认框、快捷入口和流式渲染由浏览器原生能力与局部 React 代码实现。
