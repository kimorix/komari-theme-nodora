import { formatCnyMoney } from "@/features/billing/cost";
import type { ExchangeRateRow } from "./assetsModel";

/** 收起时一行里最多列几种外币。 */
const SUMMARY_CURRENCY_COUNT = 3;

export function ExchangeRateDetails({ rows }: { rows: ExchangeRateRow[] }) {
  const summary = rows
    .slice(0, SUMMARY_CURRENCY_COUNT)
    .map((row) => `${row.code} ${formatCnyMoney(row.value)}`)
    .join(" · ");
  return (
    <details className="cost-summary-rate-details">
      <summary>
        <span>汇率</span>
        <strong>{summary || "暂无汇率"}</strong>
      </summary>
      {rows.length > 0 ? (
        <div className="cost-summary-rate-list" aria-label="汇率">
          {rows.map((row) => (
            <div className="cost-summary-rate-item" key={row.code}>
              <span>1 {row.code}</span>
              <strong>{formatCnyMoney(row.value)}</strong>
            </div>
          ))}
        </div>
      ) : (
        <div className="cost-summary-empty is-compact">暂无可用汇率</div>
      )}
    </details>
  );
}
