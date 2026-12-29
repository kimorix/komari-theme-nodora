import { CalendarClock, ChevronDown, ChevronUp } from "lucide-react";
import { nextSort, reverseSort, type AssetsSort, type AssetsSortField } from "./assetsModel";

const MOBILE_SORT_OPTIONS: Array<{ field: AssetsSortField; label: string }> = [
  { field: "weight", label: "权重" },
  { field: "price", label: "价格" },
  { field: "premium", label: "溢价" },
  { field: "expiry", label: "到期" },
];

interface AssetsToolbarProps {
  count: number;
  renewalCount: number;
  sort: AssetsSort;
  onSort: (sort: AssetsSort) => void;
}

/** 明细标题行；右侧的排序控件只在手机上显示（桌面点表头排序）。 */
export function AssetsToolbar({ count, renewalCount, sort, onSort }: AssetsToolbarProps) {
  const ascending = sort.direction === "asc";
  const DirectionIcon = ascending ? ChevronUp : ChevronDown;
  return (
    <div className="assets-section-head">
      <span className="assets-eyebrow">明细</span>
      <span className="assets-count">{count} 台</span>
      {renewalCount > 0 && (
        <span className="assets-renewal-inline">
          <CalendarClock size={12} strokeWidth={2.1} />
          {renewalCount} 台临期
        </span>
      )}
      <div className="assets-mobile-tools">
        <div className="cost-summary-sort-tabs" role="group" aria-label="排序字段">
          {MOBILE_SORT_OPTIONS.map((option) => (
            <button
              key={option.field}
              type="button"
              className="cost-summary-sort-tab"
              data-active={sort.field === option.field}
              onClick={() => onSort(nextSort(sort, option.field))}
              aria-pressed={sort.field === option.field}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="cost-summary-action is-direction"
          onClick={() => onSort(reverseSort(sort))}
          aria-label={ascending ? "切换为倒序" : "切换为正序"}
          title={ascending ? "正序" : "倒序"}
        >
          <DirectionIcon size={15} />
        </button>
      </div>
    </div>
  );
}
