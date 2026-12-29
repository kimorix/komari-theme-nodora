import type { getPingOverview } from "@/services/api";
import type {
  HomepagePingLine,
  PingOverviewItem,
  PingOverviewTaskLoadState,
  PingTaskStats,
} from "@/types/komari";
import {
  assignedEmptyLine,
  assignedEmptyPing,
  DEFAULT_PING_REFRESH_INTERVAL,
  equalPingItem,
  equalPingLine,
  mergePingOverviewStats,
  normalizeRefreshInterval,
  type PingOverviewMapResult,
  type PreviousPingOverview,
} from "./pingOverview";
import { buildPingOverviewItems } from "./pingOverviewItems";

/** 一次刷新要查哪些任务、每台节点归哪些任务。 */
export interface PingOverviewSelection {
  assignmentKey: string;
  taskIds: number[];
  singleTaskIdsByClient: Map<string, number[]>;
  multiTaskIdsByClient: Map<string, number[]>;
}

export interface LoadedPingOverviewTask {
  taskId: number;
  entityIds: string[];
  overview: Awaited<ReturnType<typeof getPingOverview>>;
}

const byNumber = (left: number, right: number) => left - right;

function indexUuidsByTask(taskIdsByClient: Map<string, number[]>): Map<number, string[]> {
  const index = new Map<number, string[]>();
  for (const [uuid, taskIds] of taskIdsByClient) {
    for (const taskId of taskIds) {
      const uuids = index.get(taskId);
      if (uuids) {
        uuids.push(uuid);
      } else {
        index.set(taskId, [uuid]);
      }
    }
  }
  return index;
}

/**
 * 逐个任务到达的结果在这里合成首页要的两张表。
 * 表只初始化一次，之后按“任务 → 节点”的反向索引只更新受影响的节点。
 */
export class PingOverviewAccumulator {
  private readonly singleItems = new Map<string, PingOverviewItem>();
  private readonly multiLines = new Map<string, HomepagePingLine[]>();
  private readonly singleUuidsByTask: Map<number, string[]>;
  private readonly multiUuidsByTask: Map<number, string[]>;
  private readonly taskStates: Map<number, PingOverviewTaskLoadState>;
  private readonly itemsByTask = new Map<number, Map<string, PingOverviewItem>>();
  private readonly assignedClientsByTask = new Map<number, Set<string>>();
  private readonly taskNames = new Map<number, string>();
  private readonly refreshIntervals = new Map<number, number>();
  private readonly loadedByTask = new Map<number, LoadedPingOverviewTask>();
  private readonly changedUuids = new Set<string>();
  private batchedStats: PingTaskStats[] = [];

  constructor(
    private readonly selection: PingOverviewSelection,
    previous?: PreviousPingOverview,
  ) {
    this.taskStates = new Map(selection.taskIds.map((taskId) => [taskId, "pending"]));
    this.singleUuidsByTask = indexUuidsByTask(selection.singleTaskIdsByClient);
    this.multiUuidsByTask = indexUuidsByTask(selection.multiTaskIdsByClient);
    this.initialize(previous?.assignmentKey === selection.assignmentKey ? previous : undefined);
  }

  /** 首帧就给出占位；绑定没变时沿用上一轮数据，柱状区域不闪空。 */
  private initialize(previous: PreviousPingOverview | undefined) {
    for (const uuid of this.selection.singleTaskIdsByClient.keys()) {
      const item = previous?.singleItems.get(uuid);
      this.singleItems.set(
        uuid,
        item ? { ...item, loadState: item.loadState ?? "ready" } : assignedEmptyPing(uuid),
      );
      this.changedUuids.add(uuid);
    }
    for (const [uuid, taskIds] of this.selection.multiTaskIdsByClient) {
      const previousLines = previous?.multiLines.get(uuid);
      const lines = taskIds.map((taskId) => {
        const line = previousLines?.find((candidate) => candidate.taskId === taskId);
        return line
          ? { ...line, loadState: line.loadState ?? "ready" }
          : assignedEmptyLine(uuid, taskId);
      });
      this.multiLines.set(uuid, lines);
      this.changedUuids.add(uuid);
    }
  }

  applyLoaded(loaded: LoadedPingOverviewTask) {
    const { taskId, entityIds, overview } = loaded;
    this.loadedByTask.set(taskId, loaded);
    this.taskStates.set(taskId, "ready");
    const stats = mergePingOverviewStats(taskId, entityIds, overview.stats, this.batchedStats);
    const task = overview.tasks.find((item) => item.id === taskId);
    const taskName = task?.name || stats[0]?.name;
    if (taskName) {
      this.taskNames.set(taskId, taskName);
    }
    if (overview.taskAssignmentsKnown || task?.clients.length) {
      this.assignedClientsByTask.set(taskId, new Set(task?.clients ?? []));
    }
    this.itemsByTask.set(
      taskId,
      buildPingOverviewItems(taskId, overview.records, stats, overview.intervalSeconds),
    );
    this.refreshIntervals.set(
      taskId,
      normalizeRefreshInterval(task?.interval ?? stats[0]?.interval),
    );
    this.updateTask(taskId);
  }

  applyFailure(taskId: number) {
    this.taskStates.set(taskId, "error");
    this.updateTask(taskId);
  }

  /** 批量统计比逐任务结果更完整，后到时把已加载的任务重算一遍。 */
  applyBatchedStats(stats: PingTaskStats[]) {
    this.batchedStats = stats;
    for (const loaded of this.loadedByTask.values()) {
      this.applyLoaded(loaded);
    }
  }

  /** 自上次调用以来变过的节点。 */
  takeChangedUuids(): string[] {
    const changed = [...this.changedUuids];
    this.changedUuids.clear();
    return changed;
  }

  toResult(changedUuids?: string[]): PingOverviewMapResult {
    return {
      assignmentKey: this.selection.assignmentKey,
      intervalMs:
        this.refreshIntervals.size > 0
          ? Math.min(...this.refreshIntervals.values())
          : DEFAULT_PING_REFRESH_INTERVAL,
      singleItems: this.singleItems,
      multiLines: this.multiLines,
      successfulTaskIds: this.taskIdsIn("ready"),
      failedTaskIds: this.taskIdsIn("error"),
      pendingTaskIds: this.taskIdsIn("pending"),
      changedUuids,
    };
  }

  private taskIdsIn(state: PingOverviewTaskLoadState): number[] {
    return this.selection.taskIds
      .filter((taskId) => this.taskStates.get(taskId) === state)
      .sort(byNumber);
  }

  private updateTask(taskId: number) {
    for (const uuid of this.singleUuidsByTask.get(taskId) ?? []) {
      this.updateSingleItem(uuid, taskId);
    }
    for (const uuid of this.multiUuidsByTask.get(taskId) ?? []) {
      this.updateMultiLine(uuid, taskId);
    }
  }

  private resolveLoadedItem(uuid: string, taskId: number): PingOverviewItem {
    const item = this.itemsByTask.get(taskId)?.get(uuid);
    const assignedClients = this.assignedClientsByTask.get(taskId);
    if (assignedClients && !assignedClients.has(uuid)) {
      return { ...assignedEmptyPing(uuid, "ready"), isAssigned: false };
    }
    return item ? { ...item, loadState: "ready" } : assignedEmptyPing(uuid, "ready");
  }

  private updateSingleItem(uuid: string, taskId: number) {
    const current = this.singleItems.get(uuid);
    const state = this.taskStates.get(taskId);
    const next =
      state === "ready"
        ? this.resolveLoadedItem(uuid, taskId)
        : current && { ...current, loadState: state };
    if (next && !equalPingItem(current, next)) {
      this.singleItems.set(uuid, next);
      this.changedUuids.add(uuid);
    }
  }

  private updateMultiLine(uuid: string, taskId: number) {
    const lines = this.multiLines.get(uuid) ?? [];
    const index = lines.findIndex((line) => line.taskId === taskId);
    const current = lines[index];
    if (!current) {
      return;
    }
    const state = this.taskStates.get(taskId);
    const next: HomepagePingLine =
      state === "ready"
        ? {
            taskId,
            taskName: this.taskNames.get(taskId) ?? current.taskName,
            ...this.resolveLoadedItem(uuid, taskId),
          }
        : { ...current, loadState: state };
    if (!equalPingLine(current, next)) {
      this.multiLines.set(
        uuid,
        lines.map((line, position) => (position === index ? next : line)),
      );
      this.changedUuids.add(uuid);
    }
  }
}
