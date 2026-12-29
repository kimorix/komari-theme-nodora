import type { NodeInfo, NodeMetrics } from "@/types/komari";
import type { NodeTrafficTrend } from "./trafficTrend";

// 节点仓库的状态与订阅：存一份快照，提交时只唤醒真正关心这次变化的订阅方。

type Listener = () => void;

export interface NodeStoreState {
  metaByUuid: Record<string, NodeInfo>;
  metricsByUuid: Record<string, NodeMetrics>;
  trafficTrends: Record<string, NodeTrafficTrend>;
  order: string[];
  failureStreak: number;
  /** 节点列表是否成功拉到过一次。 */
  hydrated: boolean;
  /** 最近一次拉节点列表是否失败。 */
  nodeInfoError: boolean;
}

export interface CommitTouches {
  meta?: Iterable<string>;
  metrics?: Iterable<string>;
  trafficTrends?: Iterable<string>;
  nodeList?: boolean;
  allNodes?: boolean;
  storeStatus?: boolean;
}

let state: NodeStoreState = {
  metaByUuid: {},
  metricsByUuid: {},
  trafficTrends: {},
  order: [],
  failureStreak: 0,
  hydrated: false,
  nodeInfoError: false,
};
// 派生快照以这两个版本号作缓存键：前者每次提交都变，后者只在在线状态或列表变化时变。
let storeVersion = 0;
let onlineVersion = 0;

const visibleNodeListeners = new Set<Listener>();
const allNodesListeners = new Set<Listener>();
const homeNodeSummaryListeners = new Set<Listener>();
const nodeOnlineSummaryListeners = new Set<Listener>();
const storeStatusListeners = new Set<Listener>();
const nodeMetaListeners = new Map<string, Set<Listener>>();
const nodeMetricsListeners = new Map<string, Set<Listener>>();
const trafficTrendListeners = new Map<string, Set<Listener>>();
export function getStoreState(): NodeStoreState {
  return state;
}

export function getStoreVersion(): number {
  return storeVersion;
}

export function getOnlineVersion(): number {
  return onlineVersion;
}

/** 停用仓库时只清就绪标记，节点数据留着，重新进入时先显示上次的内容。 */
export function resetStoreReadiness() {
  state = { ...state, hydrated: false, nodeInfoError: false };
}

function emitListeners(listeners: Iterable<Listener>) {
  for (const listener of listeners) {
    listener();
  }
}

function emitMappedListeners(
  listenersByKey: Map<string, Set<Listener>>,
  keys: Iterable<string>,
) {
  for (const key of keys) {
    const listeners = listenersByKey.get(key);
    if (listeners) {
      emitListeners(listeners);
    }
  }
}

function hasAny(items: Iterable<string> | undefined): boolean {
  if (!items) {
    return false;
  }
  return !items[Symbol.iterator]().next().done;
}

/** 首页摘要关心的指标；CPU、内存、连接数等微幅抖动不在其中。 */
const HOME_SUMMARY_METRICS = ["trafficUp", "trafficDown", "netUp", "netDown"] as const;

function isOnlineChanged(previous: NodeStoreState, next: NodeStoreState, uuid: string): boolean {
  return (
    (previous.metricsByUuid[uuid]?.online ?? null) !== (next.metricsByUuid[uuid]?.online ?? null)
  );
}

function isHomeSummaryChanged(
  previous: NodeStoreState,
  next: NodeStoreState,
  uuid: string,
): boolean {
  const before = previous.metricsByUuid[uuid];
  const after = next.metricsByUuid[uuid];
  return (
    isOnlineChanged(previous, next, uuid) ||
    HOME_SUMMARY_METRICS.some((key) => (before?.[key] ?? 0) !== (after?.[key] ?? 0))
  );
}

export function commit(next: NodeStoreState, touches: CommitTouches = {}) {
  const previous = state;
  const touchedMetrics = [...(touches.metrics ?? [])];
  const onlineTouched =
    Boolean(touches.nodeList) ||
    touchedMetrics.some((uuid) => isOnlineChanged(previous, next, uuid));
  // 仅当首页摘要真正关心的字段（列表顺序/meta/在线状态/流量/速率）变动时才唤醒首页顶层，
  // 避免单节点 CPU/内存/负载/连接数微幅抖动也触发整页重渲染。
  const homeTouched =
    Boolean(touches.nodeList || touches.allNodes) ||
    hasAny(touches.meta) ||
    touchedMetrics.some((uuid) => isHomeSummaryChanged(previous, next, uuid));
  state = next;
  storeVersion += 1;
  if (onlineTouched) {
    onlineVersion += 1;
  }

  const shared: [boolean | undefined, Set<Listener>][] = [
    [touches.nodeList, visibleNodeListeners],
    [touches.allNodes, allNodesListeners],
    [homeTouched, homeNodeSummaryListeners],
    [onlineTouched, nodeOnlineSummaryListeners],
    [touches.storeStatus, storeStatusListeners],
  ];
  for (const [touched, listeners] of shared) {
    if (touched) {
      emitListeners(listeners);
    }
  }
  emitMappedListeners(nodeMetaListeners, touches.meta ?? []);
  emitMappedListeners(nodeMetricsListeners, touchedMetrics);
  emitMappedListeners(trafficTrendListeners, touches.trafficTrends ?? []);
}

function subscribeSet(listeners: Set<Listener>, listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeVisibleNodeUuids(listener: Listener): () => void {
  return subscribeSet(visibleNodeListeners, listener);
}

export function subscribeAllNodes(listener: Listener): () => void {
  return subscribeSet(allNodesListeners, listener);
}

export function subscribeHomeNodeSummaries(listener: Listener): () => void {
  return subscribeSet(homeNodeSummaryListeners, listener);
}

export function subscribeNodeOnlineSummaries(listener: Listener): () => void {
  return subscribeSet(nodeOnlineSummaryListeners, listener);
}

export function subscribeStoreStatus(listener: Listener): () => void {
  return subscribeSet(storeStatusListeners, listener);
}

export function subscribeToNodeMeta(uuid: string, listener: Listener): () => void {
  return subscribeByKey(nodeMetaListeners, uuid, listener);
}

export function subscribeToNodeMetrics(uuid: string, listener: Listener): () => void {
  return subscribeByKey(nodeMetricsListeners, uuid, listener);
}

export function subscribeToNodeTrafficTrend(uuid: string, listener: Listener): () => void {
  return subscribeByKey(trafficTrendListeners, uuid, listener);
}

function subscribeByKey(
  listenersByKey: Map<string, Set<Listener>>,
  key: string,
  listener: Listener,
): () => void {
  let listeners = listenersByKey.get(key);
  if (!listeners) {
    listeners = new Set();
    listenersByKey.set(key, listeners);
  }
  listeners.add(listener);

  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      listenersByKey.delete(key);
    }
  };
}
