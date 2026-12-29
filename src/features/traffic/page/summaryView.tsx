import type { ReactNode } from "react";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import { formatBytes } from "@/utils/format";
import type { TrafficPageData } from "./useTrafficPage";

const DAY_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  weekday: "short",
});

export interface SummaryView {
  dayLabel: string;
  total: string;
  up: string;
  down: string;
  /** 昨日没有可用数据时为 null。 */
  yesterday: { total: string; dirs: string } | null;
  /** 三枚较昨日胶囊；今日无采样或昨日未就绪时为 null。 */
  compare: { total: ReactNode; up: ReactNode; down: ReactNode } | null;
}

/** “今日流量”汇总卡的取值：桌面与手机两种排版共用同一份。 */
export function summaryViewOf(data: TrafficPageData): SummaryView {
  const { today, yesterday, yesterdayStatus } = data;
  const hasToday = today.sampledCount > 0;
  const ready = yesterdayStatus === "ready";
  const text = (bytes: number) => (hasToday ? formatBytes(bytes) : "—");
  const { compare } = yesterday;
  const badge = (now: number, before: number, className?: string) => (
    <TrafficCompareBadge
      today={now}
      yesterday={before}
      incomplete={compare.nodes === 0}
      basis={data.basisText}
      className={className}
    />
  );
  return {
    dayLabel: DAY_FORMATTER.format(data.now),
    total: text(today.totalUp + today.totalDown),
    up: text(today.totalUp),
    down: text(today.totalDown),
    yesterday: ready
      ? {
          total: formatBytes(yesterday.up + yesterday.down),
          dirs: `↑ ${formatBytes(yesterday.up)} · ↓ ${formatBytes(yesterday.down)}`,
        }
      : null,
    compare:
      hasToday && ready
        ? {
            total: badge(
              compare.todayUp + compare.todayDown,
              compare.yesterdayUp + compare.yesterdayDown,
              "is-plain",
            ),
            up: badge(compare.todayUp, compare.yesterdayUp),
            down: badge(compare.todayDown, compare.yesterdayDown),
          }
        : null,
  };
}
