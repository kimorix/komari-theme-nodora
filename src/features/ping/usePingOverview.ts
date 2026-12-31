import * as React from "react";
import { useMinuteClock } from "@/hooks/useClock";
import type { HomepagePingLine, PingOverviewBucket, PingOverviewItem } from "@/types/komari";
import { buildPingBuckets } from "./pingBuckets";
import {
  EMPTY_PING,
  EMPTY_PING_BUCKETS,
  EMPTY_PING_LINES,
  type Listener,
} from "./pingOverview";
import {
  getPingItem,
  getPingLines,
  subscribeToPing,
} from "./pingOverviewStore";

export function useNodePingOverview(
  uuid: string,
  enabled = true,
): PingOverviewItem {
  const subscribe = React.useCallback(
    (cb: Listener) =>
      uuid && enabled ? subscribeToPing(uuid, cb) : () => undefined,
    [enabled, uuid],
  );
  const getSnapshot = React.useCallback(
    () => (uuid && enabled ? getPingItem(uuid) : EMPTY_PING),
    [enabled, uuid],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useNodePingOverviewLines(
  uuid: string,
  enabled = true,
): HomepagePingLine[] {
  const subscribe = React.useCallback(
    (cb: Listener) =>
      uuid && enabled ? subscribeToPing(uuid, cb) : () => undefined,
    [enabled, uuid],
  );
  const getSnapshot = React.useCallback(
    () => (uuid && enabled ? getPingLines(uuid) : EMPTY_PING_LINES),
    [enabled, uuid],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function usePingBuckets(
  ping: Pick<PingOverviewItem, "samples" | "metricIntervalMs">,
  count?: number,
  enabled = true,
): PingOverviewBucket[] {
  const { samples, metricIntervalMs } = ping;
  // 轮询返回同引用数据时窗口也要随时间前移,否则时间轴最多滞后约 2 个桶;分钟粒度足够
  // (桶宽 ≥150s),也避免每个 ws tick 都重算。
  const now = useMinuteClock(enabled);
  return React.useMemo(
    () =>
      enabled
        ? buildPingBuckets({ samples, metricIntervalMs }, count, now)
        : EMPTY_PING_BUCKETS,
    [count, enabled, metricIntervalMs, now, samples],
  );
}
