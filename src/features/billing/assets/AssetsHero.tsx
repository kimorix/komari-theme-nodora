import type { ShareSlice } from "@/features/billing/assetShare";
import { formatCnyMoney } from "@/features/billing/cost";
import { RemainingShareDonut } from "@/features/billing/RemainingShareDonut";
import { buildLedgerRows, type AssetsSummary } from "./assetsModel";

interface AssetsHeroProps {
  /** 汇率还没取到时为 null。 */
  summary: AssetsSummary | null;
  slices: ShareSlice[];
  activeSlice: string | null;
  onActiveSlice: (key: string | null) => void;
}

export function AssetsHero({ summary, slices, activeSlice, onActiveSlice }: AssetsHeroProps) {
  return (
    <section className="assets-hero" aria-label="资产汇总">
      <span className="assets-hero-mark" aria-hidden>
        ¥
      </span>
      <div className="assets-hero-main">
        <div className="assets-hero-figure">
          <span className="assets-eyebrow" title="按各节点账单价格折算的剩余价值，不含收购溢价">
            剩余价值
          </span>
          <HeroMoney value={summary ? summary.remainingCny : null} />
        </div>
        {slices.length > 1 && (
          <RemainingShareDonut slices={slices} active={activeSlice} onActive={onActiveSlice} />
        )}
      </div>
      <dl className="assets-ledger">
        {buildLedgerRows(summary).map((row) => (
          <div className="assets-ledger-row" key={row.label} title={row.title}>
            <dt>{row.label}</dt>
            <dd style={row.tone ? { color: row.tone } : undefined}>{row.value}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

/** "¥ 1,234.56" → 货币符号 / 整数位 / 小数位三段，按报表数字惯例分级排印。 */
function HeroMoney({ value }: { value: number | null }) {
  if (value == null) {
    return <span className="assets-hero-value is-pending">计算中</span>;
  }
  const [int, frac = "00"] = formatCnyMoney(value).replace("¥", "").trim().split(".");
  return (
    <span className="assets-hero-value">
      <span className="assets-hero-currency">¥</span>
      {int}
      <span className="assets-hero-frac">.{frac}</span>
    </span>
  );
}
