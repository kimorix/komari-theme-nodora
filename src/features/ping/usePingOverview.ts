import { useCallback, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useMinuteClock } from "@/hooks/useClock";
import { useVisibleNodeUuids } from "@/hooks/useNode";
import { useHiddenNodeUuids } from "@/features/nodes/hooks/useVisibleNodes";
import { useShowHiddenNodes } from "@/features/nodes/hooks/useShowHiddenNodes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import {
  getPingOverview,
  getPingOverviewStats,
  prewarmPingOverviewDependencies,
} from "@/services/api";
import type {
  HomepagePingLine,
  PingOverviewBucket,
  PingOverviewItem,
  PingOverviewTaskLoadState,
  PingTaskStats,
} from "@/types/komari";
import { withTimeoutSignal } from "@/utils/abort";
import {
  resolveHomepagePingSelections,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "./pingTasks";
import {
  buildAssignmentKey,
  buildPingBuckets,
  buildPingOverviewItems,
  DEFAULT_PING_REFRESH_INTERVAL,
  EMPTY_NODE_MULTI_TASK_IDS,
  EMPTY_PING,
  EMPTY_PING_BUCKETS,
  EMPTY_PING_LINES,
  EMPTY_PING_STATUS,
  EMPTY_TASK_IDS,
  equalPingItem,
  equalPingLine,
  mergePingOverviewStats,
  normalizeRefreshInterval,
  normalizeVisibleUuids,
  persistPingOverviewCache,
  PING_REQUEST_TIMEOUT_MS,
  readPingOverviewCache,
  resolveHomepagePingRequestMode,
  resolvePingAssignmentKey,
  assignedEmptyLine,
  assignedEmptyPing,
  type Listener,
  type PingOverviewLoadState,
  type PingOverviewMapResult,
  type PingOverviewStatusSnapshot,
  type PreviousPingOverview,
} from "./pingOverview";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { mapLimit } from "@/utils/mapLimit";
import { createVisibleTimeout } from "@/utils/visibleTimeout";

/** 首页 ping 概览单次刷新的并发请求上限(docs/DEVELOPMENT.md:批量请求限并发 ≤8)。 */
const PING_OVERVIEW_CONCURRENCY = 8;

// ping 任务加载态（取值见 types/komari.ts 的 PingOverviewTaskLoadState）与
// 总览加载态（取值见 utils/pingOverview.ts 的 PingOverviewLoadState）共用
// "ready"/"error" 两个值；任务另有初始态 "pending"，总览另有 "loading"。
// 两台状态机分开命名，避免把任务态与总览态混成一个常量。
const PING_TASK_PENDING = "pending" as const;
const PING_TASK_READY = "ready" as const;
const PING_TASK_ERROR = "error" as const;
const PING_OVERVIEW_LOADING = "loading" as const;
const PING_OVERVIEW_READY = "ready" as const;
const PING_OVERVIEW_ERROR = "error" as const;

// 空结果：无可见节点或无选中任务时返回的默认 overview，两个早退分支共用。
function emptyPingOverviewMapResult(): PingOverviewMapResult {
  return {
    assignmentKey: "",
    intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
    singleItems: new Map<string, PingOverviewItem>(),
    multiLines: new Map<string, HomepagePingLine[]>(),
    successfulTaskIds: [],
    failedTaskIds: [],
    pendingTaskIds: [],
  };
}

export async function buildPingOverviewMap(
  hours: number,
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[],
  signal?: AbortSignal,
  previous?: PreviousPingOverview,
  loadOverview: typeof getPingOverview = getPingOverview,
  loadStats?: typeof getPingOverviewStats,
  onProgress?: (result: PingOverviewMapResult) => void,
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {},
): Promise<PingOverviewMapResult> {
  const normalizedUuids = normalizeVisibleUuids(clientUuids);
  if (normalizedUuids.length === 0) {
    return emptyPingOverviewMapResult();
  }

  const {
    singleTaskIdsByClient,
    multiTaskIdsByClient,
    requestedTaskIdsByClient,
  } = resolveHomepagePingSelections(
    normalizedUuids,
    bindings,
    multiTaskIds,
    nodeMultiTaskIds,
  );
  const selectedTaskIds = Array.from(
    new Set(Array.from(requestedTaskIdsByClient.values()).flat()),
  ).sort((left, right) => left - right);
  const assignmentKey = [
    `single:${buildAssignmentKey(singleTaskIdsByClient)}`,
    `multi:${buildAssignmentKey(multiTaskIdsByClient)}`,
  ].join("|");

  if (selectedTaskIds.length === 0) {
    return emptyPingOverviewMapResult();
  }

  type LoadedPingOverviewTask = {
    taskId: number;
    entityIds: string[];
    overview: Awaited<ReturnType<typeof getPingOverview>>;
  };

  const itemsByTask = new Map<number, Map<string, PingOverviewItem>>();
  const taskNames = new Map<number, string>();
  const assignedClientsByTask = new Map<number, Set<string>>();
  const successfulTaskIds = new Set<number>();
  const failedTaskIds = new Set<number>();
  const taskStates = new Map<number, PingOverviewTaskLoadState>(
    selectedTaskIds.map((taskId) => [taskId, PING_TASK_PENDING]),
  );
  const refreshIntervals = new Map<number, number>();
  const loadedByTask = new Map<number, LoadedPingOverviewTask>();
  let batchedStats: PingTaskStats[] = [];

  // 任务显示态：pending 时沿用上一次的 loadState（没有上一次则 ready），
  // 否则用任务当前态；单/多行初始化与更新四处共用。
  const resolveDisplayState = (
    taskId: number,
    previous: { loadState?: PingOverviewTaskLoadState } | undefined,
  ) => {
    const taskState = taskStates.get(taskId) ?? PING_TASK_PENDING;
    return taskState === PING_TASK_PENDING && previous
      ? (previous.loadState ?? PING_TASK_READY)
      : taskState;
  };

  // 结果 Map 只初始化一次。后续任务完成时通过反向索引更新受影响的节点，
  // 避免每个任务都重新遍历全部节点并重建占位对象。
  const singleItems = new Map<string, PingOverviewItem>();
  const multiLines = new Map<string, HomepagePingLine[]>();
  const singleUuidsByTask = new Map<number, string[]>();
  const multiUuidsByTask = new Map<number, string[]>();
  const changedUuids = new Set<string>();
  const hasPrevious = previous?.assignmentKey === assignmentKey;

  const addTaskUuid = (index: Map<number, string[]>, taskId: number, uuid: string) => {
    const uuids = index.get(taskId);
    if (uuids) {
      uuids.push(uuid);
    }
    else {
      index.set(taskId, [uuid]);
    }
  };

  for (const [uuid, taskIds] of singleTaskIdsByClient) {
    const taskId = taskIds[0];
    if (taskId == null) {
      continue;
    }
    addTaskUuid(singleUuidsByTask, taskId, uuid);
    const previousItem = hasPrevious ? previous?.singleItems.get(uuid) : undefined;
    const displayState = resolveDisplayState(taskId, previousItem);
    singleItems.set(
      uuid,
      previousItem ? { ...previousItem, loadState: displayState } : assignedEmptyPing(uuid, displayState),
    );
    changedUuids.add(uuid);
  }

  for (const [uuid, taskIds] of multiTaskIdsByClient) {
    const previousLines = hasPrevious ? previous?.multiLines.get(uuid) : undefined;
    const lines = taskIds.map((taskId) => {
      addTaskUuid(multiUuidsByTask, taskId, uuid);
      const previousLine = previousLines?.find((line) => line.taskId === taskId);
      const displayState = resolveDisplayState(taskId, previousLine);
      return previousLine
        ? { ...previousLine, loadState: displayState }
        : assignedEmptyLine(uuid, taskId, undefined, displayState);
    });
    multiLines.set(uuid, lines);
    changedUuids.add(uuid);
  }

  const resolveLoadedItem = (uuid: string, taskId: number) => {
    const assignedClients = assignedClientsByTask.get(taskId);
    if (assignedClients && !assignedClients.has(uuid)) {
      return {
        ...assignedEmptyPing(uuid, PING_TASK_READY),
        isAssigned: false,
      };
    }
    return itemsByTask.get(taskId)?.get(uuid) ?? assignedEmptyPing(uuid, PING_TASK_READY);
  };

  const updateSingleItem = (uuid: string, taskId: number) => {
    const current = singleItems.get(uuid);
    if (!current) {
      return;
    }
    const displayState = resolveDisplayState(taskId, current);
    const next = successfulTaskIds.has(taskId)
      ? {
          ...resolveLoadedItem(uuid, taskId),
          loadState: PING_TASK_READY,
        }
      : { ...current, loadState: displayState };
    if (!equalPingItem(current, next)) {
      singleItems.set(uuid, next);
      changedUuids.add(uuid);
    }
  };

  const updateMultiLine = (uuid: string, taskId: number) => {
    const taskIds = multiTaskIdsByClient.get(uuid);
    const lines = multiLines.get(uuid);
    if (!taskIds || !lines) {
      return;
    }
    const index = taskIds.indexOf(taskId);
    if (index < 0) {
      return;
    }
    const current = lines[index];
    if (!current) {
      return;
    }
    const displayState = resolveDisplayState(taskId, current);
    const next = successfulTaskIds.has(taskId)
      ? {
          taskId,
          taskName: taskNames.get(taskId) ?? current.taskName ?? `任务 #${taskId}`,
          ...resolveLoadedItem(uuid, taskId),
          loadState: PING_TASK_READY,
        }
      : { ...current, loadState: displayState };
    if (equalPingLine(current, next)) {
      return;
    }
    const nextLines = [...lines];
    nextLines[index] = next;
    multiLines.set(uuid, nextLines);
    changedUuids.add(uuid);
  };

  const updateTaskOutputs = (taskId: number) => {
    for (const uuid of singleUuidsByTask.get(taskId) ?? []) {
      updateSingleItem(uuid, taskId);
    }
    for (const uuid of multiUuidsByTask.get(taskId) ?? []) {
      updateMultiLine(uuid, taskId);
    }
  };

  const buildResult = (changed?: readonly string[]): PingOverviewMapResult => ({
    assignmentKey,
    intervalMs:
      refreshIntervals.size > 0
        ? Math.min(...refreshIntervals.values())
        : DEFAULT_PING_REFRESH_INTERVAL,
    singleItems,
    multiLines,
    successfulTaskIds: [...successfulTaskIds].sort((left, right) => left - right),
    failedTaskIds: [...failedTaskIds].sort((left, right) => left - right),
    pendingTaskIds: selectedTaskIds.filter((taskId) => taskStates.get(taskId) === PING_TASK_PENDING),
    changedUuids: changed ? [...changed] : undefined,
  });

  const emitProgress = () => {
    if (!onProgress) {
      return;
    }
    const touched = [...changedUuids];
    changedUuids.clear();
    try {
      onProgress(buildResult(touched));
    } catch {
      // 进度订阅者不应改变 overview 请求的最终结果。
    }
  };

  const applyOverview = (loaded: LoadedPingOverviewTask) => {
    loadedByTask.set(loaded.taskId, loaded);
    successfulTaskIds.add(loaded.taskId);
    failedTaskIds.delete(loaded.taskId);
    taskStates.set(loaded.taskId, PING_TASK_READY);
    const {
      taskId,
      entityIds,
      overview: {
        records,
        tasks,
        stats,
        intervalSeconds,
        taskAssignmentsKnown,
      },
    } = loaded;
    const effectiveStats = mergePingOverviewStats(
      taskId,
      entityIds,
      stats,
      batchedStats,
    );
    const task = tasks.find((item) => item.id === taskId);
    const taskName =
      task?.name ||
      effectiveStats.find((stat) => stat.taskId === taskId)?.name;
    if (taskName) {
      taskNames.set(taskId, taskName);
    }
    if (taskAssignmentsKnown || task?.clients.length) {
      assignedClientsByTask.set(taskId, new Set(task?.clients ?? []));
    }
    itemsByTask.set(
      taskId,
      buildPingOverviewItems(taskId, records, effectiveStats, intervalSeconds),
    );

    const taskInterval =
      task?.interval ??
      effectiveStats.find((stat) => stat.taskId === taskId)?.interval;
    refreshIntervals.set(taskId, normalizeRefreshInterval(taskInterval));
    updateTaskOutputs(taskId);
  };

  const rebuildLoadedItems = () => {
    for (const loaded of loadedByTask.values()) {
      applyOverview(loaded);
    }
  };

  const batchStatsLoader =
    loadStats ?? (loadOverview === getPingOverview ? getPingOverviewStats : null);
  const batchStatsRequest = batchStatsLoader
    ? withTimeoutSignal(
        (requestSignal) =>
          batchStatsLoader(hours, selectedTaskIds, {
            signal: requestSignal,
            entityIds: normalizedUuids,
          }),
        PING_REQUEST_TIMEOUT_MS,
        signal,
      )
        .then((stats) => {
          batchedStats = stats;
          rebuildLoadedItems();
          emitProgress();
          return stats;
        })
        .catch(() => [] as PingTaskStats[])
    : Promise.resolve([] as PingTaskStats[]);

  // 先提交每个任务的 pending 状态，让首帧和后续轮询都能保留固定的柱状区域；
  // 之后每个任务完成或失败时再按任务更新状态。
  emitProgress();

  // 任务数无上限时(多线 + 三网绑定很多任务),一次刷新会并发 N 个请求;按项目约定限并发 ≤8,
  // 与 loadRecordsBatch / SEGMENT_GRID_CONCURRENCY 一致。不把 signal 交给 mapLimit:取消后
  // 排队的任务仍逐个走到 catch,标记出错状态,最终结果与原来一次全发时一致。
  const overviewRequest = mapLimit(
    selectedTaskIds,
    PING_OVERVIEW_CONCURRENCY,
    async (taskId) => {
      try {
        // 排队期间已取消的任务不再发请求,直接按失败处理(与一次全发时被 abort 的结果一致)。
        if (signal?.aborted) {
          throw new DOMException("Aborted", "AbortError");
        }
        const loaded = await withTimeoutSignal(
          async (requestSignal) => {
            const entityIds = normalizedUuids.filter(
              (uuid) => requestedTaskIdsByClient.get(uuid)?.includes(taskId),
            );
            return {
              taskId,
              entityIds,
              overview: await loadOverview(hours, taskId, {
                signal: requestSignal,
                entityIds,
                includeStats: batchStatsLoader == null,
              }),
            };
          },
          PING_REQUEST_TIMEOUT_MS,
          signal,
        );
        applyOverview(loaded);
        emitProgress();
        return { status: "fulfilled" as const, value: loaded };
      } catch (reason) {
        failedTaskIds.add(taskId);
        successfulTaskIds.delete(taskId);
        taskStates.set(taskId, PING_TASK_ERROR);
        updateTaskOutputs(taskId);
        emitProgress();
        return { status: "rejected" as const, reason };
      }
    },
  );

  await Promise.all([batchStatsRequest, overviewRequest]);
  return buildResult();
}

interface PingOverviewStoreState {
  assignmentKey: string;
  intervalMs: number;
  singleItems: Map<string, PingOverviewItem>;
  multiLines: Map<string, HomepagePingLine[]>;
}

let pingOverviewState: PingOverviewStoreState = {
  assignmentKey: "",
  intervalMs: DEFAULT_PING_REFRESH_INTERVAL,
  singleItems: new Map(),
  multiLines: new Map(),
};
let pingOverviewStatus: PingOverviewStatusSnapshot = EMPTY_PING_STATUS;
let scheduledVisibleUuids: string[] = [];
let scheduledVisibleKey = "";
let scheduledBindings: HomepagePingTaskBindings = {};
let scheduledMultiTaskIds: number[] = [];
let scheduledNodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {};
let scheduledSelectionKey = "";
let pingRefreshInFlight = false;
// 后台标签页到点不刷新，切回前台再补。
const pingRefreshTimeout = createVisibleTimeout(() => void refreshPingOverview());
let pingAbortController: AbortController | null = null;
let activeConsumers = 0;
// HMR dispose 后置真:阻止 in-flight 请求的 finally 恢复逻辑在旧模块实例上复活轮询。
let pingPollingDisposed = false;
const pingListeners = new Map<string, Set<Listener>>();

function setPingOverviewStatus(
  status: PingOverviewLoadState,
  isRefreshing: boolean,
) {
  if (
    pingOverviewStatus.status === status &&
    pingOverviewStatus.isRefreshing === isRefreshing
  ) {
    return;
  }
  pingOverviewStatus = { status, isRefreshing };
}

function schedulePingRefresh(intervalMs: number) {
  pingRefreshTimeout.cancel();
  // 没有组件消费 overview 时就停止轮询。等有消费者再次挂载时，
  // 由 ensurePingOverviewStarted 重新启动整条链路。
  if (pingPollingDisposed || activeConsumers <= 0) {
    return;
  }
  pingRefreshTimeout.schedule(intervalMs);
}

function stopPingPolling() {
  pingRefreshTimeout.cancel();
  // 中止进行中的 refresh（如果有），让它的请求和带宽在 teardown 时立刻释放；
  // refreshPingOverview 会把已 abort 的 signal 当成非当前，跳过 commit/重新调度。
  if (pingAbortController) {
    pingAbortController.abort();
    pingAbortController = null;
  }
}

function commitPingOverview(
  assignmentKey: string,
  intervalMs: number,
  singleItems: Map<string, PingOverviewItem>,
  multiLines: Map<string, HomepagePingLine[]>,
  options: {
    status?: PingOverviewLoadState;
    isRefreshing?: boolean;
    changedUuids?: readonly string[];
  } = {},
) {
  const touched = new Set<string>();
  const prevSingleItems = pingOverviewState.singleItems;
  const prevMultiLines = pingOverviewState.multiLines;
  const assignmentChanged = pingOverviewState.assignmentKey !== assignmentKey;
  const keys = options.changedUuids
    ? new Set(options.changedUuids)
    : new Set<string>([
        ...prevSingleItems.keys(),
        ...singleItems.keys(),
        ...prevMultiLines.keys(),
        ...multiLines.keys(),
      ]);
  const keysToCompare = assignmentChanged
    ? new Set<string>([
        ...keys,
        ...prevSingleItems.keys(),
        ...singleItems.keys(),
        ...prevMultiLines.keys(),
        ...multiLines.keys(),
      ])
    : keys;
  let nextSingleItems = prevSingleItems;
  let nextMultiLines = prevMultiLines;
  let singleCloned = false;
  let multiCloned = false;

  // 写时复制：下面四处删除/写入分支共用，首次写时才克隆对应 Map。
  const cloneSingleItemsOnce = () => {
    if (!singleCloned) {
      nextSingleItems = new Map(prevSingleItems);
      singleCloned = true;
    }
  };
  const cloneMultiLinesOnce = () => {
    if (!multiCloned) {
      nextMultiLines = new Map(prevMultiLines);
      multiCloned = true;
    }
  };

  for (const key of keysToCompare) {
    const prev = prevSingleItems.get(key);
    const next = singleItems.get(key);
    if (!next) {
      if (prev) {
        cloneSingleItemsOnce();
        nextSingleItems.delete(key);
        touched.add(key);
      }
    } else if (!equalPingItem(prev, next)) {
      cloneSingleItemsOnce();
      nextSingleItems.set(key, next);
      touched.add(key);
    }

    const prevLines = prevMultiLines.get(key);
    const nextLines = multiLines.get(key);
    if (!nextLines) {
      if (prevLines) {
        cloneMultiLinesOnce();
        nextMultiLines.delete(key);
        touched.add(key);
      }
      continue;
    }
    const stable = nextLines.map((line, index) =>
      equalPingLine(prevLines?.[index], line) ? (prevLines?.[index] ?? line) : line,
    );
    const unchanged =
      prevLines?.length === stable.length &&
      stable.every((line, index) => line === prevLines[index]);
    if (!unchanged || !prevLines) {
      cloneMultiLinesOnce();
      nextMultiLines.set(key, stable);
      touched.add(key);
    }
  }

  const nextStatus =
    options.status ?? (options.isRefreshing ? PING_OVERVIEW_LOADING : PING_OVERVIEW_READY);
  const nextIsRefreshing = options.isRefreshing ?? false;
  const dataUnchanged =
    pingOverviewState.assignmentKey === assignmentKey &&
    pingOverviewState.intervalMs === intervalMs &&
    touched.size === 0 &&
    nextSingleItems.size === prevSingleItems.size &&
    nextMultiLines.size === prevMultiLines.size;
  const statusUnchanged =
    pingOverviewStatus.status === nextStatus &&
    pingOverviewStatus.isRefreshing === nextIsRefreshing;

  if (dataUnchanged && statusUnchanged) {
    return;
  }

  if (!dataUnchanged) {
    pingOverviewState = {
      assignmentKey,
      intervalMs,
      singleItems: nextSingleItems,
      multiLines: nextMultiLines,
    };
  }

  setPingOverviewStatus(nextStatus, nextIsRefreshing);

  for (const key of touched) {
    const listeners = pingListeners.get(key);
    if (!listeners) {
      continue;
    }
    for (const listener of listeners) {
      listener();
    }
  }
}

async function refreshPingOverview() {
  if (pingPollingDisposed || pingRefreshInFlight) {
    return;
  }

  pingRefreshInFlight = true;
  const hasCachedOverview =
    pingOverviewStatus.status === PING_OVERVIEW_READY &&
    (pingOverviewState.singleItems.size > 0 || pingOverviewState.multiLines.size > 0);
  setPingOverviewStatus(hasCachedOverview ? PING_OVERVIEW_READY : PING_OVERVIEW_LOADING, true);
  const visibleKey = scheduledVisibleKey;
  const selectionKey = scheduledSelectionKey;
  const controller = new AbortController();
  pingAbortController = controller;
  const { signal } = controller;
  // 判断当前请求是否仍然有效（没被 stopPingPolling 中止，
  // 且 visible/binding 分配在执行期间没有被改掉）。
  const isCurrent = () =>
    !signal.aborted &&
    visibleKey === scheduledVisibleKey &&
    selectionKey === scheduledSelectionKey;

  try {
    if (scheduledVisibleUuids.length === 0) {
      commitPingOverview(
        "",
        DEFAULT_PING_REFRESH_INTERVAL,
        new Map(),
        new Map(),
      );
      return;
    }

    const next = await buildPingOverviewMap(
      1,
      scheduledVisibleUuids,
      scheduledBindings,
      scheduledMultiTaskIds,
      signal,
      pingOverviewState,
      getPingOverview,
      undefined,
      (progress) => {
        if (!isCurrent()) {
          return;
        }
        commitPingOverview(
          progress.assignmentKey,
          progress.intervalMs,
          progress.singleItems,
          progress.multiLines,
          {
            status: hasCachedOverview ? PING_OVERVIEW_READY : PING_OVERVIEW_LOADING,
            isRefreshing: true,
            changedUuids: progress.changedUuids,
          },
        );
      },
      scheduledNodeMultiTaskIds,
    );
    if (isCurrent()) {
      const hasRequestedTasks = next.assignmentKey.length > 0;
      const nextStatus: PingOverviewLoadState =
        !hasRequestedTasks || next.successfulTaskIds.length > 0
          ? PING_OVERVIEW_READY
          : PING_OVERVIEW_ERROR;
      commitPingOverview(
        next.assignmentKey,
        next.intervalMs,
        next.singleItems,
        next.multiLines,
        {
          status: nextStatus,
          isRefreshing: false,
        },
      );
      persistPingOverviewCache(next);
      schedulePingRefresh(
        next.successfulTaskIds.length > 0
          ? next.intervalMs
          : DEFAULT_PING_REFRESH_INTERVAL,
      );
    }
  } catch {
    if (isCurrent()) {
      setPingOverviewStatus(
        hasCachedOverview ? PING_OVERVIEW_READY : PING_OVERVIEW_ERROR,
        false,
      );
      schedulePingRefresh(DEFAULT_PING_REFRESH_INTERVAL);
    }
  } finally {
    pingRefreshInFlight = false;
    if (pingAbortController === controller) {
      pingAbortController = null;
    }
    // 只要消费者还想轮询但队列里没有任务，就恢复轮询。这覆盖了执行中途 assignment
    // 变化（上面那次跑会跳过 commit）以及 abort/重新挂载竞态（如 StrictMode:
    // mount→stop(abort)→mount），后者里被 abort 的那次不能负责重新调度。成功或失败
    // 的一次已经设过 timer，所以稳态下这里是 no-op。
    if (
      activeConsumers > 0 &&
      scheduledVisibleUuids.length > 0 &&
      !pingRefreshTimeout.isPending()
    ) {
      void refreshPingOverview();
    }
  }
}

function ensurePingOverviewStarted(
  visibleUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[],
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds,
) {
  const normalizedVisibleUuids = normalizeVisibleUuids(visibleUuids);
  const visibleKey = normalizedVisibleUuids.join("|");
  const selectionKey = resolvePingAssignmentKey(
    normalizedVisibleUuids,
    bindings,
    multiTaskIds,
    nodeMultiTaskIds,
  );

  if (
    scheduledVisibleKey !== visibleKey ||
    scheduledSelectionKey !== selectionKey
  ) {
    scheduledVisibleUuids = normalizedVisibleUuids;
    scheduledVisibleKey = visibleKey;
    scheduledBindings = bindings;
    scheduledMultiTaskIds = multiTaskIds;
    scheduledNodeMultiTaskIds = nodeMultiTaskIds;
    scheduledSelectionKey = selectionKey;

    pingAbortController?.abort();

    pingRefreshTimeout.cancel();
    const assignmentKey = resolvePingAssignmentKey(
      normalizedVisibleUuids,
      bindings,
      multiTaskIds,
      nodeMultiTaskIds,
    );
    const cached = readPingOverviewCache(assignmentKey);
    commitPingOverview(
      assignmentKey,
      cached?.intervalMs ?? DEFAULT_PING_REFRESH_INTERVAL,
      cached ? new Map(cached.singleItems) : new Map(),
      cached ? new Map(cached.multiLines) : new Map(),
      {
        status: cached ? PING_OVERVIEW_READY : PING_OVERVIEW_LOADING,
        isRefreshing: true,
      },
    );
    void refreshPingOverview();
    return;
  }

  // 只要没有待处理请求、也没有已调度的 tick 就重启——这同时覆盖首次挂载
  // 和轮询被停止后的恢复。
  if (
    normalizedVisibleUuids.length > 0 &&
    !pingRefreshInFlight &&
    !pingRefreshTimeout.isPending()
  ) {
    void refreshPingOverview();
  }
}

function subscribeToPingItem(uuid: string, listener: Listener) {
  let listeners = pingListeners.get(uuid);
  if (!listeners) {
    listeners = new Set();
    pingListeners.set(uuid, listeners);
  }
  listeners.add(listener);

  return () => {
    listeners?.delete(listener);
    if (listeners && listeners.size === 0) {
      pingListeners.delete(uuid);
    }
  };
}

function getPingSnapshot(uuid: string) {
  return pingOverviewState.singleItems.get(uuid) ?? EMPTY_PING;
}

function getPingLinesSnapshot(uuid: string) {
  return pingOverviewState.multiLines.get(uuid) ?? EMPTY_PING_LINES;
}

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
  const eligibleUuids = useMemo(
    () =>
      hiddenUuids.size > 0 && !showHiddenNodes
        ? visibleUuids.filter((uuid) => !hiddenUuids.has(uuid))
        : visibleUuids,
    [visibleUuids, hiddenUuids, showHiddenNodes],
  );
  // 从详情直达时也要启动采样，只请求当前节点的已绑定线路。
  const effectiveUuids = useMemo(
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

  useLayoutEffect(() => {
    if (!themeSettings.isReady) {
      return;
    }
    // 空首页或全部节点被隐藏时不应触发 capability probe / 公开任务列表请求。
    if (hasRequestedVisiblePing) {
      prewarmPingOverviewDependencies();
    }
    activeConsumers += 1;
    ensurePingOverviewStarted(
      effectiveUuids,
      requestedBindings,
      requestedMultiTaskIds,
      requestedNodeMultiTaskIds,
    );
    return () => {
      activeConsumers -= 1;
      if (activeConsumers <= 0) {
        activeConsumers = 0;
        stopPingPolling();
      }
    };
  }, [
    effectiveUuids,
    requestMode,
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
  const subscribe = useCallback(
    (cb: Listener) =>
      uuid && enabled ? subscribeToPingItem(uuid, cb) : () => undefined,
    [enabled, uuid],
  );
  const getSnapshot = useCallback(
    () => (uuid && enabled ? getPingSnapshot(uuid) : EMPTY_PING),
    [enabled, uuid],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

export function useNodePingOverviewLines(
  uuid: string,
  enabled = true,
): HomepagePingLine[] {
  const subscribe = useCallback(
    (cb: Listener) =>
      uuid && enabled ? subscribeToPingItem(uuid, cb) : () => undefined,
    [enabled, uuid],
  );
  const getSnapshot = useCallback(
    () => (uuid && enabled ? getPingLinesSnapshot(uuid) : EMPTY_PING_LINES),
    [enabled, uuid],
  );
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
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
  return useMemo(
    () =>
      enabled
        ? buildPingBuckets({ samples, metricIntervalMs }, count, now)
        : EMPTY_PING_BUCKETS,
    [count, enabled, metricIntervalMs, now, samples],
  );
}

// 模块级定时器/请求在热更新时必须停掉,否则新旧两个模块实例会并行轮询。
// disposed 标志 + 清零消费者计数:in-flight 请求的 finally 恢复逻辑不会再重启旧模块的轮询。
if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    pingPollingDisposed = true;
    activeConsumers = 0;
    stopPingPolling();
  });
}
