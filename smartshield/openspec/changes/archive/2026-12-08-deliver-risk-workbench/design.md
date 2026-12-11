## Context

定稿 PRD 第四至六节及随附参考图是本变更的评审基线。首个变更的模型、Parquet 和特征函数已通过验收。以下接口共享 `/api/v1` 前缀，数据字段使用 PRD 第 5.4 节的 camelCase。

## Goals / Non-Goals

交付五个模块、课堂演示路径和本地可重复验收。处置记录保存在本机，使用临时状态文件做验收。在线模式接已配置的 DeepSeek，默认离线模式可完整演示。

## Decisions

- riskScore≥0.65 为 HIGH，≥0.35 为 MEDIUM，其余 LOW。策略阈值独立调整，队列固定等级。阈值初始 0.65。案例由真实验证标签、分数和行为筛选，保留可追溯 ID。凌晨大额定义为凌晨且绝对金额≥10,000 元。
- GET /dashboard/roi 接 threshold、unit_cost，返回 threshold,unitCost,sampleSize,positives,alerts,tp,fp,precision,recall,interceptedAmount,reviewCost,bins。bins 含 lower,upper,positive,negative。精确率、召回率单位为 0–1。
- GET /accounts 接 split、risk_level、action_status、q、page、page_size，返回 items,total,page,pageSize。每项 accountId,split,riskScore,riskLevel,actionStatus,txCount,outgoingAmount。GET /cases 返回 {caseA,caseB,caseSandbox}，值为 ID。沙盒默认选用真实回测中升幅最大的低风险正常户；其他模型版本若该户不符合条件，回退至案例 B。GET /accounts/{id} 为 PRD 详情。PATCH /accounts/{id}/action 接 {status}，返回 {accountId,actionStatus}。
- POST /sandbox/simulate 接 {zhdh,transactions:[{time:"03:10:00",direction:"IN"|"OUT",amount:5000,counterpartyId:"…"}]}，返回 {oldScore,newScore,computeMs,detail}。选低风险账户，按次日时间顺序核算余额。模板采用四条流水、两次等额配对，满足一次最多五笔。1 秒指核心推理、1.5 秒指预热本地 HTTP 请求。仅展示真实分数，是否越级由模型决定。
- POST /copilot/analyze 接 {zhdh,transactions?}，可用相同临时注入复算证据；只采用服务端选出的证据和特征。SSE 消息为 JSON 的 data 帧，使用 {delta:string}、{done:true} 或 {error:string}。GET /health 返回 {status:"ok",mockLlm:boolean}。同源生产静态资源可由 FastAPI 提供。
- FastAPI 入口位于 backend/app/main.py，处置状态采用应用内加锁的原子 JSON 文件更新（单 worker 本地 Demo），不引入数据库。按用户确认的精简选型，Vite/React/TypeScript 和 Lucide 沿用本机已有版本；新增 Recharts、React Flow 及其传递依赖。原生表格、对话框、滑块、fetch 和 CSS 实现队列、命令面板、流式更新与动效。后端项目复用已核对的 FastAPI、Uvicorn 和可选 OpenAI SDK 版本，测试复用已有 Playwright 与 Chromium。验收脚本和文档归 smartshield/，临时证据归 tmp/。
- 后端内部：services/workbench.py 的 Workbench(model_dir: Path,state_file: Path) 提供 roi(threshold,unit_cost),queue(split,risk_level,action_status,q,page,page_size),cases(),detail(account_id),action(account_id,status),history(account_id)。公开 accounts 为全量摘要 DataFrame，model 为 Booster。services/evidence.py 的 make_detail(account_id,row,shap_row,ledger,status) 返回 PRD 详情。services/scenarios.py 的 simulate(workbench,account_id,transactions) 返回上述沙盒结构，transactions 为普通字典列表。services/copilot.py 的 stream_report(detail,mock,api_key,base_url,model) 返回异步生成的文本增量。未知或训练账户抛 KeyError，非法场景抛 ValueError。

## Risks / Trade-offs

真实模型可能维持低分或降分；报告、图表和演示记录须披露实际结果。无外部凭据时，用本地协议测试验证在线路径、浏览器验收离线模式。性能记录标明运行环境与样本口径。
