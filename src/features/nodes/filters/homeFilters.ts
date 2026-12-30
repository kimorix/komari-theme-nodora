import { parseTags } from "@/utils/format";
import { getDisplayRegionCode } from "@/utils/geo";
import {
  getHomeGroupLabel,
  HOME_ALL_GROUP,
  HOME_ALL_REGION,
} from "@/features/nodes/model/homeNodes";
import type { NodeHealth } from "@/features/nodes/model/nodeHealth";

/** 按巡检状态筛选；all 不限。 */
export type HomeStatusFilter = "all" | "ok" | "alert" | "offline";

/** 首页筛选状态:分组 / 地区 / 搜索词 / 巡检状态。全部写进 URL 查询参数,刷新、返回都能恢复。 */
export interface HomeFilterState {
  group: string;
  region: string;
  query: string;
  status: HomeStatusFilter;
}

const HOME_FILTER_PARAM_KEYS = {
  group: "group",
  region: "region",
  query: "q",
  status: "status",
  /** 旧链接里的“只看离线”（offline=1），读取时当作 status=offline。 */
  legacyOffline: "offline",
} as const;

function parseStatus(params: URLSearchParams): HomeStatusFilter {
  const status = params.get(HOME_FILTER_PARAM_KEYS.status);
  if (status === "ok" || status === "alert" || status === "offline") {
    return status;
  }
  const offline = params.get(HOME_FILTER_PARAM_KEYS.legacyOffline);
  return offline === "1" || offline === "true" ? "offline" : "all";
}

/** 搜索词上限:URL 与匹配都不需要更长的输入,也避免粘贴超长文本拖慢每次渲染。 */
export const HOME_SEARCH_MAX_LENGTH = 64;

export function parseHomeFilterParams(params: URLSearchParams): HomeFilterState {
  const group = params.get(HOME_FILTER_PARAM_KEYS.group)?.trim();
  const region = params.get(HOME_FILTER_PARAM_KEYS.region)?.trim().toUpperCase();
  const query = params.get(HOME_FILTER_PARAM_KEYS.query) ?? "";
  return {
    group: group || HOME_ALL_GROUP,
    region: region || HOME_ALL_REGION,
    query: query.slice(0, HOME_SEARCH_MAX_LENGTH),
    status: parseStatus(params),
  };
}

/**
 * 把筛选状态合并进已有查询参数:只改动 group/region/q/status（及旧的 offline）,
 * 其它参数(?view=theme-manage、?mock=1 等)原样保留,顺序也不动。默认值不写入 URL。
 */
export function applyHomeFilterParams(
  params: URLSearchParams,
  state: HomeFilterState,
): URLSearchParams {
  const next = new URLSearchParams(params);
  const set = (key: string, value: string | null) => {
    if (value) {
      next.set(key, value);
    } else {
      next.delete(key);
    }
  };
  set(HOME_FILTER_PARAM_KEYS.group, state.group === HOME_ALL_GROUP ? null : state.group);
  set(HOME_FILTER_PARAM_KEYS.region, state.region === HOME_ALL_REGION ? null : state.region);
  set(HOME_FILTER_PARAM_KEYS.query, state.query.trim() ? state.query : null);
  set(HOME_FILTER_PARAM_KEYS.status, state.status === "all" ? null : state.status);
  set(HOME_FILTER_PARAM_KEYS.legacyOffline, null);
  return next;
}

/** 搜索用的节点字段:名称/标签来自完整 meta,分组/地区来自摘要。 */
export interface HomeSearchSource {
  name?: string | null;
  tags?: string | null;
  group?: string | null;
  region?: string | null;
}

type HomeSearchField = "name" | "tag" | "region" | "group";

function normalizeSearchText(value: string): string {
  return value.normalize("NFKC").toLowerCase().trim();
}

/** 按空白拆成多个关键词,全部命中才算匹配(AND),大小写/全半角不敏感。 */
export function tokenizeHomeSearch(query: string): string[] {
  return normalizeSearchText(query.slice(0, HOME_SEARCH_MAX_LENGTH))
    .split(/\s+/)
    .filter(Boolean);
}

type DisplayNames = { of(code: string): string | undefined };
const regionNameCache = new Map<string, string[]>();
let displayNames: DisplayNames[] | null = null;

function getRegionDisplayNames(): DisplayNames[] {
  if (displayNames) {
    return displayNames;
  }
  displayNames = [];
  try {
    for (const locale of ["zh-CN", "zh-TW", "en"]) {
      displayNames.push(new Intl.DisplayNames([locale], { type: "region" }));
    }
  } catch {
    // 老浏览器没有 Intl.DisplayNames:只按代码与原始地区文本匹配。
  }
  return displayNames;
}

/** 地区代码的中英文名称(JP → 日本 / Japan),让 "日本"、"japan" 都能搜到。 */
function getRegionSearchNames(code: string): string[] {
  const cached = regionNameCache.get(code);
  if (cached) {
    return cached;
  }
  const names = new Set<string>();
  if (code !== "UN" && code !== "EU") {
    for (const formatter of getRegionDisplayNames()) {
      try {
        const name = formatter.of(code);
        if (name && name !== code) {
          names.add(normalizeSearchText(name));
        }
      } catch {
        // 非 ISO 代码直接跳过。
      }
    }
  }
  if (code === "EU") {
    names.add("欧洲").add("europe");
  }
  const result = [...names];
  regionNameCache.set(code, result);
  return result;
}

interface HomeSearchIndexEntry {
  name: string;
  tags: string[];
  group: string;
  region: string[];
}

export function buildHomeSearchEntry(source: HomeSearchSource): HomeSearchIndexEntry {
  const code = getDisplayRegionCode(source.region);
  const region = new Set<string>([normalizeSearchText(code)]);
  const rawRegion = normalizeSearchText(String(source.region ?? ""));
  if (rawRegion) {
    region.add(rawRegion);
  }
  for (const name of getRegionSearchNames(code)) {
    region.add(name);
  }
  return {
    name: normalizeSearchText(String(source.name ?? "")),
    tags: parseTags(source.tags ?? "").map((tag) => normalizeSearchText(tag.label)),
    group: normalizeSearchText(getHomeGroupLabel(String(source.group ?? ""))),
    region: [...region],
  };
}

/**
 * 每个关键词至少命中一个字段才算匹配;返回命中的字段集合,不匹配返回 null。
 * 地区代码只做前缀匹配("j" 不会命中所有含 j 的代码),名称/标签/分组做子串匹配。
 */
export function matchHomeSearch(
  entry: HomeSearchIndexEntry,
  tokens: readonly string[],
): Set<HomeSearchField> | null {
  const fields = new Set<HomeSearchField>();
  for (const token of tokens) {
    let hit = false;
    if (entry.name.includes(token)) {
      fields.add("name");
      hit = true;
    }
    if (entry.tags.some((tag) => tag.includes(token))) {
      fields.add("tag");
      hit = true;
    }
    if (entry.group.includes(token)) {
      fields.add("group");
      hit = true;
    }
    if (entry.region.some((value) => (value.length <= 2 ? value.startsWith(token) : value.includes(token)))) {
      fields.add("region");
      hit = true;
    }
    if (!hit) {
      return null;
    }
  }
  return fields;
}

interface HomeFilterNode {
  uuid: string;
  group: string;
  region: string;
}

/** 预先为每个节点构建搜索索引,名称/标签取自 meta(摘要不含名称),分组/地区取自摘要。 */
export function buildHomeSearchIndex(
  nodes: ReadonlyArray<Pick<HomeFilterNode, "uuid" | "group" | "region">>,
  sources?: ReadonlyMap<string, HomeSearchSource>,
): Map<string, HomeSearchIndexEntry> {
  const index = new Map<string, HomeSearchIndexEntry>();
  for (const node of nodes) {
    const source = sources?.get(node.uuid);
    index.set(node.uuid, buildHomeSearchEntry({ ...source, group: node.group, region: node.region }));
  }
  return index;
}

/**
 * 首页筛选的纯函数:分组 → 地区 → 巡检状态 → 搜索,保持输入顺序。
 * `searchIndex` 缺某个节点时现场按分组/地区构建,不会因为 meta 未到而整批过滤掉。
 */
export function filterHomeNodes<T extends HomeFilterNode>(
  nodes: readonly T[],
  state: HomeFilterState,
  searchIndex?: ReadonlyMap<string, HomeSearchIndexEntry>,
  health?: ReadonlyMap<string, NodeHealth>,
): T[] {
  const tokens = tokenizeHomeSearch(state.query);
  return nodes.filter((node) => {
    if (state.group !== HOME_ALL_GROUP && getHomeGroupLabel(node.group) !== state.group) {
      return false;
    }
    if (state.region !== HOME_ALL_REGION && getDisplayRegionCode(node.region) !== state.region) {
      return false;
    }
    if (state.status !== "all" && health?.get(node.uuid) !== state.status) {
      return false;
    }
    if (tokens.length === 0) {
      return true;
    }
    const entry =
      searchIndex?.get(node.uuid) ?? buildHomeSearchEntry({ group: node.group, region: node.region });
    return matchHomeSearch(entry, tokens) !== null;
  });
}
