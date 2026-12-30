import * as React from "react";
import { useShowHiddenNodes } from "@/features/nodes/hooks/useShowHiddenNodes";
import { useHiddenNodeUuids } from "@/features/nodes/hooks/useVisibleNodes";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAuth } from "@/hooks/useAuth";
import { useMinuteClock } from "@/hooks/useClock";
import { useVisibleNodeUuids } from "@/hooks/useNode";
import { prewarmPingOverviewDependencies } from "@/services/api";
import type { HomepagePingLine, PingOverviewBucket, PingOverviewItem } from "@/types/komari";
import { buildPingBuckets } from "./pingBuckets";
import {
  EMPTY_NODE_MULTI_TASK_IDS,
  EMPTY_PING,
  EMPTY_PING_BUCKETS,
  EMPTY_PING_LINES,
  EMPTY_TASK_IDS,
  resolveHomepagePingRequestMode,
  resolvePingAssignmentKey,
  type Listener,
} from "./pingOverview";
import {
  getPingItem,
  getPingLines,
  startPingOverview,
  subscribeToPing,
} from "./pingOverviewStore";

export function useHomepagePingOverview(viewMode: NodeViewMode, onlyUuid?: string) {
  const { data: me } = useAuth();
  const visibleUuids = useVisibleNodeUuids(me?.logged_in === true);
  const themeSettings = useThemeSettings();

  // 主题级隐藏节点首页已不渲染,这里也从 overview 拉取里剔除——否则仍会为其绑定的
  // ping 任务发请求、做聚合,纯属无效网络/计算开销。操作区开关打开(仅登录管理员)
  // 时不剔除,否则露出来的隐藏卡拿不到 ping 数据、只能显示占位。
  const hiddenUuids = useHiddenNodeUuids();
  const { showHidden } = useShowHiddenNodes();
  const showHiddenNodes = showHidden && me?.logged_in === true;
  const eligibleUuids = React.useMemo(
    () =>
      hiddenUuids.size > 0 && !showHiddenNodes
        ? visibleUuids.filter((uuid) => !hiddenUuids.has(uuid))
        : visibleUuids,
    [visibleUuids, hiddenUuids, showHiddenNodes],
  );
  // 从详情直达时也要启动采样，只请求当前节点的已绑定线路。
  const effectiveUuids = React.useMemo(
    () => onlyUuid ? eligibleUuids.filter((id) => id === onlyUuid) : eligibleUuids,
    [eligibleUuids, onlyUuid],
  );
  const requestMode = resolveHomepagePingRequestMode(
    viewMode,
    themeSettings.enableHomepageMultiPing,
    themeSettings.homepageMultiPingTaskIds,
    themeSettings.homepageMultiPingNodeTaskIds,
  );
  const requestedBindings = themeSettings.homepagePingBindings;
  const isMultiRequest = requestMode === "multi";
  const requestedMultiTaskIds = isMultiRequest
    ? themeSettings.homepageMultiPingTaskIds
    : EMPTY_TASK_IDS;
  const requestedNodeMultiTaskIds = isMultiRequest
    ? themeSettings.homepageMultiPingNodeTaskIds
    : EMPTY_NODE_MULTI_TASK_IDS;
  const hasRequestedVisiblePing =
    resolvePingAssignmentKey(
      effectiveUuids,
      requestedBindings,
      requestedMultiTaskIds,
      requestedNodeMultiTaskIds,
    ).length > 0;

  React.useLayoutEffect(() => {
    if (!themeSettings.isReady) {
      return;
    }
    // 空首页或全部节点被隐藏时不应触发 capability probe / 公开任务列表请求。
    if (hasRequestedVisiblePing) {
      prewarmPingOverviewDependencies();
    }
    return startPingOverview({
      visibleUuids: effectiveUuids,
      bindings: requestedBindings,
      multiTaskIds: requestedMultiTaskIds,
      nodeMultiTaskIds: requestedNodeMultiTaskIds,
    });
  }, [
    effectiveUuids,
    requestedBindings,
    requestedMultiTaskIds,
    requestedNodeMultiTaskIds,
    hasRequestedVisiblePing,
    themeSettings.isReady,
  ]);
}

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
