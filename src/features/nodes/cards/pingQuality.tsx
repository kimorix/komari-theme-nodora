// 首页单条 Ping 的延迟 / 丢包：各经典视图只换排版，取值、空状态与悬停口径只在这里定。
import * as React from "react";
import { Clock3, Unplug, type LucideIcon } from "lucide-react";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { QualityBars } from "@/features/ping/QualityBars";
import type { PingOverviewBucket } from "@/types/komari";
import { pingEmptyLabels } from "./nodeCardShared";
import type { ReadyCardModel } from "./styledReadings";

export type PingKind = "latency" | "loss";

/** 只含约 60 秒才变一次的字段：传给 memo 组件，不随每秒的指标刷新重渲染。 */
export type PingQuality = Pick<
  ReadyCardModel,
  | "ping"
  | "pingBuckets"
  | "latencyColor"
  | "lossColor"
  | "hasRealHomepagePingBinding"
  | "shouldRenderPingBars"
  | "pingLoading"
  | "pingError"
  | "isOffline"
>;

export function pingQualityOf(model: ReadyCardModel): PingQuality {
  return {
    ping: model.ping,
    pingBuckets: model.pingBuckets,
    latencyColor: model.latencyColor,
    lossColor: model.lossColor,
    hasRealHomepagePingBinding: model.hasRealHomepagePingBinding,
    shouldRenderPingBars: model.shouldRenderPingBars,
    pingLoading: model.pingLoading,
    pingError: model.pingError,
    isOffline: model.isOffline,
  };
}

export interface PingMetric {
  Icon: LucideIcon;
  label: string;
  /** 没有样本时为 null，显示 empty 里的说明。 */
  value: string | null;
  unit: string;
  ink: string;
  empty: { title: string; text: string };
}

export function pingMetricOf(quality: PingQuality, kind: PingKind): PingMetric {
  const { ping } = quality;
  const empty = pingEmptyLabels(
    quality.hasRealHomepagePingBinding,
    quality.pingLoading,
    quality.pingError,
  );
  if (kind === "latency") {
    const value = ping.lastValue == null ? null : `${Math.round(ping.lastValue)}`;
    return { Icon: Clock3, label: "延迟", value, unit: "ms", ink: quality.latencyColor, empty };
  }
  const value = ping.loss == null ? null : ping.loss.toFixed(1);
  return { Icon: Unplug, label: "丢包", value, unit: "%", ink: quality.lossColor, empty };
}

/** 刷新失败但还有上次数据时的提示。 */
export const PING_STALE_TITLE = "首页 Ping 刷新失败，显示上次数据";

export function hasStalePing({ ping, pingError, isOffline }: PingQuality): boolean {
  return !isOffline && pingError && (ping.lastValue != null || ping.loss != null);
}

export interface PingHover {
  indexOf: (kind: PingKind) => number | null;
  onLatency: (index: number | null) => void;
  onLoss: (index: number | null) => void;
}

/** 延迟与丢包两张图的悬停互斥：移到一张上，另一张的提示就收起。 */
export function usePingHover(): PingHover {
  const [hovered, setHovered] = React.useState<{ kind: PingKind; index: number } | null>(null);
  const update = React.useCallback((kind: PingKind, index: number | null) => {
    setHovered((current) => {
      if (index != null) {
        return { kind, index };
      }
      return current?.kind === kind ? null : current;
    });
  }, []);
  const onLatency = React.useCallback((index: number | null) => update("latency", index), [update]);
  const onLoss = React.useCallback((index: number | null) => update("loss", index), [update]);
  return {
    indexOf: (kind) => (hovered?.kind === kind ? hovered.index : null),
    onLatency,
    onLoss,
  };
}

interface PingChartProps {
  kind: PingKind;
  buckets: PingOverviewBucket[];
  hover: PingHover;
  redrawKey: string;
  height?: number;
}

export function PingChart({ kind, buckets, hover, redrawKey, height }: PingChartProps) {
  const Bars = kind === "latency" ? LatencyBars : QualityBars;
  return (
    <Bars
      buckets={buckets}
      redrawKey={redrawKey}
      height={height}
      onHoverIndex={kind === "latency" ? hover.onLatency : hover.onLoss}
      keyboardAccessible
    />
  );
}

export function PingChartTooltip({
  kind,
  buckets,
  hover,
}: Pick<PingChartProps, "kind" | "buckets" | "hover">) {
  const index = hover.indexOf(kind);
  const bucket = index == null ? null : buckets[index];
  return (
    <HealthBucketTooltip
      text={bucket ? formatHealthBucketTooltip(bucket, kind) : null}
      index={index}
      count={buckets.length}
    />
  );
}
