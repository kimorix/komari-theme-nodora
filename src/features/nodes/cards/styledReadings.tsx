// 清爽 / 数据风格共用的读数：同一份数据在各视图里只换外层排版，取值与离线口径只在这里定。
import type { CSSProperties } from "react";
import { clsx } from "clsx";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";
import { rateCell } from "@/features/nodes/model/styledViews";
import type { TrafficDisplay } from "@/features/traffic/model/traffic";
import { formatBytes, type ByteRateDisplay } from "@/utils/format";
import { formatPercentValue } from "./nodeCardShared";
import type { StyledCardModel } from "@/features/nodes/hooks/useStyledCard";
import { Pct, worstLoss, type PingRow } from "./shared";

/** 节点数据已就绪的卡片模型。 */
export type ReadyCardModel = Exclude<StyledCardModel, { node: undefined }>;

export type ResourceKey = "cpu" | "memory" | "disk" | "load";

export interface ResourceMetric {
  key: ResourceKey;
  label: string;
  /** 百分比；负载是 1 分钟均值。 */
  value: number;
  /** 条 / 柱的占比 0–1。 */
  fraction: number;
  color: string;
  /** 已用量；CPU 与负载没有。 */
  used?: string;
  /** 总量；CPU 是核数，负载没有。 */
  total?: string;
}

/** CPU、内存、磁盘、负载四项，各视图按同一顺序渲染。 */
export function resourcesOf({ node, loadFraction }: ReadyCardModel): ResourceMetric[] {
  return [
    {
      key: "cpu",
      label: "CPU",
      value: node.cpuPct,
      fraction: node.cpuPct / 100,
      color: "var(--progress-cpu)",
      total: `${node.cpu_cores || 0} 核`,
    },
    {
      key: "memory",
      label: "内存",
      value: node.ramPct,
      fraction: node.ramPct / 100,
      color: "var(--progress-memory)",
      used: formatBytes(node.ramUsed),
      total: formatBytes(node.ramTotal),
    },
    {
      key: "disk",
      label: "磁盘",
      value: node.diskPct,
      fraction: node.diskPct / 100,
      color: "var(--progress-disk)",
      used: formatBytes(node.diskUsed),
      total: formatBytes(node.diskTotal),
    },
    {
      key: "load",
      label: "负载",
      value: node.load1,
      fraction: loadFraction,
      color: "var(--progress-load)",
    },
  ];
}

/** “2.88 / 8.00 GB”“347 MB / 1.93 GB”“4 核”：单位相同只写一次；负载用各视图自己的说明。 */
export function resourceDetail({ used, total }: ResourceMetric, loadDetail: string): string {
  if (!used || !total) {
    return total ?? loadDetail;
  }
  const [value, unit] = used.split(" ");
  return `${total.endsWith(` ${unit}`) ? value : used} / ${total}`;
}

/** 经典视图的读数：数字与单位分开；负载保留两位小数、没有单位。 */
export function resourceReading({ key, value }: ResourceMetric): { value: string; unit: string } {
  return key === "load"
    ? { value: value.toFixed(2), unit: "" }
    : { value: formatPercentValue(value), unit: "%" };
}

interface ResourceValueProps {
  metric: ResourceMetric;
  stale: boolean;
  /** 负载达到核数时用提醒色（只有小卡数据风格启用）。 */
  warnOnFullLoad?: boolean;
}

export function ResourceValue({ metric, stale, warnOnFullLoad }: ResourceValueProps) {
  if (metric.key !== "load") {
    return <Pct value={metric.value} stale={stale} />;
  }
  const warn = warnOnFullLoad && !stale && metric.fraction >= 1;
  return (
    <b className={clsx("sc-num", stale && "is-stale", warn && "is-warn")}>
      {metric.value.toFixed(2)}
    </b>
  );
}

/** “数字 + 小单位”；没有单位（—）时用弱化色。 */
export function Reading({
  value,
  unit,
  className,
}: ByteRateDisplay & { className?: string }) {
  return (
    <b className={clsx("sc-num", !unit && "is-muted", className)}>
      {value}
      {unit && <small>{unit}</small>}
    </b>
  );
}

/** 实时速率；离线显示 —，不显示 0。 */
export function Rate({
  rate,
  stale,
  className,
}: {
  rate: ByteRateDisplay;
  stale: boolean;
  className?: string;
}) {
  return <Reading {...rateCell(rate, stale)} className={className} />;
}

/** 连接数；离线时保留最后已知值并灰化。 */
export function Count({ value, stale, prefix }: { value: number; stale: boolean; prefix?: string }) {
  return (
    <b className={clsx("sc-num", stale && "is-stale")}>
      {prefix}
      {value.toLocaleString()}
    </b>
  );
}

export function LatencyDot({ latency, stale }: { latency: number | null; stale: boolean }) {
  return (
    <span
      className="sc-lat-dot"
      style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(latency) }}
      aria-hidden
    />
  );
}

/** 各线路里丢包最重的一条；都没有数值时退回第一条。 */
export function summaryLoss(rows: readonly PingRow[], stale: boolean): number | null {
  if (stale) {
    return null;
  }
  return worstLoss(rows)?.loss ?? rows[0]?.loss ?? null;
}

/** 额度用到这个比例起，已用量改用提醒色。 */
const QUOTA_WARN_FRACTION = 0.85;

/** “45.5 GB / 4.00 TB” 拆成已用与上限，附已用量的提醒色。 */
export function quotaParts({ detail, fraction }: TrafficDisplay): {
  used: string;
  limit: string;
  usedStyle: CSSProperties | undefined;
} {
  const [used, limit] = detail.split(" / ");
  return {
    used,
    limit,
    usedStyle: fraction >= QUOTA_WARN_FRACTION ? { color: "var(--ink-warn)" } : undefined,
  };
}

/** 小卡的三个显示开关；设置未就绪前按关处理，避免首屏闪一下再收起。 */
export function compactSwitches(
  settings: {
    isReady: boolean;
    compactShowTrafficTotal: boolean;
    compactShowBilling: boolean;
    compactShowUptime: boolean;
  },
  showCosts: boolean,
  isOffline: boolean,
) {
  return {
    showTotal: settings.isReady && settings.compactShowTrafficTotal,
    showBilling: settings.isReady && settings.compactShowBilling && showCosts,
    // 离线时“在线 N 天”是误导，不显示。
    showOnline: settings.isReady && settings.compactShowUptime && !isOffline,
  };
}
