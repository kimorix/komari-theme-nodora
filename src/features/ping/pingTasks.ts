export type HomepagePingTaskBindings = Record<string, string[]>;
export type HomepageMultiPingNodeTaskIds = Record<string, number[]>;
/**
 * 每台服务器三网线路的自定义显示名,按槽位与任务一一对应。
 * 空字符串表示该槽位不改名、继续显示 Ping 任务名;三个全空的条目不入库,
 * 这样“只改其中一两条名字”不用把另外几条也填一遍。
 */
export type HomepageMultiPingNodeLabels = Record<string, string[]>;
export const HOMEPAGE_MULTI_PING_TASK_COUNT = 3;

const invertedBindingsCache = new WeakMap<HomepagePingTaskBindings, Map<string, number>>();

function parseTaskId(taskId: string) {
  if (!/^\d+$/.test(taskId)) {
    return null;
  }
  const parsed = Number(taskId);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export function normalizeHomepageMultiPingTaskIds(value: unknown): number[] {
  if (!Array.isArray(value)) {
    return [];
  }

  const normalized: number[] = [];
  for (const raw of value) {
    const taskId =
      typeof raw === "number" && Number.isSafeInteger(raw) && raw > 0
        ? raw
        : typeof raw === "string"
          ? parseTaskId(raw)
          : null;
    if (taskId == null || normalized.includes(taskId)) {
      continue;
    }
    normalized.push(taskId);
    if (normalized.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
      break;
    }
  }
  return normalized;
}

/**
 * uuid 键记录的归一化条目：非对象返回空数组，否则按去空白后的键排序，
 * 保证归一化结果的键顺序稳定。归一化三处（本文件两处 + carrierRoutes 一处）共用。
 */
export function sortedRecordEntries(value: unknown): Array<[string, unknown]> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [];
  }
  return Object.entries(value).sort(([left], [right]) =>
    left.trim().localeCompare(right.trim()),
  );
}

export function normalizeHomepageMultiPingNodeTaskIds(
  value: unknown,
): HomepageMultiPingNodeTaskIds {
  const normalized: HomepageMultiPingNodeTaskIds = {};
  const entries = sortedRecordEntries(value);
  for (const [rawUuid, rawTaskIds] of entries) {
    const uuid = rawUuid.trim();
    const taskIds = normalizeHomepageMultiPingTaskIds(rawTaskIds);
    // 逐台覆盖必须是完整的三项才有效:不足三项无法按电信/联通/移动三槽位一一对应,
    // 混着全局任务补位反而会让卡片上三条延迟的运营商归属错乱,所以整条丢弃、回落
    // 全局任务;被丢弃的 uuid 可用 findIncompleteHomepageMultiPingNodeTaskIds 查到,
    // 管理页与调用方不要把它当成“已配置逐台任务”。
    if (!uuid || taskIds.length !== HOMEPAGE_MULTI_PING_TASK_COUNT) {
      continue;
    }
    normalized[uuid] = taskIds;
  }
  return normalized;
}

/**
 * 找出 normalizeHomepageMultiPingNodeTaskIds 会丢弃的逐台覆盖 uuid:原始值是非空
 * 数组、但归一化后不足三项(缺项、重复去重后不足、含非法 id)。调用方可用它向管理
 * 员提示“这几台的逐台覆盖不完整、已回落全局任务”,而不是静默丢掉。
 */
export function findIncompleteHomepageMultiPingNodeTaskIds(
  value: unknown,
): string[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return [];
  }

  const incomplete: string[] = [];
  for (const [rawUuid, rawTaskIds] of Object.entries(value)) {
    const uuid = rawUuid.trim();
    if (!uuid || !Array.isArray(rawTaskIds) || rawTaskIds.length === 0) {
      continue;
    }
    if (
      normalizeHomepageMultiPingTaskIds(rawTaskIds).length !==
      HOMEPAGE_MULTI_PING_TASK_COUNT
    ) {
      incomplete.push(uuid);
    }
  }
  return incomplete.sort((left, right) => left.localeCompare(right));
}

export function normalizeHomepageMultiPingNodeLabels(
  value: unknown,
): HomepageMultiPingNodeLabels {
  const normalized: HomepageMultiPingNodeLabels = {};
  const entries = sortedRecordEntries(value);
  for (const [rawUuid, rawLabels] of entries) {
    const uuid = rawUuid.trim();
    if (!uuid || !Array.isArray(rawLabels)) {
      continue;
    }
    const labels = Array.from(
      { length: HOMEPAGE_MULTI_PING_TASK_COUNT },
      (_, slot) => {
        const raw = rawLabels[slot];
        return typeof raw === "string" ? raw.trim() : "";
      },
    );
    if (labels.every((label) => label === "")) {
      continue;
    }
    normalized[uuid] = labels;
  }
  return normalized;
}

/**
 * 三网某槽位的显示名:该服务器配了自定义名就用它,没配(或该槽位留空)
 * 就回落到 Ping 任务名。调用方只传回落名,不用自己判断空字符串。
 */
export function resolveHomepageMultiPingNodeLabel(
  clientUuid: string,
  slot: number,
  nodeLabels: HomepageMultiPingNodeLabels = {},
  fallback: string,
): string {
  const label = nodeLabels[clientUuid]?.[slot]?.trim();
  return label ? label : fallback;
}

export function resolveHomepageMultiPingTaskIds(
  clientUuid: string,
  globalTaskIds: number[],
  nodeTaskIds: HomepageMultiPingNodeTaskIds = {},
): number[] {
  return resolveHomepageMultiPingTaskSource(clientUuid, globalTaskIds, nodeTaskIds)
    .taskIds;
}

/**
 * 三网任务的来源:逐台覆盖("node")、继承全局任务("global")、两者都没有("none")。
 * 任务 id 解析（resolveHomepageMultiPingTaskIds）与来源判定共用同一份逻辑；
 * 来源字段目前仅供测试与排障使用，卡片不再据此标注。
 */
type HomepageMultiPingTaskSource = "node" | "global" | "none";

export function resolveHomepageMultiPingTaskSource(
  clientUuid: string,
  globalTaskIds: number[],
  nodeTaskIds: HomepageMultiPingNodeTaskIds = {},
): {
  taskIds: number[];
  source: HomepageMultiPingTaskSource;
  hasNodeOverride: boolean;
} {
  const overrideTaskIds = normalizeHomepageMultiPingTaskIds(nodeTaskIds[clientUuid]);
  const hasNodeOverride =
    overrideTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  if (hasNodeOverride) {
    return { taskIds: overrideTaskIds, source: "node", hasNodeOverride };
  }

  const normalizedGlobalTaskIds = normalizeHomepageMultiPingTaskIds(globalTaskIds);
  if (normalizedGlobalTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
    return { taskIds: normalizedGlobalTaskIds, source: "global", hasNodeOverride };
  }
  return { taskIds: [], source: "none", hasNodeOverride };
}

/** 三网三槽位对应的运营商:电信 / 联通 / 移动,与卡片槽位顺序一致。 */
type MultiPingCarrier = "ct" | "cu" | "cm";

const CARRIER_NAME_PATTERNS: ReadonlyArray<{
  carrier: MultiPingCarrier;
  pattern: RegExp;
}> = [
  { carrier: "ct", pattern: /电信|telecom|chinatelecom/ },
  { carrier: "cu", pattern: /联通|unicom|chinaunicom/ },
  { carrier: "cm", pattern: /移动|mobile|cmcc|chinamobile/ },
];

// 线路代号只在任务名里认,不在目标里认:目标常是 IP/域名,"163" 这类数字串在 IP 里
// 太容易误命中;任务名写线路代号才是管理员有意的标注。
const CARRIER_LINE_PATTERNS: ReadonlyArray<{
  carrier: MultiPingCarrier;
  pattern: RegExp;
}> = [
  { carrier: "ct", pattern: /cn2|as4134|as4809|(?<![0-9])163(?![0-9])/ },
  { carrier: "cu", pattern: /9929|4837|10099|cuii/ },
  { carrier: "cm", pattern: /cmin2|cmnet|as9808|as58807|(?<![a-z])cmi(?![a-z0-9])/ },
];

/**
 * 从一个 Ping 任务的名字/目标识别它属于哪个运营商;认不出来返回 null。
 * 只认运营商名(中英文)与线路代号,不猜 weight/id 顺序:顺序与运营商无关。
 */
export function detectPingTaskCarrier(task: {
  name?: string;
  target?: string;
}): MultiPingCarrier | null {
  const name = (task.name ?? "").toLowerCase();
  const target = (task.target ?? "").toLowerCase();
  for (const { carrier, pattern } of CARRIER_NAME_PATTERNS) {
    if (pattern.test(name) || pattern.test(target)) {
      return carrier;
    }
  }
  for (const { carrier, pattern } of CARRIER_LINE_PATTERNS) {
    if (pattern.test(name)) {
      return carrier;
    }
  }
  return null;
}

/**
 * 在已排序的任务里按电信 / 联通 / 移动顺序各取第一条能识别的任务,返回三项任务 id;
 * 任一运营商没有可识别的任务就返回 null——调用方此时不要自动填充,留空请管理员手动选。
 * 不直接取前三项:前三项不是三网任务时会被静默绑成三网线路。
 */
export function matchCarrierPingTasks(
  tasks: Array<{ id: number; name?: string; target?: string }>,
): number[] | null {
  const matched: Partial<Record<MultiPingCarrier, number>> = {};
  for (const task of tasks) {
    const carrier = detectPingTaskCarrier(task);
    if (carrier == null || matched[carrier] != null) {
      continue;
    }
    matched[carrier] = task.id;
    if (matched.ct != null && matched.cu != null && matched.cm != null) {
      break;
    }
  }
  return matched.ct != null && matched.cu != null && matched.cm != null
    ? [matched.ct, matched.cu, matched.cm]
    : null;
}

export function createHomepageMultiPingTaskOverride(
  currentTaskIds: number[] | undefined,
  globalTaskIds: number[],
  availableTaskIds: number[],
): number[] | null {
  if (currentTaskIds) {
    return null;
  }

  const available = new Set(
    availableTaskIds.filter(
      (taskId) => Number.isSafeInteger(taskId) && taskId > 0,
    ),
  );
  const nextTaskIds = normalizeHomepageMultiPingTaskIds([
    ...globalTaskIds.filter((taskId) => available.has(taskId)),
    ...available,
  ]);
  return nextTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT
    ? nextTaskIds
    : null;
}

export function normalizeHomepagePingTaskBindings(
  value: unknown,
): HomepagePingTaskBindings {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  const normalized: HomepagePingTaskBindings = {};
  for (const [taskId, clients] of Object.entries(value)) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null || !Array.isArray(clients)) {
      continue;
    }

    const uniqueClients = Array.from(
      new Set(
        clients
          .map((client) => (typeof client === "string" ? client.trim() : ""))
          .filter(Boolean),
      ),
    );
    if (uniqueClients.length === 0) {
      continue;
    }

    const normalizedTaskId = String(numericTaskId);
    normalized[normalizedTaskId] = Array.from(
      new Set([...(normalized[normalizedTaskId] ?? []), ...uniqueClients]),
    );
  }

  return normalized;
}

export function invertHomepagePingTaskBindings(
  bindings: HomepagePingTaskBindings,
): Map<string, number> {
  const cached = invertedBindingsCache.get(bindings);
  if (cached) {
    return cached;
  }

  const selectedTaskByClient = new Map<string, number>();
  const entries = Object.entries(normalizeHomepagePingTaskBindings(bindings)).sort(
    ([left], [right]) => Number(left) - Number(right),
  );

  for (const [taskId, clients] of entries) {
    const numericTaskId = parseTaskId(taskId);
    if (numericTaskId == null) {
      continue;
    }
    for (const client of clients) {
      if (!selectedTaskByClient.has(client)) {
        selectedTaskByClient.set(client, numericTaskId);
      }
    }
  }

  invertedBindingsCache.set(bindings, selectedTaskByClient);
  return selectedTaskByClient;
}

export function hasHomepagePingTaskBinding(
  clientUuid: string,
  bindings: HomepagePingTaskBindings,
): boolean {
  return Boolean(clientUuid) && invertHomepagePingTaskBindings(bindings).has(clientUuid);
}

export function resolveHomepagePingSelections(
  clientUuids: string[],
  bindings: HomepagePingTaskBindings,
  multiTaskIds: number[] = [],
  nodeMultiTaskIds: HomepageMultiPingNodeTaskIds = {},
) {
  const singleTaskByClient = invertHomepagePingTaskBindings(bindings);
  const singleTaskIdsByClient = new Map<string, number[]>();
  const multiTaskIdsByClient = new Map<string, number[]>();

  for (const uuid of clientUuids) {
    if (!uuid) {
      continue;
    }
    const selectedTaskIds = resolveHomepageMultiPingTaskIds(
      uuid,
      multiTaskIds,
      nodeMultiTaskIds,
    );
    if (selectedTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
      multiTaskIdsByClient.set(uuid, selectedTaskIds);
      continue;
    }
    const singleTaskId = singleTaskByClient.get(uuid);
    if (singleTaskId != null) {
      singleTaskIdsByClient.set(uuid, [singleTaskId]);
    }
  }

  const requestedTaskIdsByClient = new Map([
    ...singleTaskIdsByClient,
    ...multiTaskIdsByClient,
  ]);

  return {
    singleTaskIdsByClient,
    multiTaskIdsByClient,
    requestedTaskIdsByClient,
  };
}
