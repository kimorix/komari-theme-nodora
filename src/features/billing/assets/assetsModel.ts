import { formatCnyMoney, formatSignedCny, type CostSummary } from "@/features/billing/cost";
import { getExpireDaysRemaining, LONG_TERM_EXPIRE_DAYS } from "@/utils/format";

export type AssetsSummary = CostSummary;
export type AssetDetail = AssetsSummary["details"][number];
export type AssetsSortField =
  | "weight"
  | "price"
  | "monthly"
  | "remaining"
  | "premium"
  | "premiumMonthly"
  | "expiry";
export type AssetsSortDirection = "asc" | "desc";

export interface AssetsSort {
  field: AssetsSortField;
  direction: AssetsSortDirection;
}

export const DEFAULT_SORT: AssetsSort = { field: "weight", direction: "asc" };

/** 第一次点某一列时的方向：金额从大到小，权重与到期从小到大。 */
const NATURAL_DIRECTION: Record<AssetsSortField, AssetsSortDirection> = {
  weight: "asc",
  price: "desc",
  monthly: "desc",
  remaining: "desc",
  premium: "desc",
  premiumMonthly: "desc",
  expiry: "asc",
};

/** 剩余天数不超过它时，临期提醒用更醒目的颜色。 */
const CRITICAL_RENEWAL_DAYS = 3;

export function reverseSort(sort: AssetsSort): AssetsSort {
  return { ...sort, direction: sort.direction === "asc" ? "desc" : "asc" };
}

/** 再点同一列反向；换列用该列的自然方向。 */
export function nextSort(sort: AssetsSort, field: AssetsSortField): AssetsSort {
  return field === sort.field ? reverseSort(sort) : { field, direction: NATURAL_DIRECTION[field] };
}

function sortValue(detail: AssetDetail, field: AssetsSortField): number {
  switch (field) {
    case "price":
      return detail.priceCny;
    case "monthly":
      return detail.counted ? detail.monthlyCny : 0;
    case "remaining":
      return detail.remainingCny;
    case "premium":
      return detail.premiumCny;
    case "premiumMonthly":
      return detail.premiumMonthlyCny;
    case "expiry":
      return getExpireDaysRemaining(detail.expiredAt) ?? Number.POSITIVE_INFINITY;
    default:
      return detail.weight;
  }
}

/** 相等返回 0；不直接相减，两个 Infinity（都没有到期日）相减会得到 NaN。 */
function compareNumbers(left: number, right: number): number {
  if (left === right) {
    return 0;
  }
  return left < right ? -1 : 1;
}

/** 计入统计的节点始终在前；同值按名称排。 */
export function sortAssetDetails(details: readonly AssetDetail[], sort: AssetsSort): AssetDetail[] {
  const sign = sort.direction === "asc" ? 1 : -1;
  // 排序键先算好，避免比较器里 O(n log n) 次重复解析到期日。
  return details
    .map((detail) => ({ detail, key: sortValue(detail, sort.field) }))
    .sort(
      (a, b) =>
        Number(b.detail.counted) - Number(a.detail.counted) ||
        compareNumbers(a.key, b.key) * sign ||
        a.detail.name.localeCompare(b.detail.name, "zh-CN"),
    )
    .map(({ detail }) => detail);
}

export function formatCostExpiry(expiredAt: string): string {
  const days = getExpireDaysRemaining(expiredAt);
  if (days == null) {
    return "到期未知";
  }
  if (days > LONG_TERM_EXPIRE_DAYS) {
    return "长期";
  }
  if (days < 0) {
    return "已过期";
  }
  return days === 0 ? "今日到期" : `${days} 天后到期`;
}

export function premiumTone(value: number): string {
  if (value > 0) {
    return "var(--status-error)";
  }
  return value < 0 ? "var(--status-success)" : "var(--text-tertiary)";
}

export interface RenewalNote {
  tone: "critical" | "warning";
  label: string;
}

export function renewalNoteOf(daysRemaining: number): RenewalNote {
  return {
    tone: daysRemaining <= CRITICAL_RENEWAL_DAYS ? "critical" : "warning",
    label: daysRemaining < 0 ? "已过期" : "即将到期",
  };
}

export interface LedgerRow {
  label: string;
  value: string;
  tone?: string;
  title?: string;
}

const PENDING_VALUE = "--";

/** 汇总卡右侧的账目；溢价相关的行只在填写过溢价时出现。 */
export function buildLedgerRows(summary: AssetsSummary | null): LedgerRow[] {
  if (!summary) {
    return [
      { label: "年化总支出", value: PENDING_VALUE },
      { label: "月均支出", value: PENDING_VALUE },
    ];
  }
  const rows: LedgerRow[] = [
    { label: "年化总支出", value: formatCnyMoney(summary.totalCny) },
    { label: "月均支出", value: formatCnyMoney(summary.monthlyCny) },
  ];
  const hasPremium = summary.details.some((detail) => detail.premiumCny !== 0);
  if (hasPremium) {
    rows.push({
      label: "溢价盈亏",
      value: formatSignedCny(summary.premiumTotalCny),
      tone: premiumTone(summary.premiumTotalCny),
      title:
        "所有节点「收购溢价」的加总（正数=溢价多花钱，负数=折价少花钱），只反映溢价本身的赚亏，不叠加到剩余价值/年化/月均里",
    });
  }
  if (summary.premiumMonthlyTotalCny !== 0) {
    rows.push({
      label: "真实月均",
      value: formatCnyMoney(summary.effectiveMonthlyCny),
      title:
        "月均支出 + 溢价月摊（各节点溢价 ÷ 收购日至到期日的月数，无到期按已持有月数；仅计入填写了收购日期的节点），仅作参考，不改变月均支出口径",
    });
  }
  if (hasPremium) {
    rows.push({
      label: "实际剩余价值",
      value: formatCnyMoney(summary.actualRemainingCny),
      title: "剩余价值 + 尚未摊销的溢价；固定期限节点的溢价随到期临近衰减，到期后归零",
    });
  }
  return rows;
}

/** 页面底部展示的外币，按常用程度排列。 */
const DISPLAY_CURRENCIES = ["USD", "HKD", "EUR", "GBP", "JPY"];

export interface ExchangeRateRow {
  code: string;
  /** 1 单位外币折合人民币。 */
  value: number;
}

export function buildExchangeRateRows(
  rates: Readonly<Record<string, number>> | undefined,
): ExchangeRateRow[] {
  const cny = rates?.CNY;
  if (!rates || !cny) {
    return [];
  }
  return DISPLAY_CURRENCIES.filter((code) => rates[code]).map((code) => ({
    code,
    value: cny / rates[code],
  }));
}
