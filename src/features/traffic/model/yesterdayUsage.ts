import { formatBytes } from "@/utils/format";
import type { TodayTrafficStat } from "./trafficStats";

export interface YesterdayUsage {
  /** 直接可显示的读数；采样不足一整天时前面带“≥”。 */
  text: string;
  /** 悬停说明。 */
  hint: string;
}

/** 没有采样就不显示昨日，避免把“没数据”读成“没流量”。 */
export function yesterdayUsage({
  stat,
  incomplete,
}: {
  stat: TodayTrafficStat | null;
  incomplete: boolean;
}): YesterdayUsage | null {
  if (!stat?.hasSamples) {
    return null;
  }
  const label = formatBytes(stat.trafficUp + stat.trafficDown);
  return {
    text: incomplete ? `≥ ${label}` : label,
    hint: incomplete ? "昨日采样不足一整天，实际用量可能更高" : "昨日全天用量",
  };
}
