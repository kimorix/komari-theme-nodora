import {
  getExpireDaysRemaining,
  LONG_TERM_EXPIRE_DAYS,
  TWO_DECIMAL_NUMBER_FORMATTER,
} from "@/utils/format";

/** 账单周期档位天数：周期档位政策只存在这一处，cost.ts 的摊销也共用它。 */
export const BILLING_CYCLE_DAYS = {
  MONTH: 30,
  QUARTER: 90,
  /** Komari 官方管理端的季付预设(92 天):按「季」展示,days 保留 92。 */
  KOMARI_QUARTER: 92,
  HALF_YEAR: 180,
  /** Komari 官方管理端的半年付预设(184 天):按「半年」展示,days 保留 184。 */
  KOMARI_HALF_YEAR: 184,
  YEAR: 365,
  /** 商用年（360 天）：按「年」展示，但 days 保留原值 360，摊销不悄悄改成 365。 */
  COMMERCIAL_YEAR: 360,
} as const;

const INT_PRICE_FORMATTER = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
});
function formatPriceNumber(value: number) {
  return (Number.isInteger(value) ? INT_PRICE_FORMATTER : TWO_DECIMAL_NUMBER_FORMATTER).format(value);
}

function isLongTermExpire(value: string | number | null | undefined) {
  if (value == null) {
    return false;
  }
  const days = getExpireDaysRemaining(value);
  return days != null && days > LONG_TERM_EXPIRE_DAYS;
}

type BillingCycleKind = "month" | "quarter" | "halfYear" | "year" | "lifetime";

/** 自由文本的周期写法 → 标准周期；写法政策只存在这一处。 */
const BILLING_CYCLE_WORDS: ReadonlyArray<readonly [BillingCycleKind, RegExp]> = [
  ["month", /^(monthly|month|mo|月|每月|月付)$/],
  ["quarter", /^(quarterly|quarter|季|季度|每季|季付)$/],
  ["halfYear", /^(semi-?annual(ly)?|halfyear|half-year|半年|半年付)$/],
  ["year", /^(annual(ly)?|yearly|year|yr|年|每年|年付)$/],
  ["lifetime", /^(lifetime|once|one-time|永久|一次性|买断)$/],
];

/** 永久/一次性买断没有周期天数，用 -1 表示。 */
const LIFETIME_DAYS = -1;

/** 固定档位的天数 → 周期。90/180 是本主题旧口径，92/184 是 Komari 官方预设，两套都认。 */
const CYCLE_KIND_BY_DAYS: ReadonlyMap<number, BillingCycleKind> = new Map<number, BillingCycleKind>([
  [LIFETIME_DAYS, "lifetime"],
  [BILLING_CYCLE_DAYS.MONTH, "month"],
  [BILLING_CYCLE_DAYS.QUARTER, "quarter"],
  [BILLING_CYCLE_DAYS.KOMARI_QUARTER, "quarter"],
  [BILLING_CYCLE_DAYS.HALF_YEAR, "halfYear"],
  [BILLING_CYCLE_DAYS.KOMARI_HALF_YEAR, "halfYear"],
  [BILLING_CYCLE_DAYS.YEAR, "year"],
  [BILLING_CYCLE_DAYS.COMMERCIAL_YEAR, "year"],
]);

const DAYS_BY_CYCLE_KIND: Record<BillingCycleKind, number> = {
  month: BILLING_CYCLE_DAYS.MONTH,
  quarter: BILLING_CYCLE_DAYS.QUARTER,
  halfYear: BILLING_CYCLE_DAYS.HALF_YEAR,
  year: BILLING_CYCLE_DAYS.YEAR,
  lifetime: LIFETIME_DAYS,
};

/** 把周期关键词归类成标准周期（不分大小写），识别不出时返回 null。 */
function classifyBillingCycleWord(word: string): BillingCycleKind | null {
  const normalized = word.toLowerCase();
  return BILLING_CYCLE_WORDS.find(([, pattern]) => pattern.test(normalized))?.[0] ?? null;
}

interface NormalizedBillingCycle {
  kind: BillingCycleKind | "days";
  /** 摊销天数;lifetime 为 -1 哨兵。 */
  days: number;
  /** kind === "year" 时的整年数(365/360 天均视为 1 年)。 */
  years?: number;
}

/** 天数写法的周期；0 与其他负数视为未设置，返回 null。 */
function normalizeCycleDays(days: number): NormalizedBillingCycle | null {
  const kind = CYCLE_KIND_BY_DAYS.get(days);
  if (kind) {
    return kind === "year" ? { kind, days, years: 1 } : { kind, days };
  }
  if (days <= 0) {
    return null;
  }
  return days % BILLING_CYCLE_DAYS.YEAR === 0
    ? { kind: "year", days, years: days / BILLING_CYCLE_DAYS.YEAR }
    : { kind: "days", days };
}

/**
 * 数字/文本账单周期的唯一归一化入口，标签渲染（formatBillingCycle）与成本摊销
 * （cost.ts billingCycleDays）共用。
 * 注意：360 天（商用年）按「年」展示，但 days 保留原值 360，摊销不悄悄改成 365；
 * 0/负数/不可解析视为未设置，回退年付。
 */
export function normalizeBillingCycle(
  value: string | number | null | undefined,
): NormalizedBillingCycle {
  const raw = String(value ?? "").trim();
  const numeric = Number(raw);
  // 仅当源是真实的非空数字时才当成天数：`Number("")` 是 0，会让未设置的周期渲染成“0天”。
  const byDays = raw !== "" && Number.isFinite(numeric) ? normalizeCycleDays(numeric) : null;
  if (byDays) {
    return byDays;
  }
  const kind = classifyBillingCycleWord(raw) ?? "year";
  const days = DAYS_BY_CYCLE_KIND[kind];
  return kind === "year" ? { kind, days, years: 1 } : { kind, days };
}

export function formatBillingCycle(value: string | number | null | undefined) {
  const cycle = normalizeBillingCycle(value);
  switch (cycle.kind) {
    case "lifetime":
      return "永久";
    case "month":
      return "月";
    case "quarter":
      return "季";
    case "halfYear":
      return "半年";
    case "year":
      return (cycle.years ?? 1) === 1 ? "年" : `${cycle.years}年`;
    case "days":
      return `${cycle.days}天`;
  }
}

export function formatRenewalPrice({
  price,
  currency,
  billing_cycle,
  expired_at,
}: {
  price: number;
  currency: string;
  billing_cycle?: string | number | null;
  expired_at?: string | number | null;
}) {
  if (!Number.isFinite(price)) {
    return null;
  }
  if (price === -1) {
    return "免费";
  }
  if (price === 0) {
    return isLongTermExpire(expired_at) ? "免费" : null;
  }
  if (price < 0) {
    return null;
  }

  const symbol = currency?.trim() || "¥";
  const cycle = formatBillingCycle(billing_cycle);
  return `${symbol}${formatPriceNumber(price)}/${cycle}`;
}
