import type { NodeInfo } from "@/types/komari";
import { getNodes, getNodesLatestStatus } from "@/services/api";
import { mergeLatestStatus, mergeNodeList } from "./nodeStoreMerge";
import { commit, getStoreState, resetStoreReadiness } from "./nodeStoreState";
import { createScrollGate } from "./scrollGate";

// 节点仓库的生命周期：首屏拉取、定时轮询、失败退避、切后台停表。
// 状态与订阅在 nodeStoreState，派生快照在 nodeStoreSnapshots，这里统一转出。

export * from "./nodeStoreSnapshots";
export {
  subscribeAllNodes,
  subscribeHomeNodeSummaries,
  subscribeNodeOnlineSummaries,
  subscribeStoreStatus,
  subscribeToNodeMeta,
  subscribeToNodeMetrics,
  subscribeToNodeTrafficTrend,
  subscribeVisibleNodeUuids,
} from "./nodeStoreState";

const LIVE_STATUS_REFRESH_INTERVAL_MS = 2_000;
const NODE_INFO_REFRESH_INTERVAL_MS = 30_000;
// 较短超时可让 half-open 连接尽快重试。
const LIVE_STATUS_REQUEST_TIMEOUT_MS = 8_000;

const scrollGate = createScrollGate(() => void refreshLatestStatus());
let nodeInfoPromise: Promise<void> | null = null;
let liveStatusController: AbortController | null = null;
let nodeInfoController: AbortController | null = null;

/** 首屏并发拉取的实时状态；还没到（或失败）时返回 null。 */
type ReadInitialStatus = () => Record<string, unknown> | null;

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
    const nodes = await getNodes({ signal: controller.signal });
    if (!controller.signal.aborted) {
      commitNodeList(nodes, readInitialStatus?.() ?? null);
    }
  } catch (error) {
    const state = getStoreState();
    if (!controller.signal.aborted && !state.nodeInfoError) {
      commit({ ...state, nodeInfoError: true }, { storeStatus: true });
    }
    throw error;
  } finally {
    if (nodeInfoController === controller) {
      nodeInfoController = null;
    }
  }
}

/** 实时状态已经先到就并进同一次提交，首屏少一轮整页重绘；没到不等它，先把节点列出来。 */
function commitNodeList(nodes: NodeInfo[], initialRecords: Record<string, unknown> | null) {
  const state = getStoreState();
  const { next, touchedMeta, touchedMetrics, orderChanged, visibleListChanged } = mergeNodeList(
    state,
    nodes,
  );
  const status = initialRecords ? mergeLatestStatus(next, initialRecords) : null;
  for (const uuid of status?.touchedMetrics ?? []) {
    touchedMetrics.add(uuid);
  }
  const allNodes = orderChanged || touchedMeta.size > 0;
  const storeStatus = !state.hydrated || state.nodeInfoError;
  if (!allNodes && touchedMetrics.size === 0 && !storeStatus) {
    return;
  }
  commit(
    {
      ...next,
      metricsByUuid: status?.metricsByUuid ?? next.metricsByUuid,
      trafficTrends: status?.trafficTrends ?? next.trafficTrends,
      failureStreak: status ? 0 : next.failureStreak,
      hydrated: true,
      nodeInfoError: false,
    },
    {
      meta: touchedMeta,
      metrics: touchedMetrics,
      trafficTrends: status?.touchedTrafficTrends,
      nodeList: visibleListChanged,
      allNodes,
      storeStatus,
    },
  );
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
  const state = getStoreState();
  const { metricsByUuid, trafficTrends, touchedMetrics, touchedTrafficTrends } = mergeLatestStatus(
    state,
    records,
  );
  const storeStatus = state.failureStreak > 0;
  // 只有心跳时间推进时 touchedMetrics 为空但索引已换新：仍提交一次（只存值不通知），
  // 否则 updatedAt 会停在上次指标变化时刻。
  if (
    metricsByUuid === state.metricsByUuid &&
    trafficTrends === state.trafficTrends &&
    !storeStatus
  ) {
    return;
  }
  commit(
    { ...state, metricsByUuid, trafficTrends, failureStreak: 0 },
    { metrics: touchedMetrics, trafficTrends: touchedTrafficTrends, storeStatus },
  );
}

async function refreshLatestStatus() {
  const { order } = getStoreState();
  // liveStatusController 非空即有一次状态请求在途（含首屏那次），不重叠发。
  if (liveStatusController || order.length === 0 || scrollGate.defer()) {
    return;
  }

  try {
    const records = await fetchLiveStatus([...order]);
    if (records) {
      commitLatestStatus(records);
    }
  } catch {
    const state = getStoreState();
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
      if (!getStoreState().hydrated) {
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

  scrollGate.start();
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
  if (!getStoreState().hydrated) {
    void bootstrap();
    return;
  }
  void refreshLatestStatus();
  void syncNodeInfo().catch(() => {
    // 可见性变化触发的同步，失败由下一轮定时刷新兜底，静默忽略。
  });
}

/**
 * 首页“立即重试”：跳过当前退避，马上重新拉节点列表；未就绪时走完整 bootstrap（含实时状态）。
 * 失败只更新 nodeInfoError，不抛出——界面靠 storeStatus 订阅显示结果。
 */
export function retryNodeInfoNow(): Promise<void> {
  bootstrapBackoffTicks = 0;
  bootstrapSkipTicks = 0;
  const run = getStoreState().hydrated ? syncNodeInfo() : bootstrap();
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
  scrollGate.stop();
  resetStoreReadiness();
  started = false;
  bootstrapBackoffTicks = 0;
  bootstrapSkipTicks = 0;
  bootstrapInFlight = null;
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    stopStore();
  });
}
