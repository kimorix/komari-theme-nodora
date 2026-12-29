import { useMemo } from "react";
import {
  createHomepageMultiPingTaskOverride,
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
} from "@/features/ping/pingTasks";
import { OUTBOUND_SLOT_OFFSET, type MultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import type { AdminClient, PingTask } from "@/types/komari";

// 按服务器配置三网探测点 / 线路：数据与改写规则，界面在同目录各组件。

export type NodeFilter = "all" | "custom" | "default";

const EMPTY_TASK_IDS: number[] = [];

/** 三份按服务器保存的草稿；归一化与落库由管理页负责。 */
export interface NodeConfigDrafts {
  globalTaskIds: number[];
  nodeTaskIds: HomepageMultiPingNodeTaskIds;
  nodeLabels: HomepageMultiPingNodeLabels;
  nodeRoutes: MultiPingNodeRoutes;
  onChange: (next: HomepageMultiPingNodeTaskIds) => void;
  onLabelsChange: (next: HomepageMultiPingNodeLabels) => void;
  onRoutesChange: (next: MultiPingNodeRoutes) => void;
}

export interface TaskDirectory {
  tasks: PingTask[];
  has: (taskId: number) => boolean;
  /** 任务名；后台已删掉的任务显示编号。 */
  label: (taskId: number) => string;
  /** 后台是否把这台服务器绑定到了该任务。 */
  supports: (taskId: number, clientUuid: string) => boolean;
}

export function useTaskDirectory(tasks: PingTask[]): TaskDirectory {
  return useMemo(() => {
    const names = new Map(tasks.map((task) => [task.id, task.name]));
    const clients = new Map(tasks.map((task) => [task.id, new Set(task.clients)]));
    return {
      tasks,
      has: (taskId) => names.has(taskId),
      label: (taskId) => names.get(taskId) || `任务 #${taskId}`,
      supports: (taskId, clientUuid) => clients.get(taskId)?.has(clientUuid) === true,
    };
  }, [tasks]);
}

export type InvalidTaskLookup = (clientUuid: string) => number[];

/** 每台服务器实际生效、但后台没绑定的探测点。 */
export function useInvalidTasks(
  clients: AdminClient[],
  { globalTaskIds, nodeTaskIds }: Pick<NodeConfigDrafts, "globalTaskIds" | "nodeTaskIds">,
  directory: TaskDirectory,
) {
  return useMemo(() => {
    const invalidByClient = new Map<string, number[]>();
    for (const { uuid } of clients) {
      const invalidIds = (nodeTaskIds[uuid] ?? globalTaskIds).filter(
        (taskId) => !directory.supports(taskId, uuid),
      );
      if (invalidIds.length > 0) {
        invalidByClient.set(uuid, invalidIds);
      }
    }
    return {
      count: invalidByClient.size,
      lookup: ((uuid) => invalidByClient.get(uuid) ?? EMPTY_TASK_IDS) as InvalidTaskLookup,
    };
  }, [clients, directory, globalTaskIds, nodeTaskIds]);
}

function trimmedGroup(client: AdminClient) {
  return String(client.group || "").trim();
}

export function listClientGroups(clients: AdminClient[]): string[] {
  return [...new Set(clients.map(trimmedGroup).filter(Boolean))].sort((left, right) =>
    left.localeCompare(right),
  );
}

export interface NodeListQuery {
  search: string;
  group: string;
  filter: NodeFilter;
}

export function filterClients(
  clients: AdminClient[],
  { search, group, filter }: NodeListQuery,
  nodeTaskIds: HomepageMultiPingNodeTaskIds,
): AdminClient[] {
  const keyword = search.trim().toLowerCase();
  return clients.filter((client) => {
    if (filter !== "all" && Boolean(nodeTaskIds[client.uuid]) !== (filter === "custom")) {
      return false;
    }
    if (group && trimmedGroup(client) !== group) {
      return false;
    }
    return [client.name, client.uuid, client.group, client.region].some((value) =>
      String(value || "").toLowerCase().includes(keyword),
    );
  });
}

function replaceSlot<T>(items: readonly T[], slot: number, value: T): T[] {
  return items.map((item, index) => (index === slot ? value : item));
}

/** 换掉某条线的探测点；新任务已在别的线上时两条对调，不会出现重复。 */
export function swapTask(taskIds: number[], slot: number, nextTaskId: number): number[] {
  const previousTaskId = taskIds[slot];
  const occupiedSlot = taskIds.indexOf(nextTaskId);
  const next = replaceSlot(taskIds, slot, nextTaskId);
  return occupiedSlot >= 0 && occupiedSlot !== slot && previousTaskId != null
    ? replaceSlot(next, occupiedSlot, previousTaskId)
    : next;
}

/** 针对一台服务器的改写动作。 */
export function createNodeConfigActions(
  uuid: string,
  drafts: NodeConfigDrafts,
  tasks: PingTask[],
) {
  const { globalTaskIds, nodeTaskIds, nodeLabels, nodeRoutes } = drafts;
  const taskIds = nodeTaskIds[uuid];
  return {
    enableOverride() {
      const nextTaskIds = createHomepageMultiPingTaskOverride(
        taskIds,
        globalTaskIds,
        tasks.map((task) => task.id),
      );
      if (nextTaskIds) {
        drafts.onChange({ ...nodeTaskIds, [uuid]: nextTaskIds });
      }
    },
    clearOverride() {
      if (taskIds) {
        const next = { ...nodeTaskIds };
        delete next[uuid];
        drafts.onChange(next);
      }
    },
    patchTask(slot: number, nextTaskId: number) {
      if (taskIds) {
        drafts.onChange({ ...nodeTaskIds, [uuid]: swapTask(taskIds, slot, nextTaskId) });
      }
    },
    // 显示名与探测点分开记：只改名、不换任务也可以；全留空时由管理页归一化丢掉该条。
    patchLabel(slot: number, value: string) {
      const labels = nodeLabels[uuid] ?? ["", "", ""];
      drafts.onLabelsChange({ ...nodeLabels, [uuid]: replaceSlot(labels, slot, value) });
    },
    // 路线按运营商、按方向单独生效：留空 = 自动识别；全留空时由管理页丢掉该条。
    patchRoute(slot: number, value: string) {
      // 六项：前三回程、后三去程；旧数据只有三项时补齐。
      const routes = Array.from(
        { length: OUTBOUND_SLOT_OFFSET * 2 },
        (_, index) => nodeRoutes[uuid]?.[index] ?? "",
      );
      drafts.onRoutesChange({ ...nodeRoutes, [uuid]: replaceSlot(routes, slot, value) });
    },
  };
}

export type NodeConfigActions = ReturnType<typeof createNodeConfigActions>;
