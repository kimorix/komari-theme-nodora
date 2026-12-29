import { Link } from "react-router";
import { ChevronDown, ChevronUp } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { formatBillingCycle } from "@/features/billing/billing";
import { formatCnyMoney, formatSignedCny } from "@/features/billing/cost";
import {
  formatCostExpiry,
  nextSort,
  premiumTone,
  type AssetDetail,
  type AssetsSort,
  type AssetsSortField,
  type RenewalNote,
} from "./assetsModel";

export interface AssetsListProps {
  rows: AssetDetail[];
  renewalByUuid: ReadonlyMap<string, RenewalNote>;
  isHighlighted: (uuid: string) => boolean;
}

interface AssetsTableProps extends AssetsListProps {
  sort: AssetsSort;
  onSort: (sort: AssetsSort) => void;
  /** 鼠标移到某行 / 移开（null），用来联动环形图。 */
  onHoverRow: (uuid: string | null) => void;
}

const NONE = "—";
const TABLE_COLUMNS: Array<{ field: AssetsSortField; label: string; numeric?: boolean }> = [
  { field: "weight", label: "节点" },
  { field: "price", label: "价格", numeric: true },
  { field: "monthly", label: "月均", numeric: true },
  { field: "remaining", label: "剩余价值", numeric: true },
  { field: "premium", label: "溢价", numeric: true },
  { field: "premiumMonthly", label: "溢价月摊", numeric: true },
  { field: "expiry", label: "到期", numeric: true },
];

export function AssetsTable({
  rows,
  renewalByUuid,
  isHighlighted,
  sort,
  onSort,
  onHoverRow,
}: AssetsTableProps) {
  return (
    <div className="assets-table-wrap">
      <table className="assets-table">
        <thead>
          <tr>
            {TABLE_COLUMNS.map((column) => (
              <SortHeader key={column.field} {...column} sort={sort} onSort={onSort} />
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((detail) => (
            <AssetRow
              key={detail.uuid}
              detail={detail}
              renewal={renewalByUuid.get(detail.uuid)}
              highlighted={isHighlighted(detail.uuid)}
              onHoverRow={onHoverRow}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

interface SortHeaderProps {
  field: AssetsSortField;
  label: string;
  numeric?: boolean;
  sort: AssetsSort;
  onSort: (sort: AssetsSort) => void;
}

function SortHeader({ field, label, numeric, sort, onSort }: SortHeaderProps) {
  const active = sort.field === field;
  const ascending = sort.direction === "asc";
  const ariaSort = ascending ? "ascending" : "descending";
  const Icon = ascending ? ChevronUp : ChevronDown;
  return (
    <th data-numeric={numeric || undefined} aria-sort={active ? ariaSort : undefined}>
      <button type="button" onClick={() => onSort(nextSort(sort, field))} data-active={active}>
        {label}
        {active && <Icon size={12} />}
      </button>
    </th>
  );
}

interface AssetRowProps {
  detail: AssetDetail;
  renewal: RenewalNote | undefined;
  highlighted: boolean;
  onHoverRow: (uuid: string | null) => void;
}

function AssetRow({ detail, renewal, highlighted, onHoverRow }: AssetRowProps) {
  const { counted } = detail;
  const hasMonthly = counted && detail.monthlyCny > 0;
  return (
    <tr
      data-counted={counted}
      data-renewal-tone={renewal?.tone}
      data-highlight={highlighted ? "true" : undefined}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          onHoverRow(detail.uuid);
        }
      }}
      onPointerLeave={(event) => {
        if (event.pointerType === "mouse") {
          onHoverRow(null);
        }
      }}
    >
      <td>
        <Link
          to={`/instance/${encodeURIComponent(detail.uuid)}`}
          className="assets-node-link"
          title={detail.name}
        >
          <Flag region={detail.region} size={12} />
          <span>{detail.name}</span>
        </Link>
      </td>
      <td data-numeric>
        {counted ? (
          `${formatCnyMoney(detail.priceCny)}/${formatBillingCycle(detail.billingCycleDays)}`
        ) : (
          <span className="assets-note-chip">{detail.note}</span>
        )}
      </td>
      <td data-numeric data-muted={!hasMonthly || undefined}>
        {hasMonthly ? formatCnyMoney(detail.monthlyCny) : NONE}
      </td>
      <td data-numeric data-strong>
        {counted ? formatCnyMoney(detail.remainingCny) : NONE}
      </td>
      <PremiumCells detail={detail} />
      <td data-numeric>
        <ExpiryCell expiredAt={detail.expiredAt} renewal={renewal} />
      </td>
    </tr>
  );
}

function PremiumCells({ detail }: { detail: AssetDetail }) {
  const hasPremium = detail.premiumCny !== 0;
  return (
    <>
      <td data-numeric>
        {hasPremium ? (
          <span style={{ color: premiumTone(detail.premiumCny) }}>
            {formatSignedCny(detail.premiumCny)}
          </span>
        ) : (
          NONE
        )}
      </td>
      <td data-numeric>
        {hasPremium && detail.amortMonths != null ? (
          <span
            title={`摊销 ${Math.round(detail.amortMonths)} 个月（收购日 → 到期日；无到期按已持有）`}
          >
            {formatSignedCny(detail.premiumMonthlyCny)}/月
          </span>
        ) : (
          NONE
        )}
      </td>
    </>
  );
}

function ExpiryCell({ expiredAt, renewal }: { expiredAt: string; renewal?: RenewalNote }) {
  if (!renewal) {
    return formatCostExpiry(expiredAt);
  }
  return (
    <span className="assets-expiry-reminder" data-tone={renewal.tone} title={renewal.label}>
      <span>{formatCostExpiry(expiredAt)}</span>
      <small>{renewal.label}</small>
    </span>
  );
}
