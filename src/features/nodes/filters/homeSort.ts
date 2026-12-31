import type { HomeNodeSummary } from "@/services/websocket/wsStore";

export interface HomeSortNode extends HomeNodeSummary {
  cumulative: { up: number; down: number };
}

// 首页临时排序；默认使用后端 weight，离线节点始终沉底。

export type HomeSortField = "default" | "name" | "price" | "speed" | "traffic" | "todayTraffic";
export type HomeSortDirection = "asc" | "desc";

// 两字的维度放前面(默认/名称/价格),再是四字的实时网速/累计流量/今日流量。
export const HOME_SORT_FIELDS: readonly HomeSortField[] = [
  "default",
  "name",
  "price",
  "speed",
  "traffic",
  "todayTraffic",
];

export const HOME_SORT_FIELD_LABELS: Record<HomeSortField, string> = {
  default: "默认",
  name: "名称",
  speed: "实时网速",
  traffic: "累计流量",
  price: "价格",
  todayTraffic: "今日流量",
};

// 每个维度的自然默认方向:文本升序(A→Z),数值降序(高的在前)。
export const HOME_SORT_NATURAL_DIRECTION: Record<HomeSortField, HomeSortDirection> = {
  default: "asc",
  name: "asc",
  speed: "desc",
  traffic: "desc",
  price: "desc",
  todayTraffic: "desc",
};

export function isHomeSortField(value: unknown): value is HomeSortField {
  return typeof value === "string" && (HOME_SORT_FIELDS as readonly string[]).includes(value);
}

export function isHomeSortDirection(value: unknown): value is HomeSortDirection {
  return value === "asc" || value === "desc";
}

// 速率排序使用 50/20 KB/s 进出滞回门，避免节点反复换位。
// 门限按用户实测取：各节点平时只有几 KB/s 到十几 KB/s，0.5/0.3 MB/s 的旧门限
// 一个节点都进不了 active，网速排序看着像没生效。
export const HOME_SPEED_ENTER_BPS = 50 * 1024;
export const HOME_SPEED_EXIT_BPS = 20 * 1024;
export const HOME_SPEED_SAMPLE_WINDOW = 3;
export const HOME_SPEED_RESORT_INTERVAL_MS = 5000;

export interface HomeSortContext {
  /** uuid → 展示名(摘要里没有 name,需由 allMeta 注入)。 */
  nameByUuid: Map<string, string>;
  /** uuid → 近 3 样本平均总速率(字节/秒),仅「实时网速」维度用。 */
  speedAvgByUuid: Map<string, number>;
  /** uuid → 月化价格(CNY),无价格为 null,仅「价格」维度用。 */
  priceByUuid: Map<string, number | null>;
  /** uuid → 今日上行+下行流量(字节),无今日采样数据为 null,仅「今日流量」维度用。 */
  todayTrafficByUuid: Map<string, number | null>;
  /** 通过滞回门、当前算「活跃」的节点集合,仅「实时网速」维度用。 */
  speedActive: Set<string>;
}

// 0=参与排序，1=无有效排序值，2=离线；后两段按 weight 排列。
function segmentOf(node: HomeSortNode, field: HomeSortField, ctx: HomeSortContext): 0 | 1 | 2 {
  if (node.online === false) {
    return 2;
  }
  if (field === "speed") {
    return ctx.speedActive.has(node.uuid) ? 0 : 1;
  }
  if (field === "price") {
    return ctx.priceByUuid.get(node.uuid) != null ? 0 : 1;
  }
  if (field === "todayTraffic") {
    return ctx.todayTrafficByUuid.get(node.uuid) != null ? 0 : 1;
  }
  return 0;
}

function primaryValue(
  node: HomeSortNode,
  field: HomeSortField,
  ctx: HomeSortContext,
): number | string {
  switch (field) {
    case "name":
      return ctx.nameByUuid.get(node.uuid) ?? node.uuid;
    case "speed":
      return ctx.speedAvgByUuid.get(node.uuid) ?? 0;
    case "traffic":
      return node.cumulative.up + node.cumulative.down;
    case "todayTraffic":
      return ctx.todayTrafficByUuid.get(node.uuid) ?? 0;
    case "price":
      return ctx.priceByUuid.get(node.uuid) ?? 0;
    case "default":
    default:
      return node.weight;
  }
}

/** 三段式稳定排序，实时速率状态由调用方注入。 */
export function sortHomeNodes(
  nodes: HomeSortNode[],
  field: HomeSortField,
  direction: HomeSortDirection,
  ctx: HomeSortContext,
): HomeSortNode[] {
  const factor = direction === "asc" ? 1 : -1;
  // 预计算比较键，避免 comparator 重复查 Map。
  return nodes
    .map((node) => ({
      node,
      segment: segmentOf(node, field, ctx),
      primary: primaryValue(node, field, ctx),
      weight: node.weight,
      uuid: node.uuid,
    }))
    .sort((a, b) => {
      if (a.segment !== b.segment) {
        return a.segment - b.segment;
      }

      if (a.segment === 0) {
        const cmp =
          typeof a.primary === "string" || typeof b.primary === "string"
            ? String(a.primary).localeCompare(String(b.primary), "zh-CN")
            : a.primary - b.primary;
        if (cmp !== 0) {
          return cmp * factor;
        }
      }

      // 兜底键不受方向影响，保持顺序稳定。
      if (a.weight !== b.weight) {
        return a.weight - b.weight;
      }
      return a.uuid.localeCompare(b.uuid);
    })
    .map((entry) => entry.node);
}

/** 恢复冻结顺序，同时让新离线节点立即沉底。 */
export function reconcileSpeedOrder(
  nodes: HomeSortNode[],
  frozenUuids: string[],
): HomeSortNode[] {
  const byUuid = new Map(nodes.map((node) => [node.uuid, node] as const));
  const online: HomeSortNode[] = [];
  const offline: HomeSortNode[] = [];
  const used = new Set<string>();
  const place = (node: HomeSortNode) => {
    (node.online === false ? offline : online).push(node);
    used.add(node.uuid);
  };
  for (const uuid of frozenUuids) {
    const node = byUuid.get(uuid);
    if (node) {
      place(node);
    }
  }
  for (const node of nodes) {
    if (!used.has(node.uuid)) {
      place(node);
    }
  }
  return [...online, ...offline];
}
