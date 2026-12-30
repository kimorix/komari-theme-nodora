// 今日 vs 昨日流量对比：纯函数，供流量统计页、弹层、详情页、列表行共用。
// 注意“今日”是截至当前的部分日，对比只是参考，UI 需在 title 中说明“今日截至目前”。

import type { NodeTrafficTotals } from "@/types/komari";
import { validBytes } from "./traffic";

type TrafficCompareDirection = "up" | "down" | "flat" | "none";

interface TrafficCompareResult {
  /** 相对昨日的变化百分比（+12.5 表示多 12.5%）；昨日为 0 或输入无效时为 null。 */
  pct: number | null;
  /** up=较昨日多，down=较昨日少，flat=持平，none=无法比较。 */
  direction: TrafficCompareDirection;
}

/** |变化| 低于此百分比视为持平，避免 0.1% 的抖动也显示箭头。 */
const TRAFFIC_COMPARE_FLAT_PCT = 0.5;

const NONE: TrafficCompareResult = { pct: null, direction: "none" };

export function compareTraffic(
  today: number | null | undefined,
  yesterday: number | null | undefined,
): TrafficCompareResult {
  if (!validBytes(today) || !validBytes(yesterday)) {
    return NONE;
  }
  if (yesterday === 0) {
    // 昨日为 0：两边都是 0 算持平；否则无基数，不给百分比。
    return today === 0 ? { pct: 0, direction: "flat" } : NONE;
  }
  const pct = ((today - yesterday) / yesterday) * 100;
  if (Math.abs(pct) < TRAFFIC_COMPARE_FLAT_PCT) {
    return { pct, direction: "flat" };
  }
  return { pct, direction: pct > 0 ? "up" : "down" };
}

/** 展示文本：+12% / -8.4% / 持平 / —。10% 以内保留 1 位小数，超过 999% 封顶显示。 */
export function formatTrafficCompare(result: TrafficCompareResult): string {
  if (result.direction === "none" || result.pct == null) {
    return "—";
  }
  if (result.direction === "flat") {
    return "持平";
  }
  const abs = Math.abs(result.pct);
  const sign = result.pct > 0 ? "+" : "-";
  if (abs > 999) {
    return `${sign}999%+`;
  }
  const text = abs < 10 ? abs.toFixed(1).replace(/\.0$/, "") : Math.round(abs).toString();
  return `${sign}${text}%`;
}

/** 对比提示文案（用作 title / aria-label）。 */
export function describeTrafficCompare(
  result: TrafficCompareResult,
  options: { incomplete?: boolean; yesterdayZero?: boolean; base?: string } = {},
): string {
  // 默认口径“今日截至目前 对比 昨日全天”（弹层、详情页等仍用）；流量详情页传同时段口径（samePeriodCompare）。
  const base = options.base ?? "今日截至目前 对比 昨日全天";
  if (options.incomplete) {
    return `${base}：昨日数据不完整，不作对比`;
  }
  if (result.direction === "none") {
    return options.yesterdayZero ? `${base}：昨日为 0，无法计算百分比` : `${base}：暂无可比数据`;
  }
  if (result.direction === "flat") {
    return `${base}：基本持平`;
  }
  return `${base}：较昨日 ${formatTrafficCompare(result)}`;
}

export interface DayTrafficEntry extends NodeTrafficTotals {
  hasSamples: boolean;
  incomplete?: boolean;
}

export interface TopTrafficPick extends NodeTrafficTotals {
  total: number;
  /** 该节点自身数据不完整。 */
  incomplete: boolean;
  /** 参与排名的其它节点里有数据不完整的（排名可能不准）。 */
  othersIncomplete: boolean;
}

/** 取上下行合计最多的节点；只看有采样且合计 > 0 的，并列时按传入顺序取第一个。 */
export function pickTopTrafficNode(entries: Iterable<DayTrafficEntry>): TopTrafficPick | null {
  let top: TopTrafficPick | null = null;
  let anyIncomplete = false;
  for (const entry of entries) {
    if (!entry.hasSamples) {
      continue;
    }
    const total = entry.trafficUp + entry.trafficDown;
    if (!Number.isFinite(total) || total <= 0) {
      continue;
    }
    if (entry.incomplete) {
      anyIncomplete = true;
    }
    if (!top || total > top.total) {
      top = {
        uuid: entry.uuid,
        total,
        trafficUp: entry.trafficUp,
        trafficDown: entry.trafficDown,
        incomplete: entry.incomplete === true,
        othersIncomplete: false,
      };
    }
  }
  if (top) {
    top.othersIncomplete = anyIncomplete && !top.incomplete;
  }
  return top;
}
