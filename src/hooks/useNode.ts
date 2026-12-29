import * as React from "react";
import {
  retainStore,
  getAllNodeMetaSnapshot,
  getHomeNodeSummariesSnapshot,
  getNodeMetaSnapshot,
  getNodeMetricsSnapshot,
  getNodeTrafficTrendSnapshot,
  getNodeOnlineSummariesSnapshot,
  getVisibleNodeUuidsSnapshot,
  subscribeHomeNodeSummaries,
  subscribeNodeOnlineSummaries,
  subscribeAllNodes,
  subscribeStoreStatus,
  subscribeVisibleNodeUuids,
  subscribeToNodeMeta,
  subscribeToNodeMetrics,
  subscribeToNodeTrafficTrend,
  getStoreStatusSnapshot,
  type HomeNodeSummary,
  type NodeOnlineSummary,
} from "@/services/websocket/wsStore";
import type { NodeInfo, NodeMetrics, TrafficTrendSample } from "@/types/komari";

// 组件不直接依赖 store 实现：首页“立即重试”经这里取用。
export { retryNodeInfoNow } from "@/services/websocket/wsStore";

const noopUnsubscribe = () => undefined;

function useEnsured(enabled = true) {
  React.useEffect(() => {
    if (enabled) {
      return retainStore();
    }
  }, [enabled]);
}

export function useNodeMeta(uuid: string): NodeInfo | undefined {
  useEnsured();
  return useNodeMetaSnapshot(uuid);
}

// 两个无 enabled 门控的节点快照 hook 共用同一订阅/快照骨架：订阅与快照函数均为模块级稳定引用，
// 作为参数进 deps 不会触发 exhaustive-deps（与 useCallback 首参直接传 helper 工厂不同，见第 4 轮 F13）。
function useNodeSnapshot<T>(
  uuid: string,
  subscribeToNode: (uuid: string, callback: () => void) => () => void,
  getSnapshotFromStore: (uuid: string) => T,
): T {
  const subscribe = React.useCallback(
    (callback: () => void) => subscribeToNode(uuid, callback),
    [uuid, subscribeToNode],
  );
  const getSnapshot = React.useCallback(
    () => getSnapshotFromStore(uuid),
    [uuid, getSnapshotFromStore],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function useNodeMetaSnapshot(uuid: string): NodeInfo | undefined {
  return useNodeSnapshot(uuid, subscribeToNodeMeta, getNodeMetaSnapshot);
}

export function useNodeMetrics(uuid: string, enabled = true): NodeMetrics | undefined {
  useEnsured(enabled);
  return useNodeMetricsSnapshot(uuid, enabled);
}

function useNodeMetricsSnapshot(uuid: string, enabled = true): NodeMetrics | undefined {
  const subscribe = React.useCallback(
    (callback: () => void) =>
      enabled ? subscribeToNodeMetrics(uuid, callback) : noopUnsubscribe,
    [uuid, enabled],
  );
  const getSnapshot = React.useCallback(
    () => (enabled ? getNodeMetricsSnapshot(uuid) : undefined),
    [uuid, enabled],
  );
  return React.useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

function useNodeTrafficTrendSnapshot(
  uuid: string,
): { up: TrafficTrendSample[]; down: TrafficTrendSample[] } {
  return useNodeSnapshot(uuid, subscribeToNodeTrafficTrend, getNodeTrafficTrendSnapshot);
}

export function useNodeCardSnapshots(uuid: string) {
  useEnsured();
  return {
    meta: useNodeMetaSnapshot(uuid),
    metrics: useNodeMetricsSnapshot(uuid),
    trafficTrend: useNodeTrafficTrendSnapshot(uuid),
  };
}

export function useVisibleNodeUuids(includeHidden = false): string[] {
  useEnsured();
  const getSnapshot = React.useCallback(
    () => getVisibleNodeUuidsSnapshot(includeHidden),
    [includeHidden],
  );
  return React.useSyncExternalStore(
    subscribeVisibleNodeUuids,
    getSnapshot,
    getSnapshot,
  );
}

export function useAllNodeMeta(): NodeInfo[] {
  useEnsured();
  return React.useSyncExternalStore(
    subscribeAllNodes,
    getAllNodeMetaSnapshot,
    getAllNodeMetaSnapshot,
  );
}

export function useHomeNodeSummaries(): HomeNodeSummary[] {
  useEnsured();
  return React.useSyncExternalStore(
    subscribeHomeNodeSummaries,
    getHomeNodeSummariesSnapshot,
    getHomeNodeSummariesSnapshot,
  );
}

export function useNodeOnlineSummaries(): NodeOnlineSummary[] {
  useEnsured();
  return React.useSyncExternalStore(
    subscribeNodeOnlineSummaries,
    getNodeOnlineSummariesSnapshot,
    getNodeOnlineSummariesSnapshot,
  );
}

const EMPTY_STORE_STATUS = {
  failureStreak: 0,
  hydrated: false,
  nodeInfoError: false,
} as const;

export function useNodeStoreStatus(enabled = true) {
  useEnsured(enabled);
  const subscribe = React.useCallback(
    (listener: () => void) => (enabled ? subscribeStoreStatus(listener) : noopUnsubscribe),
    [enabled],
  );
  const getSnapshot = React.useCallback(
    () => (enabled ? getStoreStatusSnapshot() : EMPTY_STORE_STATUS),
    [enabled],
  );
  return React.useSyncExternalStore(
    subscribe,
    getSnapshot,
    getSnapshot,
  );
}
