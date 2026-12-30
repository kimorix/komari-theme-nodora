import type { CSSProperties } from "react";
import { Link } from "react-router";
import { Flag } from "@/components/ui/Flag";
import { formatBillingCycle } from "@/features/billing/billing";
import { formatCnyMoney, formatSignedCny } from "@/features/billing/cost";
import type { AssetsListProps } from "./AssetsTable";
import { formatCostExpiry, premiumTone, type AssetDetail, type RenewalNote } from "./assetsModel";

/** 手机端：每台节点一张卡片。 */
export function AssetsCardList({ rows, renewalByUuid, isHighlighted }: AssetsListProps) {
  return (
    <div className="assets-card-list">
      {rows.map((detail) => (
        <AssetCard
          key={detail.uuid}
          detail={detail}
          renewal={renewalByUuid.get(detail.uuid)}
          highlighted={isHighlighted(detail.uuid)}
        />
      ))}
    </div>
  );
}

interface AssetCardProps {
  detail: AssetDetail;
  renewal: RenewalNote | undefined;
  highlighted: boolean;
}

function AssetCard({ detail, renewal, highlighted }: AssetCardProps) {
  const { counted } = detail;
  return (
    <div
      className="cost-summary-detail-item"
      data-highlight={highlighted ? "true" : undefined}
      data-counted={counted}
      data-renewal-tone={renewal?.tone}
      title={detail.name}
    >
      <div className="cost-summary-detail-head">
        <Link
          to={`/instance/${encodeURIComponent(detail.uuid)}`}
          className="cost-summary-detail-name"
        >
          <Flag region={detail.region} size={12} />
          <span className="cost-summary-detail-title">{detail.name}</span>
        </Link>
        <strong title="剩余价值">{counted ? formatCnyMoney(detail.remainingCny) : "—"}</strong>
      </div>
      <div className="cost-summary-detail-meta">
        <span className="cost-summary-price-chip">
          {detail.note ||
            `${formatCnyMoney(detail.priceCny)}/${formatBillingCycle(detail.billingCycleDays)}`}
        </span>
        {counted && detail.monthlyCny > 0 && (
          <span className="cost-summary-price-chip" title="按账单周期折算到每月">
            月均 {formatCnyMoney(detail.monthlyCny)}
          </span>
        )}
        {detail.premiumCny !== 0 && <PremiumChips detail={detail} />}
        <span className="cost-summary-expire-label" data-tone={renewal?.tone}>
          {formatCostExpiry(detail.expiredAt)}
          {renewal && <small>{renewal.label}</small>}
        </span>
      </div>
    </div>
  );
}

function PremiumChips({ detail }: { detail: AssetDetail }) {
  const toneStyle = { "--cost-premium-color": premiumTone(detail.premiumCny) } as CSSProperties;
  return (
    <>
      <span
        className="cost-summary-premium-chip"
        style={toneStyle}
        title="收购溢价（正数=多花钱溢价买入，负数=折价买入）"
      >
        {formatSignedCny(detail.premiumCny)} 溢价
      </span>
      {detail.amortMonths != null && (
        <span
          className="cost-summary-premium-chip"
          title="溢价月摊 = 收购溢价 ÷ 摊销月数（收购日 → 到期日；无到期按已持有）"
        >
          月摊 {formatSignedCny(detail.premiumMonthlyCny)} · 摊 {Math.round(detail.amortMonths)} 月
        </span>
      )}
    </>
  );
}
