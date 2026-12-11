import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  ChevronRight,
  ListFilter,
  RotateCcw,
  Search,
  Store,
} from "lucide-react";
import { api } from "../lib/api";
import type { AccountDetail, AccountPage, ActionStatus, RiskLevel } from "../types/api";
import { Evidence } from "./Evidence";
import { Button } from "./ui/primitives";
import {
  Failure,
  Loading,
  money,
  number,
  Pager,
  probability,
  publishReset,
  RiskBadge,
  riskNames,
  StatusBadge,
  statusNames,
  useAccount,
  useCases,
  useResource,
} from "./account-ui";
import "./investigation.css";

type Selection = (id: string | null) => void;
const pageSize = 12;
const initialFilters = { split: "", level: "", status: "", search: "", page: 1 };

const SHORT_TAG_MAP: Record<string, string> = {
  equal_in_out_10m_cnt: "10分钟等额快进快出",
  equal_in_out_10m_ratio: "等额收付占比高",
  bal_median: "账户低沉淀过渡",
  bal_to_amt_ratio: "余额留存极低",
  in_out_amt_ratio: "收付金额趋近",
  active_days: "活跃周期偏短",
  tx_per_active_day: "短时脉冲集中爆发",
  night_tx_ratio: "凌晨高频活跃",
  night_amt_ratio: "凌晨大额异动",
  tx_interval_median: "连续高频操作",
  abs_amt_median: "单笔金额偏大",
  abs_amt_sum_log: "总资金规模大",
  round_amt_ratio: "高频整数金额",
  small_test_cnt: "疑似小额试探",
  neg_amt_cnt: "含异常冲正流水",
  counterparty_nunique: "对手方高度离散",
  counterparty_tx_ratio: "陌生对手分散",
  in_tx_ratio: "高频异常收款",
  top1_counterparty_ratio: "单一对手集中",
  channel_nunique: "多渠道切换",
  last_24h_tx_cnt: "末24h交易激增",
  last_24h_night_ratio: "末24h凌晨突增",
  last_24h_equal_10m_cnt: "末24h等额快转",
  last_10_tx_bal_median: "末10笔余额骤降",
  last_10_tx_in_out_ratio: "末10笔快进快出",
  age: "年轻开户人风险",
  account_age_days: "短期新开账户",
};

function deriveHeadlineTags(detail: AccountDetail): string[] {
  if (detail.headlineTags && detail.headlineTags.length > 0) return detail.headlineTags.slice(0, 3);
  const tags: string[] = [];
  for (const feat of detail.shapFeatures) {
    if (feat.shapValue <= 0) continue;
    const tag = feat.shortTag || SHORT_TAG_MAP[feat.featureKey] || feat.displayName;
    if (!tags.includes(tag)) tags.push(tag);
    if (tags.length >= 3) break;
  }
  return tags;
}

/** Render the selected account profile, quick case switcher and visual evidence workbench. */
function AccountView({ id, onSelect }: { id: string; onSelect: Selection }) {
  const account = useAccount(id);
  const cases = useCases();
  const detail = account.data;
  const headlines = detail ? deriveHeadlineTags(detail) : [];
  const headlineTitle =
    detail?.riskLevel === "HIGH"
      ? "涉诈高危 · 重点复核通道"
      : detail?.riskLevel === "MEDIUM"
        ? "中风险关注 · 建议针对性核实"
        : "低风险账户 · 交易模式稳定";

  return (
    <section className="ac-work ac-detail">
      <div className="ac-detail-nav">
        <button className="ac-back" type="button" onClick={() => onSelect(null)}>
          <ArrowLeft size={15} />
          返回排查队列
        </button>

        {cases.data && (
          <div className="ac-case-switcher" role="group" aria-label="双案例快速切换">
            <button
              type="button"
              className={id === cases.data.caseA ? "is-active" : ""}
              onClick={() => onSelect(cases.data!.caseA)}
            >
              <i className="dot carmine" aria-hidden="true" />
              案例 A · 涉诈跑分户
            </button>
            <button
              type="button"
              className={id === cases.data.caseB ? "is-active" : ""}
              onClick={() => onSelect(cases.data!.caseB)}
            >
              <i className="dot" aria-hidden="true" />
              案例 B · 正常小微商户
            </button>
          </div>
        )}

        <span className="ac-id mono">{id}</span>
      </div>

      {account.isPending && <Loading label="正在读取账户证据…" />}
      {account.error && <Failure error={account.error} retry={account.refetch} />}
      {detail && (
        <>
          <section className={"ac-summary panel risk-" + detail.riskLevel} aria-label="账户风险摘要">
            <div
              className="ac-gauge"
              style={{
                background:
                  "conic-gradient(var(--risk) " +
                  Math.round(360 * detail.riskScore) +
                  "deg, var(--line) 0deg)",
              }}
            >
              <div>
                <strong className="mono">{(detail.riskScore * 100).toFixed(1)}</strong>
                <small>模型风险分</small>
              </div>
            </div>
            <div className="ac-profile">
              <div className="ac-profile-title">
                <h2>{headlineTitle}</h2>
                <StatusBadge status={detail.actionStatus} />
              </div>
              {headlines.length > 0 && (
                <div className="ac-headline-tags" aria-label="核心风险特征标签">
                  {headlines.map((tag) => (
                    <span key={tag}>{tag}</span>
                  ))}
                </div>
              )}
              <div className="ac-profile-tags">
                <span>{detail.split === "VAL" ? "留出验证集" : "待排查测试集"}</span>
                {detail.trueLabel != null && (
                  <span>验证真标签 · {detail.trueLabel === 1 ? "涉赌涉诈" : "正常账户"}</span>
                )}
                <span>
                  {detail.profile.gender === "M" ? "男" : "女"} · {detail.profile.age} 岁
                </span>
              </div>
            </div>
            <dl className="ac-profile-meta">
              <div>
                <dt>开户机构</dt>
                <dd>{detail.profile.branchId}</dd>
              </div>
              <div>
                <dt>开户日期</dt>
                <dd>{detail.profile.openDate}</dd>
              </div>
              <div>
                <dt>历史流水</dt>
                <dd>{number(detail.transactions.length)} 笔</dd>
              </div>
            </dl>
          </section>
          <Evidence key={detail.accountId} detail={detail} allowActions />
        </>
      )}
    </section>
  );
}

/** Show the searchable server-paged queue and the full evidence for its selected account. */
export function Investigation({ accountId, onSelect }: { accountId: string | null; onSelect: Selection }) {
  const cases = useCases();
  const [filters, setFilters] = useState(initialFilters);
  const [resetting, setResetting] = useState(false);
  const { split, level, status, search, page } = filters;
  const params = new URLSearchParams({ page: String(page), page_size: String(pageSize) });
  if (split) params.set("split", split);
  if (level) params.set("risk_level", level);
  if (status) params.set("action_status", status);
  if (search.trim()) params.set("q", search.trim());
  const queue = useResource<AccountPage>(accountId ? null : "/accounts?" + params);

  useEffect(() => {
    if (!queue.data || accountId) return;
    const last = Math.max(1, Math.ceil(queue.data.total / pageSize));
    if (page > last) setFilters((previous) => ({ ...previous, page: last }));
  }, [queue.data, page, accountId]);

  if (accountId) return <AccountView key={accountId} id={accountId} onSelect={onSelect} />;

  function change(key: keyof Omit<typeof initialFilters, "page">, value: string): void {
    setFilters((previous) => ({ ...previous, [key]: value, page: 1 }));
  }

  const byAction = queue.data?.facets?.byActionStatus;
  const disposedCount = byAction
    ? (byAction.FROZEN ?? 0) + (byAction.GRAYLIST ?? 0) + (byAction.FALSE_POSITIVE ?? 0)
    : 0;

  async function resetDemoActions(): Promise<void> {
    if (resetting) return;
    setResetting(true);
    try {
      await api<{ resetCount: number }>("/demo/reset-actions", { method: "POST" });
      publishReset();
    } finally {
      setResetting(false);
    }
  }

  return (
    <section className="ac-work">
      <div className="ac-title">
        <div>
          <span className="eyebrow">存量风控排查</span>
          <h1>存量排查队列</h1>
          <p>检索验证集与测试集账户，查看可解释归因证据并完成分级处置闭环。</p>
        </div>
      </div>

      <div className="ac-cases">
        <button
          type="button"
          className="ac-case case-a"
          disabled={!cases.data}
          onClick={() => cases.data && onSelect(cases.data.caseA)}
        >
          <span className="ac-case-icon">
            <BookOpenCheck size={20} />
          </span>
          <span>
            <small>案例 A · 涉诈样本</small>
            <strong>典型涉诈跑分户</strong>
            <span className="mono">{cases.data?.caseA ?? "—"}</span>
          </span>
          <ArrowRight size={17} />
        </button>
        <button
          type="button"
          className="ac-case case-b"
          disabled={!cases.data}
          onClick={() => cases.data && onSelect(cases.data.caseB)}
        >
          <span className="ac-case-icon">
            <Store size={20} />
          </span>
          <span>
            <small>案例 B · 正常对照</small>
            <strong>正常高频小微商户</strong>
            <span className="mono">{cases.data?.caseB ?? "—"}</span>
          </span>
          <ArrowRight size={17} />
        </button>
      </div>

      {cases.error && <Failure error={cases.error} retry={cases.refetch} />}

      <section className="panel ac-queue" aria-label="账户列表">
        <div className="ac-cardhead">
          <div>
            <ListFilter size={17} />
            <h2>账户列表</h2>
          </div>
          <div className="ac-cardhead-right">
            {disposedCount > 0 && (
              <Button
                variant="outline"
                size="sm"
                disabled={resetting}
                onClick={() => void resetDemoActions()}
              >
                <RotateCcw size={13} />
                {resetting ? "复位中…" : `重置演示处置 (${disposedCount})`}
              </Button>
            )}
            {queue.data && <span className="sample-count">{number(queue.data.total)} 户</span>}
          </div>
        </div>

        <div className="ac-filters">
          <label className="ac-search">
            <Search size={15} />
            <input
              type="search"
              aria-label="搜索账户 ID"
              placeholder="搜索账户 ID"
              value={search}
              onChange={(e) => change("search", e.target.value)}
            />
          </label>
          <select aria-label="数据来源" value={split} onChange={(e) => change("split", e.target.value)}>
            <option value="">全部来源</option>
            <option value="VAL">
              验证集
              {queue.data?.facets?.bySplit?.VAL != null ? ` (${queue.data.facets.bySplit.VAL})` : ""}
            </option>
            <option value="TEST">
              测试集
              {queue.data?.facets?.bySplit?.TEST != null ? ` (${queue.data.facets.bySplit.TEST})` : ""}
            </option>
          </select>
          <select aria-label="风险等级" value={level} onChange={(e) => change("level", e.target.value)}>
            <option value="">全部风险等级</option>
            {(Object.keys(riskNames) as RiskLevel[]).map((k) => (
              <option key={k} value={k}>
                {riskNames[k]}
                {queue.data?.facets?.byRiskLevel?.[k] != null
                  ? ` (${queue.data.facets.byRiskLevel[k]})`
                  : ""}
              </option>
            ))}
          </select>
          <select aria-label="处置状态" value={status} onChange={(e) => change("status", e.target.value)}>
            <option value="">全部处置状态</option>
            {(Object.keys(statusNames) as ActionStatus[]).map((k) => (
              <option key={k} value={k}>
                {statusNames[k]}
                {queue.data?.facets?.byActionStatus?.[k] != null
                  ? ` (${queue.data.facets.byActionStatus[k]})`
                  : ""}
              </option>
            ))}
          </select>
        </div>

        {queue.isPending && <Loading label="正在加载账户列表…" />}
        {queue.error && <Failure error={queue.error} retry={queue.refetch} />}
        {queue.data && (
          <>
            <div className="ac-table-scroll">
              <table className="ac-table">
                <thead>
                  <tr>
                    <th scope="col">账户 ID</th>
                    <th scope="col" aria-sort="descending">
                      <span className="ac-inline">
                        风险概率 <ArrowDown size={12} />
                      </span>
                    </th>
                    {["风险等级", "数据来源", "交易笔数", "累计绝对出账额", "处置状态"].map((label) => (
                      <th scope="col" key={label}>
                        {label}
                      </th>
                    ))}
                    <th scope="col">
                      <span className="ac-sr">研判</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {queue.data.items.map((row) => (
                    <tr key={row.accountId}>
                      <td>
                        <button
                          type="button"
                          className="ac-link mono"
                          onClick={() => onSelect(row.accountId)}
                        >
                          {row.accountId}
                        </button>
                      </td>
                      <td>
                        <div className={"ac-bars risk-" + row.riskLevel}>
                          <b>{probability(row.riskScore)}</b>
                          <i aria-hidden="true">
                            <em style={{ width: probability(row.riskScore) }} />
                          </i>
                        </div>
                      </td>
                      <td>
                        <RiskBadge level={row.riskLevel} />
                      </td>
                      <td>{row.split === "VAL" ? "验证集" : "测试集"}</td>
                      <td className="mono">{number(row.txCount)}</td>
                      <td className="mono">{money(row.outgoingAmount)}</td>
                      <td>
                        <StatusBadge status={row.actionStatus} />
                      </td>
                      <td>
                        <button
                          className="ac-icon"
                          type="button"
                          aria-label={"查看账户 " + row.accountId}
                          onClick={() => onSelect(row.accountId)}
                        >
                          <ChevronRight size={15} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {!queue.data.items.length && (
              <div className="ac-empty">
                没有符合当前筛选条件的账户。
                <button type="button" className="ac-link" onClick={() => setFilters(initialFilters)}>
                  清除筛选
                </button>
              </div>
            )}
            <Pager
              page={page}
              size={pageSize}
              total={queue.data.total}
              onChange={(value) => setFilters((previous) => ({ ...previous, page: value }))}
            />
          </>
        )}
      </section>
    </section>
  );
}
