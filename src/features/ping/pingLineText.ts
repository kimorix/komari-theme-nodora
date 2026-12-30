import type { HomepagePingDisplayLine } from "@/types/komari";

export type MultiPingMetric = "latency" | "loss";

export function formatMetric(value: number, metric: MultiPingMetric): string {
  return metric === "latency" ? String(Math.round(value)) : value.toFixed(1);
}

const LOADING_TEXT = { full: "加载中", short: "..." } as const;
const ERROR_TEXT = { full: "加载失败", short: "!" } as const;

/** 还没有数值时写什么；加载与失败要和“确实没有样本”区分开。 */
export function describeMissing(
  loadState: HomepagePingDisplayLine["loadState"],
  style: "full" | "short",
  emptyText: string,
): string {
  if (loadState === "pending") {
    return LOADING_TEXT[style];
  }
  return loadState === "error" ? ERROR_TEXT[style] : emptyText;
}

/** 一条线路的完整说明，用作悬停提示。 */
export function describeLine(line: HomepagePingDisplayLine): string {
  if (line.isAssigned === false) {
    return `${line.taskName} · 后台未绑定该服务器`;
  }
  const latency =
    line.lastValue == null
      ? describeMissing(line.loadState, "full", "无样本")
      : `${formatMetric(line.lastValue, "latency")}ms`;
  const loss =
    line.loss == null
      ? describeMissing(line.loadState, "full", "—")
      : `${formatMetric(line.loss, "loss")}%`;
  const stale = line.loadState === "error" && (line.lastValue != null || line.loss != null);
  const staleNote = stale ? " · 刷新失败，显示上次数据" : "";
  return `${line.taskName} · 延迟 ${latency} · 丢包 ${loss}${staleNote}`;
}
