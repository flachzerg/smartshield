import { ArrowLeftRight } from "lucide-react";
import type { EqualPairEvidence, PairLeg } from "../types/api";
import { money } from "./account-ui";

/** Show the observed behavior and the count feature's attribution before revealing its source rows. */
export function EvidencePairs({ signal, onLocate }: {
  signal: EqualPairEvidence;
  onLocate: (leg: PairLeg) => void;
}) {
  const { count, shapValue, absoluteRank, featureCount, pairs } = signal;
  const contribution = (shapValue > 0 ? "+" : "") + shapValue.toFixed(4);
  const fullContribution = (shapValue > 0 ? "+" : "") + shapValue;
  return (
    <section className="panel ac-pairs" aria-label="10 分钟等额收付证据">
      <div className="ac-cardhead">
        <div>
          <ArrowLeftRight size={17} />
          <h2>10 分钟等额收付</h2>
        </div>
        <strong className="mono ac-pair-count">{count} 组</strong>
      </div>
      <div className="ac-pair-body">
        <p>
          {count
            ? `发现 ${count} 组先收后付流水，款项在 10 分钟内等额转给另一对手。`
            : "未发现 10 分钟内向另一对手等额转出的收付款项。"}
        </p>
        <p className="ac-pair-attribution">
          组数的 SHAP 贡献 <strong className="mono" title={fullContribution}>{contribution}</strong>（对数几率）
          <span>按绝对值排第 <b>{absoluteRank}</b> / {featureCount} 名</span>
        </p>
        {count > 0 && (
          <details>
            <summary>查看 {count} 组配对流水</summary>
            <div className="ac-table-scroll ac-pair-scroll">
              <table className="ac-table ac-pair-table" aria-label="等额收付配对明细">
                <thead>
                  <tr>{["组别", "等额金额", "间隔", "收款流水", "付款流水"].map((title) => (
                    <th key={title} scope="col">{title}</th>
                  ))}</tr>
                </thead>
                <tbody>
                  {pairs.map((pair, index) => (
                    <tr key={pair.incoming.sourceRow ?? pair.incoming.txId}>
                      <th scope="row">{index + 1}</th>
                      <td className="mono">{money(pair.amount)}</td>
                      <td className="mono">{pair.elapsedSeconds} 秒</td>
                      {(["incoming", "outgoing"] as const).map((side) => {
                        const leg = pair[side];
                        const label = side === "incoming" ? "收款" : "付款";
                        return (
                          <td key={side}>
                            <button type="button" className="ac-link mono"
                              aria-label={`定位第 ${index + 1} 组${label}流水 ${leg.txId}`}
                              title={leg.txId + (leg.sourceRow == null ? " · 模拟注入" : " · 源行 " + leg.sourceRow)}
                              onClick={() => onLocate(leg)}>
                              TX_{leg.txId.slice(-6)}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </div>
    </section>
  );
}
