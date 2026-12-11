import { useEffect, useMemo, useRef, useState } from "react";
import { ReceiptText } from "lucide-react";
import type { AccountDetail, SimTransaction, TransactionRecord } from "../types/api";
import { Attribution, FundNetwork } from "./EvidenceCharts";
import { EvidencePairs } from "./EvidencePairs";
import { EvidenceReport } from "./EvidenceReport";
import { money, number, Pager } from "./account-ui";

const ledgerPageSize = 8;
type LedgerFilter = "ALL" | "ANOMALY" | "IN" | "OUT";
type Highlight = { record: TransactionRecord; serial: number };

/** Link account or simulated evidence to an exact transaction across filters and pages. */
export function Evidence({
  detail,
  transactions,
  allowActions = false,
}: {
  detail: AccountDetail;
  transactions?: SimTransaction[];
  allowActions?: boolean;
}) {
  const sorted = useMemo(
    () =>
      [...detail.transactions].sort(
        (left, right) =>
          right.date.localeCompare(left.date) ||
          right.time.localeCompare(left.time) ||
          right.txId.localeCompare(left.txId),
      ),
    [detail.transactions],
  );
  const [filter, setFilter] = useState<LedgerFilter>("ALL");
  const [page, setPage] = useState(1);
  const [highlight, setHighlight] = useState<Highlight | null>(null);
  const target = useRef<HTMLTableRowElement | null>(null);
  const filtered = useMemo(
    () =>
      sorted.filter(
        (row) =>
          filter === "ALL" || (filter === "ANOMALY" ? row.anomalyTags.length > 0 : row.direction === filter),
      ),
    [sorted, filter],
  );
  const shown = filtered.slice((page - 1) * ledgerPageSize, page * ledgerPageSize);
  const flagged = useMemo(() => sorted.filter((row) => row.anomalyTags.length > 0).length, [sorted]);
  const closingBalance = sorted.length > 0 ? sorted[0].balanceAfter : null;

  /** Focus the exact record and relax the active filter only if it hides that record. */
  function reveal(txId: string, sourceRow?: number | null): void {
    const record = sorted.find((row) => row.txId === txId && (sourceRow == null || row.sourceRow === sourceRow));
    if (!record) return;
    let index = filtered.indexOf(record);
    if (index === -1) {
      index = sorted.indexOf(record);
      setFilter("ALL");
    }
    setPage(Math.floor(index / ledgerPageSize) + 1);
    setHighlight((previous) => ({ record, serial: (previous?.serial ?? 0) + 1 }));
  }

  useEffect(() => {
    if (!highlight || !target.current) return;
    target.current.focus({ preventScroll: true });
    target.current.scrollIntoView({
      block: "center",
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    const timer = window.setTimeout(() => setHighlight(null), 5000);
    return () => window.clearTimeout(timer);
  }, [highlight]);

  return (
    <div className="ac-evidence">
      <div className="ac-evidence-main">
        <div className="ac-visuals">
          <Attribution detail={detail} />
          <FundNetwork graph={detail.fundGraph} closingBalance={closingBalance} />
        </div>
        <EvidencePairs signal={detail.equalPairEvidence} onLocate={(leg) => reveal(leg.txId, leg.sourceRow)} />
        <section className="panel ac-ledger" aria-label="交易流水明细">
          <div className="ac-cardhead">
            <div>
              <ReceiptText size={17} />
              <h2>交易流水明细</h2>
            </div>
            <small>{number(flagged)} 笔含异常标记</small>
          </div>
          <div className="ac-ledger-filter" aria-label="流水筛选">
            {(
              [
                ["ALL", "全部流水"],
                ["ANOMALY", "异常流水"],
                ["IN", "转入"],
                ["OUT", "转出"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                  setHighlight(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="ac-table-scroll">
            <table className="ac-table ac-ledger-table">
              <thead>
                <tr>
                  {[
                    "流水编号",
                    "交易时间",
                    "方向",
                    "金额",
                    "交易后余额",
                    "对手账号",
                    "异常标记",
                  ].map((label) => (
                    <th key={label} scope="col">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shown.map((row) => {
                  const selected = highlight?.record === row;
                  const rowKey = row.sourceRow == null ? "sim-" + row.txId : "source-" + row.sourceRow;
                  return (
                    <tr
                      key={selected ? rowKey + "-" + highlight.serial : rowKey}
                      ref={selected ? target : undefined}
                      data-tx-id={row.txId}
                      data-source-row={row.sourceRow}
                      data-short-id={row.shortId}
                      data-highlighted={selected ? "true" : undefined}
                      tabIndex={selected ? -1 : undefined}
                      className={
                        (row.anomalyTags.length ? "ac-flagged " : "") + (selected ? "ac-highlight" : "")
                      }
                    >
                      <td title={row.txId}>
                        <strong className="mono">TX_{row.shortId}</strong>
                        <div className="ac-tx-meta">
                          {row.sourceRow != null && <span>源行 {row.sourceRow}</span>}
                          {row.isSimulated && <span className="ac-sim-marker">模拟注入</span>}
                        </div>
                      </td>
                      <td className="mono">
                        {row.date}
                        <small>{row.time}</small>
                      </td>
                      <td>
                        <span className={row.direction === "IN" ? "ac-in" : "ac-out"}>
                          {row.direction === "IN" ? "转入" : "转出"}
                        </span>
                      </td>
                      <td className="mono">
                        <span className={row.direction === "IN" ? "ac-amt-in" : "ac-amt-out"}>
                          {row.direction === "IN" ? "+" : "-"}
                          {money(row.amount)}
                        </span>
                        {row.rawAmount < 0 && (
                          <small className="ac-neg">冲正 {money(row.rawAmount)}</small>
                        )}
                      </td>
                      <td className="mono">{money(row.balanceAfter)}</td>
                      <td className="mono ac-peer-id" title={row.counterpartyId}>
                        {row.counterpartyId}
                      </td>
                      <td>
                        {row.anomalyTags.length ? (
                          <div className="ac-row-tags">
                            {row.anomalyTags.map((tag) => (
                              <span key={tag}>{tag}</span>
                            ))}
                          </div>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {!shown.length && <p className="ac-empty">当前筛选下没有交易流水。</p>}
          <Pager
            page={page}
            size={ledgerPageSize}
            total={filtered.length}
            onChange={(value) => {
              setPage(value);
              setHighlight(null);
            }}
          />
        </section>
      </div>
      <EvidenceReport
        detail={detail}
        transactions={transactions}
        onCite={reveal}
        activeTxId={highlight?.record.txId ?? null}
        allowActions={allowActions}
      />
    </div>
  );
}
