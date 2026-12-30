import type { HomepagePingLine, PingOverviewItem } from "@/types/komari";
import { createVisibleTimeout } from "@/utils/visibleTimeout";
import {
  DEFAULT_PING_REFRESH_INTERVAL,
  EMPTY_PING,
  EMPTY_PING_LINES,
  EMPTY_PING_STATUS,
  equalPingItem,
  equalPingLine,
  normalizeVisibleUuids,
  resolvePingAssignmentKey,
  type Listener,
  type PingOverviewLoadState,
  type PingOverviewMapResult,
  type PingOverviewStatusSnapshot,
} from "./pingOverview";
import { persistPingOverviewCache, readPingOverviewCache } from "./pingOverviewCache";
import { buildPingOverviewMap } from "./pingOverviewLoader";
import type { HomepageMultiPingNodeTaskIds, HomepagePingTaskBindings } from "./pingTasks";

/** 首页固定展示最近 1 小时。 */
const OVERVIEW_WINDOW_HOURS = 1;

type OverviewData = Pick<
  PingOverviewMapResult,
  "assignmentKey" | "intervalMs" | "singleItems" | "multiLines"
>;

export interface PingOverviewTarget {
  visibleUuids: string[];
  bindings: HomepagePingTaskBindings;
  multiTaskIds: number[];
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds;
}

function createEmptyData(assignmentKey = ""): OverviewData {
  return {
    assignmentKey,
    intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
    singleItems: new Map(),
    multiLines: new Map(),
  };
}

let state: OverviewData = createEmptyData();
let status: PingOverviewStatusSnapshot = EMPTY_PING_STATUS;
let target: PingOverviewTarget = {
  visibleUuids: [],
  bindings: {},
  multiTaskIds: [],
  nodeMultiTaskIds: {},
};
/** 可见节点与任务绑定的签名；变了就得中止旧请求重来。 */
let targetKey = "";
let refreshInFlight = false;
let abortController: AbortController | null = null;
let activeConsumers = 0;
// HMR dispose 后置真：阻止在途请求的收尾逻辑在旧模块实例上复活轮询。
let disposed = false;
const listenersByUuid = new Map<string, Set<Listener>>();
// 后台标签页到点不刷新，切回前台再补。
const refreshTimeout = createVisibleTimeout(() => void refresh());

function scheduleRefresh(intervalMs: number) {
  refreshTimeout.cancel();
  // 没有组件消费时停止轮询，等下次挂载由 startPingOverview 重新启动。
  if (!disposed && activeConsumers > 0) {
    refreshTimeout.schedule(intervalMs);
  }
}

function stopPolling() {
  refreshTimeout.cancel();
  // 让在途请求立刻释放；refresh 会把已中止的 signal 当成过期，跳过提交与重新调度。
  abortController?.abort();
  abortController = null;
}

/** 写时复制：有改动才换新 Map，没变的节点保持原引用。 */
function mergeMap<T>(
  previous: Map<string, T>,
  next: Map<string, T>,
  keys: Iterable<string>,
  reconcile: (previous: T | undefined, next: T) => T,
  touched: Set<string>,
): Map<string, T> {
  let merged = previous;
  const writable = () => {
    merged = merged === previous ? new Map(previous) : merged;
    return merged;
  };
  for (const key of keys) {
    const previousValue = previous.get(key);
    const nextValue = next.get(key);
    if (nextValue === undefined) {
      if (previousValue !== undefined) {
        writable().delete(key);
        touched.add(key);
      }
      continue;
    }
    const value = reconcile(previousValue, nextValue);
    if (value !== previousValue) {
      writable().set(key, value);
      touched.add(key);
    }
  }
  return merged;
}

function reconcileItem(previous: PingOverviewItem | undefined, next: PingOverviewItem) {
  return previous && equalPingItem(previous, next) ? previous : next;
}

function reconcileLines(previous: HomepagePingLine[] | undefined, next: HomepagePingLine[]) {
  const stable = next.map((line, index) => {
    const current = previous?.[index];
    return current && equalPingLine(current, line) ? current : line;
  });
  const unchanged =
    previous?.length === stable.length && stable.every((line, index) => line === previous[index]);
  return unchanged ? previous : stable;
}

function commit(
  data: OverviewData,
  nextStatus: PingOverviewStatusSnapshot,
  changedUuids?: readonly string[],
) {
  const sameAssignment = state.assignmentKey === data.assignmentKey;
  // 进度提交只比对变过的节点；换了绑定时全部重来。
  const keys =
    changedUuids && sameAssignment
      ? changedUuids
      : new Set([
          ...state.singleItems.keys(),
          ...data.singleItems.keys(),
          ...state.multiLines.keys(),
          ...data.multiLines.keys(),
        ]);
  const touched = new Set<string>();
  state = {
    assignmentKey: data.assignmentKey,
    intervalMs: data.intervalMs,
    singleItems: mergeMap(state.singleItems, data.singleItems, keys, reconcileItem, touched),
    multiLines: mergeMap(state.multiLines, data.multiLines, keys, reconcileLines, touched),
  };
  status = nextStatus;
  for (const uuid of touched) {
    listenersByUuid.get(uuid)?.forEach((listener) => listener());
  }
}

function resolveFinalStatus(result: PingOverviewMapResult): PingOverviewLoadState {
  const nothingRequested = result.assignmentKey === "";
  return nothingRequested || result.successfulTaskIds.length > 0 ? "ready" : "error";
}

function hasOverviewData(): boolean {
  return status.status === "ready" && (state.singleItems.size > 0 || state.multiLines.size > 0);
}

function finishRefresh(result: PingOverviewMapResult) {
  commit(result, { status: resolveFinalStatus(result), isRefreshing: false });
  persistPingOverviewCache(result);
  if (target.visibleUuids.length > 0) {
    scheduleRefresh(
      result.successfulTaskIds.length > 0 ? result.intervalMs : DEFAULT_PING_REFRESH_INTERVAL,
    );
  }
}

/** 取一轮数据；期间换了绑定或被中止时，isCurrent 变 false，结果直接丢弃。 */
async function loadTarget(signal: AbortSignal, isCurrent: () => boolean) {
  const settledStatus: PingOverviewLoadState = hasOverviewData() ? "ready" : "loading";
  const loadingStatus: PingOverviewStatusSnapshot = { status: settledStatus, isRefreshing: true };
  status = loadingStatus;
  try {
    const result = await buildPingOverviewMap({
      hours: OVERVIEW_WINDOW_HOURS,
      clientUuids: target.visibleUuids,
      bindings: target.bindings,
      multiTaskIds: target.multiTaskIds,
      nodeMultiTaskIds: target.nodeMultiTaskIds,
      signal,
      previous: state,
      onProgress: (progress) => {
        if (isCurrent()) {
          commit(progress, loadingStatus, progress.changedUuids);
        }
      },
    });
    if (isCurrent()) {
      finishRefresh(result);
    }
  } catch {
    if (isCurrent()) {
      status = {
        status: settledStatus === "ready" ? "ready" : "error",
        isRefreshing: false,
      };
      scheduleRefresh(DEFAULT_PING_REFRESH_INTERVAL);
    }
  }
}

async function refresh() {
  if (disposed || refreshInFlight) {
    return;
  }
  refreshInFlight = true;
  const requestedKey = targetKey;
  const controller = new AbortController();
  abortController = controller;
  await loadTarget(
    controller.signal,
    () => !controller.signal.aborted && requestedKey === targetKey,
  );
  refreshInFlight = false;
  if (abortController === controller) {
    abortController = null;
  }
  resumeIfIdle();
}

/**
 * 有人在看、却没有在途请求也没有排好的下一次时补一次。
 * 覆盖三种情况：首次挂载、执行中途换了绑定、StrictMode 的卸载再挂载（被中止的那次不负责重新调度）。
 */
function resumeIfIdle() {
  const wanted = activeConsumers > 0 && target.visibleUuids.length > 0;
  if (wanted && !refreshInFlight && !refreshTimeout.isPending()) {
    void refresh();
  }
}

function setTarget(next: PingOverviewTarget) {
  const visibleUuids = normalizeVisibleUuids(next.visibleUuids);
  const assignmentKey = resolvePingAssignmentKey(
    visibleUuids,
    next.bindings,
    next.multiTaskIds,
    next.nodeMultiTaskIds,
  );
  const nextKey = `${visibleUuids.join("|")}\n${assignmentKey}`;
  if (nextKey === targetKey) {
    return;
  }
  target = { ...next, visibleUuids };
  targetKey = nextKey;
  abortController?.abort();
  refreshTimeout.cancel();
  const cached = readPingOverviewCache(assignmentKey);
  const data: OverviewData = cached
    ? {
        assignmentKey,
        intervalMs: cached.intervalMs,
        singleItems: new Map(cached.singleItems),
        multiLines: new Map(cached.multiLines),
      }
    : createEmptyData(assignmentKey);
  commit(data, { status: cached ? "ready" : "loading", isRefreshing: true });
  void refresh();
}

/** 开始（或继续）为这组节点轮询；返回的函数在最后一个消费者离开时停掉轮询。 */
export function startPingOverview(next: PingOverviewTarget): () => void {
  activeConsumers += 1;
  setTarget(next);
  resumeIfIdle();
  return () => {
    activeConsumers = Math.max(0, activeConsumers - 1);
    if (activeConsumers === 0) {
      stopPolling();
    }
  };
}

export function subscribeToPing(uuid: string, listener: Listener): () => void {
  const listeners = listenersByUuid.get(uuid) ?? new Set<Listener>();
  listenersByUuid.set(uuid, listeners);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && listenersByUuid.get(uuid) === listeners) {
      listenersByUuid.delete(uuid);
    }
  };
}

export function getPingItem(uuid: string): PingOverviewItem {
  return state.singleItems.get(uuid) ?? EMPTY_PING;
}

export function getPingLines(uuid: string): HomepagePingLine[] {
  return state.multiLines.get(uuid) ?? EMPTY_PING_LINES;
}

// 热更新时必须停掉模块级定时器与请求，否则新旧两个模块实例会并行轮询。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposed = true;
    activeConsumers = 0;
    stopPolling();
  });
}
