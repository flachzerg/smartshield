## Context

实现依据为 [PRD & TDD v2.0](../../../../PRD%20%26%20TDD.md) 第 2、3、5.1 节。保留 `bank_fraud/data/` 的文件位置，源码落在设计指定的 `smartshield/backend/`。

## Goals / Non-Goals

本变更交付可单独验收的数据准备阶段和真实的离线训练阶段。展示、策略交互与处置持久化留给工作台变更。

## Decisions

- `app/services/data.py` 接受原始三分卷或已展开的同名 CSV，回读标识符为字符串。三分卷按本数据发布格式校验本地头、长度与 CRC。清洗保留原流水，按稳定顺序建立行级配对证据。
- `app/services/feature_eng.py` 供批量和单户共用。以正金额整数分匹配最近的可用入账，同秒排除，最近 24 小时取左开右闭区间，最近 10 笔按时刻和流水号排序。配对参与率为两倍组数除以笔数。小额试探初值为正金额不超过 10 元，整百占比按正的绝对金额计算，规模、方向比率按绝对金额，零分母返回零。开户时长以 2020-05-31 为参照。
- `app/services/cohorts.py` 按排序后的账户 ID 和固定种子 6127 分层留出 30%。保留 TRAIN、VAL、TEST 和可空标签。模型只接收列白名单，出账总额单列用于 ROI。
- `app/services/inference.py` 在训练集拟合固定参数的二分类器，导出 LightGBM 文本模型。TreeExplainer 以 raw 输出解释正类，逐户对照原始分数。模型报告列出样本规模、留出 ROC AUC 与平均精确率，按实际结果披露。
- `backend/scripts/offline_pipeline.py` 提供 `prepare` 和 `build`。默认输入指向项目原表，输出使用新目录，完成校验后再发布。准备阶段额外输出 CSV 和 JSON 供独立验收。完整构建产物使用 PRD 指定名称。
- 验证从项目根运行 `uv run --project smartshield/backend --no-sync python -m unittest discover -s smartshield/backend/tests -v`，再按 README 运行全量管线。重复运行不能覆盖已发布产物。

## Risks / Trade-offs

- 单笔冲正金额须保留原符号。按绝对值匹配会把退款误算为正向快进快出，测试分别覆盖规模与配对。
- 同秒交易和可能重复的流水标识要求保留账户上下文与记录顺序。仅把已实际配对的记录标记为证据。
- 分层留出属于账户横截面验证。估计的 AUC 和 AP 适用于这批仿真账户；部署时点的效果需要额外的时间外样本。
