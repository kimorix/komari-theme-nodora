import { describe, expect, it } from "vitest";
import {
  applyHomeFilterParams,
  buildHomeSearchEntry,
  buildHomeSearchIndex,
  countOfflineNodes,
  filterHomeNodes,
  HOME_SEARCH_MAX_LENGTH,
  isHomeFilterActive,
  matchHomeSearch,
  parseHomeFilterParams,
  tokenizeHomeSearch,
  type HomeFilterState,
  type HomeSearchSource,
} from "@/utils/homeFilters";
import { HOME_ALL_GROUP, HOME_ALL_REGION } from "@/utils/homeNodes";

// 测试内默认值（与生产解析默认值同构，仅供本文件作夹具）。
const DEFAULT_HOME_FILTER_STATE: HomeFilterState = {
  group: HOME_ALL_GROUP,
  region: HOME_ALL_REGION,
  query: "",
  offlineOnly: false,
};

const nodes = [
  { uuid: "a", group: "生产", region: "JP", online: true },
  { uuid: "b", group: "生产", region: "🇸🇬", online: true },
  { uuid: "c", group: " 边缘 ", region: "HK", online: true },
  { uuid: "d", group: "备份", region: "AU", online: false },
  { uuid: "e", group: "边缘", region: "Tokyo JP", online: null },
];

const sources = new Map<string, HomeSearchSource>([
  ["a", { name: "Tokyo Edge", tags: "边缘;高带宽<green>" }],
  ["b", { name: "Singapore API", tags: "API;核心" }],
  ["c", { name: "Hong Kong Cache", tags: "token-cache;缓存" }],
  ["d", { name: "Sydney Backup", tags: "备份" }],
  ["e", { name: "relay-02", tags: "" }],
]);

const index = buildHomeSearchIndex(nodes, sources);
const search = (query: string, extra: Partial<typeof DEFAULT_HOME_FILTER_STATE> = {}) =>
  filterHomeNodes(nodes, { ...DEFAULT_HOME_FILTER_STATE, ...extra, query }, index).map((n) => n.uuid);

describe("home search matching", () => {
  it("matches names, tags and raw region text case-insensitively", () => {
    expect(search("tok")).toEqual(["a", "c", "e"]);
    expect(search("TOKYO")).toEqual(["a", "e"]);
    expect(search("缓存")).toEqual(["c"]);
    expect(search("api")).toEqual(["b"]);
  });

  it("strips tag color suffixes before matching", () => {
    expect(search("高带宽")).toEqual(["a"]);
    expect(search("green")).toEqual([]);
  });

  it("matches region codes by prefix and region names in zh/en", () => {
    expect(search("sg")).toEqual(["b"]);
    expect(search("jp")).toEqual(["a", "e"]);
    // 两位地区代码只做前缀匹配:"p" 不命中 "jp"。
    expect(matchHomeSearch({ name: "", tags: [], group: "", region: ["jp"] }, ["p"])).toBeNull();
    expect(matchHomeSearch({ name: "", tags: [], group: "", region: ["jp"] }, ["j"])).toEqual(new Set(["region"]));
    expect(search("日本")).toEqual(["a", "e"]);
    expect(search("singapore")).toEqual(["b"]);
    expect(search("澳大利亚")).toEqual(["d"]);
  });

  it("matches groups, trimming whitespace", () => {
    expect(search("边缘")).toEqual(["a", "c", "e"]);
    expect(search("备份")).toEqual(["d"]);
  });

  it("requires every whitespace-separated token to hit (AND) and ignores full-width case", () => {
    expect(search("tok edge")).toEqual(["a"]);
    expect(search("ＴＯＫ")).toEqual(["a", "c", "e"]);
    expect(search("  ")).toEqual(["a", "b", "c", "d", "e"]);
    expect(search("tok nothing")).toEqual([]);
  });

  it("reports which fields matched", () => {
    const entry = buildHomeSearchEntry({ name: "Tokyo Edge", tags: "边缘", group: "生产", region: "JP" });
    expect(matchHomeSearch(entry, tokenizeHomeSearch("tok"))).toEqual(new Set(["name"]));
    expect(matchHomeSearch(entry, tokenizeHomeSearch("jp 边缘"))).toEqual(new Set(["region", "tag"]));
    expect(matchHomeSearch(entry, tokenizeHomeSearch("zzz"))).toBeNull();
  });

  it("falls back to group/region when a node has no meta yet", () => {
    expect(filterHomeNodes(nodes, { ...DEFAULT_HOME_FILTER_STATE, query: "hk" })).toEqual([nodes[2]]);
  });
});

describe("home filter pipeline", () => {
  it("combines group, region, offline-only and search, preserving order", () => {
    expect(search("", { group: "生产" })).toEqual(["a", "b"]);
    expect(search("", { group: "边缘", region: "JP" })).toEqual(["e"]);
    expect(search("", { offlineOnly: true })).toEqual(["d"]);
    expect(search("tok", { group: "生产" })).toEqual(["a"]);
    expect(search("tok", { offlineOnly: true })).toEqual([]);
  });

  it("counts only explicitly offline nodes", () => {
    expect(countOfflineNodes(nodes)).toBe(1);
  });

  it("knows when any filter is active", () => {
    expect(isHomeFilterActive(DEFAULT_HOME_FILTER_STATE)).toBe(false);
    expect(isHomeFilterActive({ ...DEFAULT_HOME_FILTER_STATE, query: " " })).toBe(false);
    expect(isHomeFilterActive({ ...DEFAULT_HOME_FILTER_STATE, offlineOnly: true })).toBe(true);
  });
});

describe("home filter URL params", () => {
  it("parses group/region/q/offline with defaults", () => {
    expect(parseHomeFilterParams(new URLSearchParams(""))).toEqual(DEFAULT_HOME_FILTER_STATE);
    expect(
      parseHomeFilterParams(new URLSearchParams("group=生产&region=jp&q=tok&offline=1")),
    ).toEqual({ group: "生产", region: "JP", query: "tok", offlineOnly: true });
    expect(parseHomeFilterParams(new URLSearchParams("offline=0")).offlineOnly).toBe(false);
    expect(
      parseHomeFilterParams(new URLSearchParams(`q=${"x".repeat(200)}`)).query,
    ).toHaveLength(HOME_SEARCH_MAX_LENGTH);
  });

  it("only touches filter keys and keeps view/mock params", () => {
    const base = new URLSearchParams("mock=1&view=theme-manage&q=old");
    const next = applyHomeFilterParams(base, {
      group: "生产",
      region: "JP",
      query: "tok",
      offlineOnly: true,
    });
    expect(next.get("mock")).toBe("1");
    expect(next.get("view")).toBe("theme-manage");
    expect(next.get("group")).toBe("生产");
    expect(next.get("region")).toBe("JP");
    expect(next.get("q")).toBe("tok");
    expect(next.get("offline")).toBe("1");
    // 原对象不被修改
    expect(base.get("q")).toBe("old");
  });

  it("drops default values from the URL", () => {
    const next = applyHomeFilterParams(new URLSearchParams("mock=1&group=a&region=JP&q=x&offline=1"), {
      group: HOME_ALL_GROUP,
      region: HOME_ALL_REGION,
      query: "   ",
      offlineOnly: false,
    });
    expect(next.toString()).toBe("mock=1");
  });

  it("round-trips through the URL", () => {
    const state = { group: "边缘", region: "HK", query: "cache 缓存", offlineOnly: true };
    expect(parseHomeFilterParams(applyHomeFilterParams(new URLSearchParams(), state))).toEqual(state);
  });
});
