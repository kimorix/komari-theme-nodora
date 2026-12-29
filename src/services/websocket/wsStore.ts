import type { NodeInfo, NodeMetrics, TrafficTrendSample } from "@/types/komari";
import { getNodes, getNodesLatestStatus } from "@/services/api";
import {
  alignEmptyMetricsTotals,
  emptyMetrics,
  mergeRealtime,
  normalizeRealtime,
  resolveOnline,
  shallowEqualMetrics,
} from "./nodeRealtime";
import {
  EMPTY_TRAFFIC_TREND,
  updateTrafficTrendSeries,
  type NodeTrafficTrend,
} from "./trafficTrend";

type Listener = () => void;

interface State {
  metaByUuid: Record<string, NodeInfo>;
  metricsByUuid: Record<string, NodeMetrics>;
  trafficTrends: Record<string, NodeTrafficTrend>;
  order: string[];
  failureStreak: number;
}

interface StoreStatusSnapshot {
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

const LIVE_STATUS_REFRESH_INTERVAL_MS = 2_000;
const NODE_INFO_REFRESH_INTERVAL_MS = 30_000;
// 较短超时可让 half-open 连接尽快重试。
const LIVE_STATUS_REQUEST_TIMEOUT_MS = 8_000;
const SCROLL_IDLE_DELAY_MS = 160;
function emptyState(): State {
  return {
    metaByUuid: {},
    metricsByUuid: {},
    trafficTrends: {},
    order: [],
    failureStreak: 0,
  };
}

function shallowEqualNodeInfo(a: NodeInfo, b: NodeInfo) {
  return (
    a.uuid === b.uuid &&
    a.name === b.name &&
    a.group === b.group &&
    a.region === b.region &&
    a.hidden === b.hidden &&
    a.ipv4 === b.ipv4 &&
    a.ipv6 === b.ipv6 &&
    a.cpu_name === b.cpu_name &&
    a.cpu_cores === b.cpu_cores &&
    a.arch === b.arch &&
    a.virtualization === b.virtualization &&
    a.os === b.os &&
    a.kernel_version === b.kernel_version &&
    a.gpu_name === b.gpu_name &&
    a.mem_total === b.mem_total &&
    a.swap_total === b.swap_total &&
    a.disk_total === b.disk_total &&
    a.weight === b.weight &&
    a.price === b.price &&
    a.billing_cycle === b.billing_cycle &&
    a.auto_renewal === b.auto_renewal &&
    a.currency === b.currency &&
    a.expired_at === b.expired_at &&
    a.tags === b.tags &&
    a.public_remark === b.public_remark &&
    a.traffic_limit === b.traffic_limit &&
    a.traffic_limit_type === b.traffic_limit_type &&
    a.created_at === b.created_at
    // updated_at 是未展示的心跳字段，不应触发整个节点列表重渲染。
  );
}

let state: State = emptyState();
const visibleNodeListeners = new Set<Listener>();
const allNodesListeners = new Set<Listener>();
const homeNodeSummaryListeners = new Set<Listener>();
const nodeOnlineSummaryListeners = new Set<Listener>();
const storeStatusListeners = new Set<Listener>();
const nodeMetaListeners = new Map<string, Set<Listener>>();
const nodeMetricsListeners = new Map<string, Set<Listener>>();
const trafficTrendListeners = new Map<string, Set<Listener>>();
let storeVersion = 0;
let visibleNodeUuidsSnapshot: string[] = [];
let visibleNodeUuidsSnapshotVersion = -1;
let visibleNodeUuidsWithHiddenSnapshot: string[] = [];
let visibleNodeUuidsWithHiddenSnapshotVersion = -1;
let allNodeMetaSnapshot: NodeInfo[] = [];
let allNodeMetaSnapshotVersion = -1;
let homeNodeSummariesSnapshot: HomeNodeSummary[] = [];
let homeNodeSummariesSnapshotVersion = -1;
let nodeOnlineSummariesSnapshot: NodeOnlineSummary[] = [];
let nodeOnlineSummariesSnapshotVersion = -1;
let nodeOnlineSummariesVersion = 0;
let storeStatusSnapshot: StoreStatusSnapshot = {
  failureStreak: 0,
  hydrated: false,
  nodeInfoError: false,
};
let scrollIdleTimer: number | null = null;
let scrollTrackingStarted = false;
let scrollActive = false;
let refreshDeferredWhileScrolling = false;

interface CommitTouches {
  meta?: Iterable<string>;
  metrics?: Iterable<string>;
  trafficTrends?: Iterable<string>;
  nodeList?: boolean;
  allNodes?: boolean;
  storeStatus?: boolean;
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

function hasHomeSummaryMetricsDiff(
  previous: State,
  next: State,
  touchedMetrics: Iterable<string> | undefined,
): boolean {
  if (!touchedMetrics) {
    return false;
  }
  for (const uuid of touchedMetrics) {
    const prev = previous.metricsByUuid[uuid];
    const curr = next.metricsByUuid[uuid];
    if (
      (prev?.online ?? null) !== (curr?.online ?? null) ||
      (prev?.trafficUp ?? 0) !== (curr?.trafficUp ?? 0) ||
      (prev?.trafficDown ?? 0) !== (curr?.trafficDown ?? 0) ||
      (prev?.netUp ?? 0) !== (curr?.netUp ?? 0) ||
      (prev?.netDown ?? 0) !== (curr?.netDown ?? 0)
    ) {
      return true;
    }
  }
  return false;
}

function commit(next: State, touches: CommitTouches = {}) {
  const previous = state;
  const onlineTouched =
    Boolean(touches.nodeList) ||
    (touches.metrics
      ? Array.from(touches.metrics).some(
          (uuid) =>
            (previous.metricsByUuid[uuid]?.online ?? null) !==
            (next.metricsByUuid[uuid]?.online ?? null),
        )
      : false);
  // 仅当首页摘要真正关心的字段（列表顺序/meta/在线状态/流量/速率）变动时才唤醒 NodeGrid，
  // 避免单节点 CPU/内存/负载/连接数微幅抖动也触发首页顶层重渲染。
  const homeTouched =
    Boolean(touches.nodeList || touches.allNodes) ||
    hasAny(touches.meta) ||
    hasHomeSummaryMetricsDiff(previous, next, touches.metrics);
  state = next;
  // 派生快照以 storeVersion 作缓存键。
  storeVersion += 1;

  if (touches.nodeList) {
    emitListeners(visibleNodeListeners);
  }
  if (touches.allNodes) {
    emitListeners(allNodesListeners);
  }
  if (homeTouched) {
    emitListeners(homeNodeSummaryListeners);
  }
  if (onlineTouched) {
    nodeOnlineSummariesVersion += 1;
    emitListeners(nodeOnlineSummaryListeners);
  }
  if (touches.storeStatus) {
    emitListeners(storeStatusListeners);
  }
  if (touches.meta) {
    emitMappedListeners(nodeMetaListeners, touches.meta);
  }
  if (touches.metrics) {
    emitMappedListeners(nodeMetricsListeners, touches.metrics);
  }
  if (touches.trafficTrends) {
    emitMappedListeners(trafficTrendListeners, touches.trafficTrends);
  }
}

function markScrollActivity() {
  scrollActive = true;
  if (scrollIdleTimer != null) {
    window.clearTimeout(scrollIdleTimer);
  }
  scrollIdleTimer = window.setTimeout(() => {
    scrollIdleTimer = null;
    scrollActive = false;
    if (refreshDeferredWhileScrolling) {
      refreshDeferredWhileScrolling = false;
      void refreshLatestStatus();
    }
  }, SCROLL_IDLE_DELAY_MS);
}

function ensureScrollTrackingStarted() {
  if (scrollTrackingStarted) {
    return;
  }
  scrollTrackingStarted = true;
  window.addEventListener("scroll", markScrollActivity, { passive: true });
}

function applyLatestStatus(base: State, records: Record<string, unknown>) {
  const touchedMetrics = new Set<string>();
  const touchedTrafficTrends = new Set<string>();
  // 安静 tick 不克隆整个索引。
  let nextMetricsByUuid = base.metricsByUuid;
  let nextTrafficTrends = base.trafficTrends;

  for (const uuid of base.order) {
    const meta = base.metaByUuid[uuid];
    const prev = base.metricsByUuid[uuid];
    if (!meta || !prev) {
      continue;
    }
    const rawRecord = records[uuid];
    const online = resolveOnline(rawRecord);
    const realtime = normalizeRealtime(rawRecord, meta, prev);
    const merged = realtime
      ? mergeRealtime(prev, realtime, online)
      : { ...prev, online };

    if (!shallowEqualMetrics(prev, merged)) {
      if (nextMetricsByUuid === base.metricsByUuid) {
        nextMetricsByUuid = { ...base.metricsByUuid };
      }
      nextMetricsByUuid[uuid] = merged;
      touchedMetrics.add(uuid);
    } else if (merged.updatedAt !== prev.updatedAt) {
      // 只有心跳时间推进、指标值全都没变:新值照存(不丢"更新于"时间),
      // 但不记入 touchedMetrics、不通知订阅方。
      if (nextMetricsByUuid === base.metricsByUuid) {
        nextMetricsByUuid = { ...base.metricsByUuid };
      }
      nextMetricsByUuid[uuid] = merged;
    }

    const prevTrend = base.trafficTrends[uuid] ?? EMPTY_TRAFFIC_TREND;
    const nextUp = updateTrafficTrendSeries(
      prevTrend.up,
      merged.netUp,
      merged.updatedAt,
      merged.online,
    );
    const nextDown = updateTrafficTrendSeries(
      prevTrend.down,
      merged.netDown,
      merged.updatedAt,
      merged.online,
    );

    if (nextUp.changed || nextDown.changed) {
      if (nextTrafficTrends === base.trafficTrends) {
        nextTrafficTrends = { ...base.trafficTrends };
      }
      nextTrafficTrends[uuid] = {
        up: nextUp.series,
        down: nextDown.series,
        snapshot: {
          up: nextUp.series.snapshot,
          down: nextDown.series.snapshot,
        },
      };
      touchedTrafficTrends.add(uuid);
    }
  }

  return {
    nextMetricsByUuid,
    nextTrafficTrends,
    touchedMetrics: [...touchedMetrics],
    touchedTrafficTrends: [...touchedTrafficTrends],
  };
}

let hydrated = false;
let nodeInfoError = false;
let nodeInfoPromise: Promise<void> | null = null;
let liveStatusController: AbortController | null = null;
let nodeInfoController: AbortController | null = null;

/** 首屏并发拉取的实时状态；还没到（或失败）时返回 null。 */
type ReadInitialStatus = () => Record<string, unknown> | null;

function sortNodes(nodes: NodeInfo[]) {
  return [...nodes].sort((left, right) => left.weight - right.weight);
}

function syncNodeInfo(readInitialStatus?: ReadInitialStatus) {
  nodeInfoPromise ??= performNodeInfoSync(readInitialStatus).finally(() => {
    nodeInfoPromise = null;
  });
  return nodeInfoPromise;
}

async function performNodeInfoSync(readInitialStatus?: ReadInitialStatus) {
  const controller = new AbortController();
  nodeInfoController = controller;
  try {
    const nodes = sortNodes(await getNodes({ signal: controller.signal }));
    if (controller.signal.aborted) {
      return;
    }
    const order = nodes.map((node) => node.uuid);
    const touchedMeta = new Set<string>();
    const touchedMetrics = new Set<string>();
    const previousUuids = new Set(state.order);
    const nextUuids = new Set(order);
    const orderChanged =
      order.length !== state.order.length ||
      order.some((uuid, index) => uuid !== state.order[index]);
    const metaByUuid: Record<string, NodeInfo> = {};
    const metricsByUuid: Record<string, NodeMetrics> = {};
    const trafficTrends: Record<string, NodeTrafficTrend> = {};

    for (const info of nodes) {
      const prev = state.metaByUuid[info.uuid];
      const isUnchanged = prev != null && shallowEqualNodeInfo(prev, info);
      const merged = isUnchanged ? prev : { ...info };
      metaByUuid[info.uuid] = merged;
      const previousMetrics = state.metricsByUuid[info.uuid];
      const nextMetrics = previousMetrics
        ? alignEmptyMetricsTotals(previousMetrics, info)
        : emptyMetrics(info, null);
      metricsByUuid[info.uuid] = nextMetrics;
      trafficTrends[info.uuid] = state.trafficTrends[info.uuid] ?? EMPTY_TRAFFIC_TREND;
      if (!isUnchanged) {
        touchedMeta.add(info.uuid);
      }
      if (!previousMetrics || !shallowEqualMetrics(previousMetrics, nextMetrics)) {
        touchedMetrics.add(info.uuid);
      }
    }

    for (const uuid of previousUuids) {
      if (!nextUuids.has(uuid)) {
        touchedMeta.add(uuid);
        touchedMetrics.add(uuid);
      }
    }

    const nodeListChanged =
      orderChanged ||
      [...touchedMeta].some((uuid) => {
        const prev = state.metaByUuid[uuid];
        const next = metaByUuid[uuid];
        return Boolean(prev?.hidden) !== Boolean(next?.hidden);
      });

    const listed: State = { ...state, order, metaByUuid, metricsByUuid, trafficTrends };
    // 实时状态已经先到就并进同一次提交，首屏少一轮整页重绘；没到不等它，先把节点列出来。
    const initialRecords = readInitialStatus?.() ?? null;
    const applied = initialRecords ? applyLatestStatus(listed, initialRecords) : null;
    for (const uuid of applied?.touchedMetrics ?? []) {
      touchedMetrics.add(uuid);
    }

    const storeStatusChanged = !hydrated || nodeInfoError;
    hydrated = true;
    nodeInfoError = false;
    if (orderChanged || touchedMeta.size > 0 || touchedMetrics.size > 0 || storeStatusChanged) {
      commit(
        applied
          ? {
              ...listed,
              metricsByUuid: applied.nextMetricsByUuid,
              trafficTrends: applied.nextTrafficTrends,
              failureStreak: 0,
            }
          : listed,
        {
          meta: touchedMeta,
          metrics: touchedMetrics,
          trafficTrends: applied?.touchedTrafficTrends,
          nodeList: nodeListChanged,
          allNodes: orderChanged || touchedMeta.size > 0,
          storeStatus: storeStatusChanged,
        },
      );
    }
  } catch (error) {
    if (!controller.signal.aborted && !nodeInfoError) {
      nodeInfoError = true;
      commit(state, { storeStatus: true });
    }
    throw error;
  } finally {
    if (nodeInfoController === controller) {
      nodeInfoController = null;
    }
  }
}

/** 拉一次实时状态；不传 uuids 即全站。被 stopStore 中止时返回 null，其余失败照常抛出。 */
async function fetchLiveStatus(uuids?: string[]): Promise<Record<string, unknown> | null> {
  const controller = new AbortController();
  liveStatusController = controller;
  try {
    const records = await getNodesLatestStatus(uuids, {
      timeout: LIVE_STATUS_REQUEST_TIMEOUT_MS,
      signal: controller.signal,
    });
    return controller.signal.aborted ? null : records;
  } catch (error) {
    if (controller.signal.aborted) {
      return null;
    }
    throw error;
  } finally {
    if (liveStatusController === controller) {
      liveStatusController = null;
    }
  }
}

function commitLatestStatus(records: Record<string, unknown>) {
  const applied = applyLatestStatus(state, records);
  const storeStatusChanged = state.failureStreak > 0;
  // 只有心跳时间推进时 touchedMetrics 为空但索引已换新：仍提交一次（只存值不通知），
  // 否则 updatedAt 会停在上次指标变化时刻。
  if (
    applied.nextMetricsByUuid === state.metricsByUuid &&
    applied.nextTrafficTrends === state.trafficTrends &&
    !storeStatusChanged
  ) {
    return;
  }
  commit(
    {
      ...state,
      metricsByUuid: applied.nextMetricsByUuid,
      trafficTrends: applied.nextTrafficTrends,
      failureStreak: 0,
    },
    {
      metrics: applied.touchedMetrics,
      trafficTrends: applied.touchedTrafficTrends,
      storeStatus: storeStatusChanged,
    },
  );
}

async function refreshLatestStatus() {
  // liveStatusController 非空即有一次状态请求在途（含首屏那次），不重叠发。
  if (liveStatusController || state.order.length === 0) {
    return;
  }
  if (scrollActive) {
    refreshDeferredWhileScrolling = true;
    return;
  }

  try {
    const records = await fetchLiveStatus([...state.order]);
    if (records) {
      commitLatestStatus(records);
    }
  } catch {
    commit({ ...state, failureStreak: state.failureStreak + 1 }, { storeStatus: true });
  }
}

// 连续失败时按 tick 数指数退避(2s→4s→…→30s),避免后端不可用期间每 2 秒打注定失败的请求。
const BOOTSTRAP_MAX_BACKOFF_TICKS = 15;
let bootstrapBackoffTicks = 0;
let bootstrapSkipTicks = 0;
// 同一时刻只跑一个 bootstrap:后端挂起比轮询间隔长时,后续 tick 若再调 bootstrap 会共享
// 同一个在途失败,每个 catch 各翻倍一次,退避一上来就逼近上限。
let bootstrapInFlight: Promise<void> | null = null;

async function runBootstrap() {
  // 节点列表与全站实时状态并发拉，省掉一轮串行往返。
  const initial: { records: Record<string, unknown> | null; merged: boolean } = {
    records: null,
    merged: false,
  };
  const statusRequest = fetchLiveStatus().then(
    (records) => {
      // 空表说明后端不支持“不传 uuids 取全站”，按没拿到处理，走下面的回退。
      if (records && Object.keys(records).length > 0) {
        initial.records = records;
      }
    },
    // 首屏这次失败不计入连续失败数：紧接着会按节点列表重拉一次，由那次来报。
    () => undefined,
  );
  const statusController = liveStatusController;

  try {
    await syncNodeInfo(() => {
      initial.merged = initial.records !== null;
      return initial.records;
    });
    if (!initial.merged) {
      await statusRequest;
      if (statusController?.signal.aborted) {
        return;
      }
      if (initial.records) {
        commitLatestStatus(initial.records);
      } else {
        await refreshLatestStatus();
      }
    }
    bootstrapBackoffTicks = 0;
    bootstrapSkipTicks = 0;
  } catch {
    statusController?.abort();
    bootstrapBackoffTicks = Math.min(
      bootstrapBackoffTicks > 0 ? bootstrapBackoffTicks * 2 : 1,
      BOOTSTRAP_MAX_BACKOFF_TICKS,
    );
    bootstrapSkipTicks = bootstrapBackoffTicks;
  }
}

function bootstrap(): Promise<void> {
  if (bootstrapInFlight) {
    return bootstrapInFlight;
  }
  const run: Promise<void> = runBootstrap().finally(() => {
    // stopStore 可能已清空并开始了新一轮:只清自己这一轮。
    if (bootstrapInFlight === run) {
      bootstrapInFlight = null;
    }
  });
  bootstrapInFlight = run;
  return run;
}

let started = false;
let retainCount = 0;
let stopTimer: number | null = null;
let liveStatusTimer: number | null = null;
let nodeInfoTimer: number | null = null;

function startTimers() {
  if (liveStatusTimer == null) {
    // 实时指标与节点信息使用独立轮询节奏;可见时仍是 2 秒一跳,语义不变。
    liveStatusTimer = window.setInterval(() => {
      if (!hydrated) {
        if (bootstrapSkipTicks > 0) {
          bootstrapSkipTicks -= 1;
          return;
        }
        void bootstrap();
        return;
      }
      void refreshLatestStatus();
    }, LIVE_STATUS_REFRESH_INTERVAL_MS);
  }
  if (nodeInfoTimer == null) {
    nodeInfoTimer = window.setInterval(() => {
      void syncNodeInfo().catch(() => {});
    }, NODE_INFO_REFRESH_INTERVAL_MS);
  }
}

function stopTimers() {
  if (liveStatusTimer != null) {
    window.clearInterval(liveStatusTimer);
    liveStatusTimer = null;
  }
  if (nodeInfoTimer != null) {
    window.clearInterval(nodeInfoTimer);
    nodeInfoTimer = null;
  }
}

// 停表清理：retainStore 入口与 stopStore 两处共用（与 usePingOverview 的 clearPingRefreshTimer 同构）。
function clearStopTimer() {
  if (stopTimer != null) {
    window.clearTimeout(stopTimer);
    stopTimer = null;
  }
}

function ensureStarted() {
  if (started) {
    return;
  }
  started = true;

  ensureScrollTrackingStarted();
  void bootstrap();
  // 后台打开的标签页先不起表,切回前台由 visibilitychange 起表并立即补一次。
  if (!isDocumentHidden()) {
    startTimers();
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
}

function isDocumentHidden() {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function handleVisibilityChange() {
  if (!started) {
    return;
  }
  if (isDocumentHidden()) {
    // 切后台真停表:不再每 2 秒唤醒空转(之前只在回调里 return,定时器还在跑)。
    stopTimers();
    return;
  }
  startTimers();
  if (!hydrated) {
    void bootstrap();
    return;
  }
  void refreshLatestStatus();
  void syncNodeInfo().catch(() => {
    // 可见性变化触发的同步，失败由下一轮定时刷新兜底，静默忽略。
  });
}

/**
 * 首页“立即重试”（审查 #6）：跳过当前退避，马上重新拉节点列表；未就绪时走完整 bootstrap（含实时状态）。
 * 失败只更新 nodeInfoError，不抛出——界面靠 storeStatus 订阅显示结果。
 */
export function retryNodeInfoNow(): Promise<void> {
  bootstrapBackoffTicks = 0;
  bootstrapSkipTicks = 0;
  const run = hydrated ? syncNodeInfo() : bootstrap();
  return run.catch(() => undefined);
}

export function retainStore() {
  clearStopTimer();
  retainCount += 1;
  ensureStarted();
  let released = false;
  return () => {
    if (released) {
      return;
    }
    released = true;
    retainCount = Math.max(0, retainCount - 1);
    if (retainCount === 0 && stopTimer == null) {
      stopTimer = window.setTimeout(() => {
        stopTimer = null;
        if (retainCount === 0) {
          stopStore();
        }
      }, 0);
    }
  };
}

function stopStore() {
  clearStopTimer();
  liveStatusController?.abort();
  liveStatusController = null;
  nodeInfoController?.abort();
  nodeInfoController = null;
  stopTimers();
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange);
  }
  if (scrollIdleTimer != null) {
    window.clearTimeout(scrollIdleTimer);
    scrollIdleTimer = null;
  }
  if (scrollTrackingStarted) {
    window.removeEventListener("scroll", markScrollActivity);
    scrollTrackingStarted = false;
  }
  scrollActive = false;
  refreshDeferredWhileScrolling = false;
  hydrated = false;
  nodeInfoError = false;
  started = false;
  bootstrapBackoffTicks = 0;
  bootstrapSkipTicks = 0;
  bootstrapInFlight = null;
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

export function getStoreStatusSnapshot(): {
  failureStreak: number;
  hydrated: boolean;
  nodeInfoError: boolean;
} {
  if (
    storeStatusSnapshot.failureStreak === state.failureStreak &&
    storeStatusSnapshot.hydrated === hydrated &&
    storeStatusSnapshot.nodeInfoError === nodeInfoError
  ) {
    return storeStatusSnapshot;
  }
  storeStatusSnapshot = {
    failureStreak: state.failureStreak,
    hydrated,
    nodeInfoError,
  };
  return storeStatusSnapshot;
}

export function getNodeMetaSnapshot(uuid: string): NodeInfo | undefined {
  return state.metaByUuid[uuid];
}

export function getNodeMetricsSnapshot(uuid: string): NodeMetrics | undefined {
  return state.metricsByUuid[uuid];
}

export function getNodeTrafficTrendSnapshot(uuid: string): {
  up: TrafficTrendSample[];
  down: TrafficTrendSample[];
} {
  const trend = state.trafficTrends[uuid] ?? EMPTY_TRAFFIC_TREND;
  return trend.snapshot;
}

export function getVisibleNodeUuidsSnapshot(includeHidden = false): string[] {
  if (includeHidden) {
    if (visibleNodeUuidsWithHiddenSnapshotVersion === storeVersion) {
      return visibleNodeUuidsWithHiddenSnapshot;
    }
  } else if (visibleNodeUuidsSnapshotVersion === storeVersion) {
    return visibleNodeUuidsSnapshot;
  }

  const next = state.order.filter((uuid) => {
    const node = state.metaByUuid[uuid];
    return Boolean(node) && (includeHidden || !node.hidden);
  });

  const previous = includeHidden
    ? visibleNodeUuidsWithHiddenSnapshot
    : visibleNodeUuidsSnapshot;
  const value =
    next.length === previous.length && next.every((uuid, index) => uuid === previous[index])
      ? previous
      : next;

  if (includeHidden) {
    visibleNodeUuidsWithHiddenSnapshot = value;
    visibleNodeUuidsWithHiddenSnapshotVersion = storeVersion;
  } else {
    visibleNodeUuidsSnapshot = value;
    visibleNodeUuidsSnapshotVersion = storeVersion;
  }
  return value;
}

export function getAllNodeMetaSnapshot(): NodeInfo[] {
  if (allNodeMetaSnapshotVersion === storeVersion) {
    return allNodeMetaSnapshot;
  }

  const next = state.order
    .map((uuid) => state.metaByUuid[uuid])
    .filter((node): node is NodeInfo => Boolean(node));

  if (
    !(
      next.length === allNodeMetaSnapshot.length &&
      next.every((node, index) => node === allNodeMetaSnapshot[index])
    )
  ) {
    allNodeMetaSnapshot = next;
  }
  allNodeMetaSnapshotVersion = storeVersion;
  return allNodeMetaSnapshot;
}

export function getHomeNodeSummariesSnapshot(): HomeNodeSummary[] {
  if (homeNodeSummariesSnapshotVersion === storeVersion) {
    return homeNodeSummariesSnapshot;
  }

  const next = state.order
    .map((uuid) => {
      const meta = state.metaByUuid[uuid];
      if (!meta) {
        return null;
      }
      const metrics = state.metricsByUuid[uuid];
      return {
        uuid,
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
    })
    .filter((item): item is HomeNodeSummary => Boolean(item));

  if (
    next.length === homeNodeSummariesSnapshot.length &&
    next.every((item, index) => {
      const prev = homeNodeSummariesSnapshot[index];
      return (
        prev &&
        prev.uuid === item.uuid &&
        prev.group === item.group &&
        prev.region === item.region &&
        prev.hidden === item.hidden &&
        prev.weight === item.weight &&
        prev.online === item.online &&
        prev.trafficUp === item.trafficUp &&
        prev.trafficDown === item.trafficDown &&
        prev.netUp === item.netUp &&
        prev.netDown === item.netDown
      );
    })
  ) {
    homeNodeSummariesSnapshotVersion = storeVersion;
    return homeNodeSummariesSnapshot;
  }

  homeNodeSummariesSnapshot = next;
  homeNodeSummariesSnapshotVersion = storeVersion;
  return homeNodeSummariesSnapshot;
}

export function getNodeOnlineSummariesSnapshot(): NodeOnlineSummary[] {
  if (nodeOnlineSummariesSnapshotVersion === nodeOnlineSummariesVersion) {
    return nodeOnlineSummariesSnapshot;
  }

  const next = state.order
    .filter((uuid) => Boolean(state.metaByUuid[uuid]))
    .map((uuid) => ({
      uuid,
      online: state.metricsByUuid[uuid]?.online ?? null,
    }));

  if (
    !(
      next.length === nodeOnlineSummariesSnapshot.length &&
      next.every((item, index) => {
        const previous = nodeOnlineSummariesSnapshot[index];
        return (
          previous?.uuid === item.uuid &&
          previous.online === item.online
        );
      })
    )
  ) {
    nodeOnlineSummariesSnapshot = next;
  }
  nodeOnlineSummariesSnapshotVersion = nodeOnlineSummariesVersion;
  return nodeOnlineSummariesSnapshot;
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopStore();
  });
}
