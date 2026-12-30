import type { HomeNodeSummary } from "@/services/websocket/wsStore";
import { getDisplayRegionCode, normalizeRegionCode } from "@/utils/geo";

export const HOME_ALL_GROUP = "__all__";
export const HOME_ALL_REGION = "__all__";

export interface HomeRegionOption {
  /** 展示地区代码(如 "US"),同时用作国旗输入与筛选键;无法识别的地区归入 "UN"。 */
  code: string;
  count: number;
}

// 默认地区排序：美国（US）最前，其余按节点数量降序、代码升序。
// 数量多的地区排前面，数量相同时按代码字母顺序。
function compareDefaultRegionOptions(a: HomeRegionOption, b: HomeRegionOption): number {
  if (a.code === "US" && b.code !== "US") {
    return -1;
  }
  if (b.code === "US" && a.code !== "US") {
    return 1;
  }
  return b.count - a.count || a.code.localeCompare(b.code);
}

/**
 * 按展示地区代码聚合节点数,默认排序：美国（US）最前，其余按数量降序、代码升序。
 * 已配置的地区优先按 order 排列，未配置的地区沿用默认规则追加。
 */
export function getHomeRegionOptions(
  nodes: ReadonlyArray<Pick<HomeNodeSummary, "region">>,
  order: readonly string[] = [],
): HomeRegionOption[] {
  const ranks = new Map(normalizeHomeRegionOrder(order).map((code, index) => [code, index]));
  const counts = new Map<string, number>();
  for (const node of nodes) {
    const code = getDisplayRegionCode(node.region);
    counts.set(code, (counts.get(code) ?? 0) + 1);
  }
  return Array.from(counts, ([code, count]) => ({ code, count })).sort(
    (a, b) =>
      (ranks.get(a.code) ?? ranks.size) - (ranks.get(b.code) ?? ranks.size) ||
      compareDefaultRegionOptions(a, b),
  );
}

/** 只保存有效地区代码，未知地区 UN 也可排序；忽略无效值并保留首次出现的顺序。 */
export function normalizeHomeRegionOrder(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const codes = value.flatMap((item) => {
    if (typeof item !== "string") {
      return [];
    }
    const normalized = normalizeRegionCode(item);
    return normalized ? [normalized] : [];
  });
  return [...new Set(codes)];
}

export function getHomeGroupLabel(group: string) {
  return group.trim();
}

/** 对一组原始 group 值做 trim、去空、去重,保留首次出现的顺序。 */
function dedupeGroupLabels(groups: Iterable<string | null | undefined>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const raw of groups) {
    const label = getHomeGroupLabel(String(raw ?? ""));
    if (!label || seen.has(label)) {
      continue;
    }
    seen.add(label);
    result.push(label);
  }

  return result;
}

export function getHomeGroupOptions(nodes: ReadonlyArray<Pick<HomeNodeSummary, "group">>) {
  return dedupeGroupLabels(nodes.map((node) => node.group));
}

/** 规范化存下来的 group 排序:trim、去空、去重(首次出现的优先)。 */
export function normalizeHomeGroupOrder(value: unknown): string[] {
  return Array.isArray(value) ? dedupeGroupLabels(value as Array<string | null | undefined>) : [];
}

/** 保留缺席项的位置，用编辑后的可见顺序替换其余项，并追加新项。 */
export function mergeHomeOptionOrder(
  order: readonly string[],
  visibleOrder: readonly string[],
): string[] {
  const available = new Set(visibleOrder);
  const reordered = [...available];
  let index = 0;
  const merged = Array.from(new Set(order), (item) =>
    available.has(item) ? reordered[index++] : item,
  );
  return [...merged, ...reordered.slice(index)];
}

/**
 * 按用户配置的 `order` 给 `groups` 排序:仍存在的已配置 group 排在前面(按配置顺序),其余 group
 * 保持原本首次出现的顺序。没设排序时原样返回 `groups`。
 */
export function sortHomeGroupOptions(groups: string[], order: string[]): string[] {
  if (order.length === 0) {
    return groups;
  }

  const available = new Set(groups);
  const seen = new Set<string>();
  const result: string[] = [];

  for (const group of order) {
    if (available.has(group) && !seen.has(group)) {
      seen.add(group);
      result.push(group);
    }
  }
  for (const group of groups) {
    if (!seen.has(group)) {
      seen.add(group);
      result.push(group);
    }
  }

  return result;
}
