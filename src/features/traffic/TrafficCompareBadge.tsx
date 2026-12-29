import { Minus, TrendingDown, TrendingUp } from "lucide-react";
import {
  compareTraffic,
  describeTrafficCompare,
  formatTrafficCompare,
} from "@/features/traffic/model/trafficCompare";

/**
 * 今日 vs 昨日对比小胶囊。用倾斜趋势图标而非 ↑↓，避免与“上行/下行”箭头混淆；
 * 增长暖色、减少冷色、持平/不可比中性，不用红绿暗示好坏。
 * 昨日不完整（incomplete）时固定显示“—”，标注由调用方保留。
 */
export function TrafficCompareBadge({
  today,
  yesterday,
  incomplete = false,
  label,
  className,
  basis,
}: {
  today: number | null | undefined;
  yesterday: number | null | undefined;
  incomplete?: boolean;
  /** 前缀文字，如“↑”“↓”“较昨日”，用于区分方向。 */
  label?: string;
  className?: string;
  /** 口径说明，替换 title 里默认的“今日截至目前 对比 昨日全天”。 */
  basis?: string;
}) {
  const result = incomplete ? { pct: null, direction: "none" as const } : compareTraffic(today, yesterday);
  const text = formatTrafficCompare(result);
  const title = describeTrafficCompare(result, {
    incomplete,
    yesterdayZero: yesterday === 0,
    base: basis,
  });
  const Icon =
    result.direction === "up" ? TrendingUp : result.direction === "down" ? TrendingDown : result.direction === "flat" ? Minus : null;
  return (
    <span
      className={`traffic-compare is-${result.direction}${className ? ` ${className}` : ""}`}
      title={label ? `${label} ${title}` : title}
      aria-label={label ? `${label} ${title}` : title}
      role="img"
    >
      {label && <span className="traffic-compare-label" aria-hidden>{label}</span>}
      {Icon && <Icon size={11} strokeWidth={2.4} aria-hidden />}
      <span className="traffic-compare-text" aria-hidden>{text}</span>
    </span>
  );
}
