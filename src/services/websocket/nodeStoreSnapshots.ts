import type { NodeInfo, NodeMetrics, TrafficTrendSample } from "@/types/komari";
import { getOnlineVersion, getStoreState, getStoreVersion } from "./nodeStoreState";
import { EMPTY_TRAFFIC_TREND } from "./trafficTrend";

// 供 useSyncExternalStore 读取的派生快照：内容没变就返回同一个引用。

export interface StoreStatusSnapshot {
  failureStreak: number;
  hydrated: boolean;
  nodeInfoError: boolean;
}

export interface HomeNodeSummary {
  uuid: string;
  group: string;
  region: string;
  hidden: boolean;
  weight: number;
  online: boolean | null;
  trafficUp: number;
  trafficDown: number;
  netUp: number;
  netDown: number;
}

export interface NodeOnlineSummary {
  uuid: string;
  online: boolean | null;
}

/** 按版本号缓存派生列表；版本变了但逐项相等时仍沿用旧引用，避免无谓重渲染。 */
function createListSnapshot<T>(
  getVersion: () => number,
  build: () => T[],
  isSame: (left: T, right: T) => boolean,
): () => T[] {
  let snapshot: T[] = [];
  let version = -1;
  return () => {
    const current = getVersion();
    if (version === current) {
      return snapshot;
    }
    const next = build();
    const unchanged =
      next.length === snapshot.length &&
      next.every((item, index) => isSame(item, snapshot[index]!));
    if (!unchanged) {
      snapshot = next;
    }
    version = current;
    return snapshot;
  };
}

function isSameByKeys<T extends object>(keys: readonly (keyof T)[]) {
  return (left: T, right: T) => keys.every((key) => left[key] === right[key]);
}

/** 按显示顺序列出节点资料。 */
function listNodeMeta(): NodeInfo[] {
  const { order, metaByUuid } = getStoreState();
  return order.map((uuid) => metaByUuid[uuid]).filter((node): node is NodeInfo => Boolean(node));
}

const HOME_SUMMARY_KEYS = [
  "uuid",
  "group",
  "region",
  "hidden",
  "weight",
  "online",
  "trafficUp",
  "trafficDown",
  "netUp",
  "netDown",
] as const satisfies readonly (keyof HomeNodeSummary)[];

function toHomeNodeSummary(meta: NodeInfo): HomeNodeSummary {
  const metrics: NodeMetrics | undefined = getStoreState().metricsByUuid[meta.uuid];
  return {
    uuid: meta.uuid,
    group: String(meta.group || "").trim(),
    region: String(meta.region || "").trim(),
    hidden: meta.hidden,
    weight: meta.weight,
    online: metrics?.online ?? null,
    trafficUp: metrics?.trafficUp ?? 0,
    trafficDown: metrics?.trafficDown ?? 0,
    netUp: metrics?.netUp ?? 0,
    netDown: metrics?.netDown ?? 0,
  };
}

const getVisibleUuids = createListSnapshot(
  getStoreVersion,
  () =>
    listNodeMeta()
      .filter((node) => !node.hidden)
      .map((node) => node.uuid),
  Object.is,
);
const getAllUuids = createListSnapshot(
  getStoreVersion,
  () => listNodeMeta().map((node) => node.uuid),
  Object.is,
);

export function getVisibleNodeUuidsSnapshot(includeHidden = false): string[] {
  return includeHidden ? getAllUuids() : getVisibleUuids();
}

export const getAllNodeMetaSnapshot = createListSnapshot<NodeInfo>(
  getStoreVersion,
  listNodeMeta,
  Object.is,
);

export const getHomeNodeSummariesSnapshot = createListSnapshot<HomeNodeSummary>(
  getStoreVersion,
  () => listNodeMeta().map(toHomeNodeSummary),
  isSameByKeys<HomeNodeSummary>(HOME_SUMMARY_KEYS),
);

export const getNodeOnlineSummariesSnapshot = createListSnapshot<NodeOnlineSummary>(
  getOnlineVersion,
  () =>
    listNodeMeta().map(({ uuid }) => ({
      uuid,
      online: getStoreState().metricsByUuid[uuid]?.online ?? null,
    })),
  isSameByKeys<NodeOnlineSummary>(["uuid", "online"]),
);

const isSameStatus = isSameByKeys<StoreStatusSnapshot>([
  "failureStreak",
  "hydrated",
  "nodeInfoError",
]);
let storeStatusSnapshot: StoreStatusSnapshot = {
  failureStreak: 0,
  hydrated: false,
  nodeInfoError: false,
};

export function getStoreStatusSnapshot(): StoreStatusSnapshot {
  const { failureStreak, hydrated, nodeInfoError } = getStoreState();
  const next = { failureStreak, hydrated, nodeInfoError };
  if (!isSameStatus(next, storeStatusSnapshot)) {
    storeStatusSnapshot = next;
  }
  return storeStatusSnapshot;
}

export function getNodeMetaSnapshot(uuid: string): NodeInfo | undefined {
  return getStoreState().metaByUuid[uuid];
}

export function getNodeMetricsSnapshot(uuid: string): NodeMetrics | undefined {
  return getStoreState().metricsByUuid[uuid];
}

export function getNodeTrafficTrendSnapshot(uuid: string): {
  up: TrafficTrendSample[];
  down: TrafficTrendSample[];
} {
  return (getStoreState().trafficTrends[uuid] ?? EMPTY_TRAFFIC_TREND).snapshot;
}
