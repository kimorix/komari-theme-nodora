import { describe, expect, it } from "vitest";
import {
  applyBusiestHysteresis,
  formatBusiestLocationAge,
  mergeBusiestLocationsWithMeta,
  parseBusiestPayload,
  resolveBusiestEndpoint,
  sameBusiestLocationMap,
  sameUuidOrder,
  selectBusiestNodes,
  updateStableBusiest,
  type StableBusiestState,
} from "@/utils/busiest";

describe("parseBusiestPayload", () => {
  it("清洗标签，保留失败名单", () => {
    expect(
      parseBusiestPayload({ nodes: { a: [" 杭州电信 ", "", "上海联通", "多余"], b: [" "] }, failed: ["c"] }),
    ).toEqual({ nodes: { a: ["杭州电信", "上海联通"] }, failed: ["c"] });
  });

  it("旧版服务没有 failed 字段时当作没有失败", () => {
    expect(parseBusiestPayload({ nodes: {} })).toEqual({ nodes: {}, failed: [] });
  });

  it("结构不对返回 null", () => {
    expect(parseBusiestPayload({ nodes: { a: "杭州" } })).toBeNull();
    expect(parseBusiestPayload({ nodes: {}, failed: "c" })).toBeNull();
    expect(parseBusiestPayload(null)).toBeNull();
  });
});

describe("selectBusiestNodes", () => {
  it("ranks online nodes by up+down desc and takes top 3", () => {
    const ranked = selectBusiestNodes([
      { uuid: "a", online: true, netUp: 10, netDown: 20 },
      { uuid: "b", online: true, netUp: 100, netDown: 0 },
      { uuid: "c", online: true, netUp: 5, netDown: 5 },
      { uuid: "d", online: true, netUp: 1, netDown: 1 },
    ]);
    expect(ranked.map((entry) => entry.uuid)).toEqual(["b", "a", "c"]);
    expect(ranked.map((entry) => entry.rank)).toEqual([1, 2, 3]);
    expect(ranked[0].total).toBe(100);
  });

  it("excludes offline and unknown nodes", () => {
    const ranked = selectBusiestNodes([
      { uuid: "off", online: false, netUp: 999, netDown: 999 },
      { uuid: "unknown", online: null, netUp: 999, netDown: 999 },
      { uuid: "on", online: true, netUp: 1, netDown: 2 },
    ]);
    expect(ranked.map((entry) => entry.uuid)).toEqual(["on"]);
  });

  it("breaks ties by uuid for stable ranks", () => {
    const ranked = selectBusiestNodes([
      { uuid: "b", online: true, netUp: 10, netDown: 10 },
      { uuid: "a", online: true, netUp: 10, netDown: 10 },
    ]);
    expect(ranked.map((entry) => entry.uuid)).toEqual(["a", "b"]);
  });

  it("returns nothing without online nodes", () => {
    expect(selectBusiestNodes([])).toEqual([]);
    expect(
      selectBusiestNodes([{ uuid: "x", online: false, netUp: 1, netDown: 1 }]),
    ).toEqual([]);
  });
});

describe("sameUuidOrder", () => {
  it("matches only identical uuid lists in order", () => {
    expect(sameUuidOrder(["a", "b"], ["a", "b"])).toBe(true);
    expect(sameUuidOrder(["a", "b"], ["b", "a"])).toBe(false);
    expect(sameUuidOrder(["a"], ["a", "b"])).toBe(false);
    expect(sameUuidOrder([], [])).toBe(true);
  });
});

describe("updateStableBusiest", () => {
  const online = (uuids: string[]) => new Set(uuids);
  const initial: StableBusiestState = { displayed: [], pending: null };
  const ranked = (...pairs: Array<[string, number]>) =>
    pairs.map(([uuid, mean]) => ({ uuid, mean }));

  it("commits the first candidate immediately without waiting", () => {
    const next = updateStableBusiest(
      initial,
      ranked(["a", 100], ["b", 90], ["c", 80]),
      online(["a", "b", "c"]),
    );
    expect(next.displayed).toEqual(["a", "b", "c"]);
    expect(next.pending).toBeNull();
  });

  it("returns the same state when the candidate equals the displayed list", () => {
    const state: StableBusiestState = { displayed: ["a", "b"], pending: null };
    expect(
      updateStableBusiest(state, ranked(["a", 100], ["b", 90]), online(["a", "b"])),
    ).toBe(state);
  });

  it("commits a changed candidate only after 3 stable ticks", () => {
    const state: StableBusiestState = { displayed: ["a", "b"], pending: null };
    const all = online(["a", "b", "c"]);
    const changed = ranked(["c", 120], ["a", 100], ["b", 90]);
    const first = updateStableBusiest(state, changed, all);
    expect(first.displayed).toEqual(["a", "b"]);
    expect(first.pending).toEqual({ uuids: ["c", "a", "b"], ticks: 1 });
    const second = updateStableBusiest(first, changed, all);
    expect(second.displayed).toEqual(["a", "b"]);
    expect(second.pending).toEqual({ uuids: ["c", "a", "b"], ticks: 2 });
    const third = updateStableBusiest(second, changed, all);
    expect(third.displayed).toEqual(["c", "a", "b"]);
    expect(third.pending).toBeNull();
  });

  it("resets the pending candidate when it flickers before confirming", () => {
    const state: StableBusiestState = { displayed: ["a", "b", "c"], pending: null };
    const all = online(["a", "b", "c", "d"]);
    const first = updateStableBusiest(
      state,
      ranked(["c", 120], ["d", 110], ["a", 100], ["b", 90]),
      all,
    );
    expect(first.pending).toEqual({ uuids: ["c", "d", "a"], ticks: 1 });
    const flickered = updateStableBusiest(
      first,
      ranked(["a", 100], ["b", 90], ["c", 80], ["d", 10]),
      all,
    );
    expect(flickered.displayed).toEqual(["a", "b", "c"]);
    expect(flickered.pending).toBeNull();
  });

  it("drops offline nodes immediately without waiting for confirmation", () => {
    const state: StableBusiestState = {
      displayed: ["a", "b"],
      pending: { uuids: ["a", "c"], ticks: 2 },
    };
    const next = updateStableBusiest(
      state,
      ranked(["a", 100], ["c", 120]),
      online(["a", "c"]),
    );
    // b 立即下榜;挂起的候选作废重计(世界变了,候选要重新稳定 3 拍才上榜)。
    expect(next.displayed).toEqual(["a"]);
    expect(next.pending).toEqual({ uuids: ["c", "a"], ticks: 1 });
  });

  it("never commits a candidate containing an offline node", () => {
    const state: StableBusiestState = { displayed: ["a", "b"], pending: null };
    const all = online(["a", "b", "c"]);
    const changed = ranked(["c", 120], ["a", 100], ["b", 90]);
    let next = updateStableBusiest(state, changed, all);
    next = updateStableBusiest(next, changed, all);
    // c 在确认前下线:提交时只认在线节点,榜单里不会出现 c。
    const committed = updateStableBusiest(
      next,
      ranked(["a", 100], ["b", 90]),
      online(["a", "b"]),
    );
    expect(committed.displayed).toEqual(["a", "b"]);
  });

  it("returns the same state when nothing is displayed and nothing is online", () => {
    expect(updateStableBusiest(initial, [], online([]))).toBe(initial);
  });
});

describe("applyBusiestHysteresis", () => {
  const ranked = (...pairs: Array<[string, number]>) =>
    pairs.map(([uuid, mean]) => ({ uuid, mean }));

  it("returns the plain top 3 when nothing is displayed", () => {
    expect(
      applyBusiestHysteresis([], ranked(["a", 100], ["b", 90], ["c", 80], ["d", 10])),
    ).toEqual(["a", "b", "c"]);
  });

  it("blocks an entrant within 20% of the node it would displace", () => {
    // d 95 只比被挤的 c 80 高 19%,不够 20% 的门,不换榜。
    expect(
      applyBusiestHysteresis(
        ["a", "b", "c"],
        ranked(["a", 100], ["d", 95], ["b", 90], ["c", 80]),
      ),
    ).toEqual(["a", "b", "c"]);
  });

  it("admits an entrant more than 20% above the displaced node", () => {
    // d 100 比 c 80 高 25%,过门,换榜。
    expect(
      applyBusiestHysteresis(
        ["a", "b", "c"],
        ranked(["a", 100], ["d", 100], ["b", 90], ["c", 80]),
      ),
    ).toEqual(["a", "d", "b"]);
  });

  it("blocks an entrant exactly at the 20% margin (strictly greater required)", () => {
    // d 96 正好是 c 80 的 1.2 倍,不算超过,不换榜。
    expect(
      applyBusiestHysteresis(
        ["a", "b", "c"],
        ranked(["a", 100], ["d", 96], ["b", 90], ["c", 80]),
      ),
    ).toEqual(["a", "b", "c"]);
  });

  it("admits extra entrants directly when the displayed list is not full", () => {
    expect(
      applyBusiestHysteresis(["a"], ranked(["a", 100], ["b", 90], ["c", 80])),
    ).toEqual(["a", "b", "c"]);
  });

  it("handles mixed pairs: one swap admitted, one blocked", () => {
    // 4 名榜:e 130 换掉 d 70(超 20%),f 85 换 c 80 不到 20% 被拦。
    expect(
      applyBusiestHysteresis(
        ["a", "b", "c", "d"],
        ranked(["e", 130], ["a", 100], ["b", 90], ["f", 85], ["c", 80], ["d", 70]),
        4,
      ),
    ).toEqual(["e", "a", "b", "c"]);
  });
});

describe("sameBusiestLocationMap", () => {
  it("matches identical maps regardless of key order", () => {
    expect(
      sameBusiestLocationMap(
        { a: ["杭州电信"], b: ["杭州联通"] },
        { b: ["杭州联通"], a: ["杭州电信"] },
      ),
    ).toBe(true);
  });

  it("rejects different labels or different keys", () => {
    expect(sameBusiestLocationMap({ a: ["杭州电信"] }, { a: ["杭州联通"] })).toBe(false);
    expect(sameBusiestLocationMap({ a: ["杭州电信"] }, { a: ["杭州电信"], b: [] })).toBe(false);
    expect(sameBusiestLocationMap({}, { a: ["杭州电信"] })).toBe(false);
  });
});

describe("resolveBusiestEndpoint", () => {
  it("returns the same-origin path when the panel is served over HTTPS", () => {
    expect(resolveBusiestEndpoint("https:", "example.com")).toBe("/busiest");
  });

  it("returns the direct :29349 URL when the panel is served over HTTP", () => {
    expect(resolveBusiestEndpoint("http:", "203.0.113.28")).toBe(
      "http://203.0.113.28:29349/busiest",
    );
  });

  it("keeps the direct URL for any non-HTTPS protocol", () => {
    expect(resolveBusiestEndpoint("http:", "example.com")).toBe(
      "http://example.com:29349/busiest",
    );
  });
});

describe("resolveBusiestEndpoint（IPv6 主机名加方括号）", () => {
  it("IPv6 字面量主机名拼出带方括号的合法 URL", () => {
    expect(resolveBusiestEndpoint("http:", "2001:db8:85a3::8a2e:370:7334")).toBe(
      "http://[2001:db8:85a3::8a2e:370:7334]:29349/busiest",
    );
  });

  it("IPv4 与域名不动", () => {
    expect(resolveBusiestEndpoint("http:", "203.0.113.28")).toBe(
      "http://203.0.113.28:29349/busiest",
    );
    expect(resolveBusiestEndpoint("http:", "example.com")).toBe(
      "http://example.com:29349/busiest",
    );
  });

  it("已带方括号的主机名不重复加括号", () => {
    expect(resolveBusiestEndpoint("http:", "[2001:db8:85a3::8a2e:370:7334]")).toBe(
      "http://[2001:db8:85a3::8a2e:370:7334]:29349/busiest",
    );
  });
});

describe("mergeBusiestLocationsWithMeta（新鲜度）", () => {
  const now = 1_000_000_000;

  it("新数据标 fresh:true、带本轮 fetchedAt", () => {
    const merged = mergeBusiestLocationsWithMeta(
      { a: ["杭州电信"] },
      new Map([["a", { labels: ["杭州电信"], fetchedAt: now - 1000 }]]),
      ["a"],
      now,
    );
    expect(merged.a?.fresh).toBe(true);
    expect(merged.a?.fetchedAt).toBe(now - 1000);
  });

  it("缓存顶上的旧数据标 fresh:false、保留原 fetchedAt", () => {
    const merged = mergeBusiestLocationsWithMeta(
      {},
      new Map([["a", { labels: ["杭州电信"], fetchedAt: now - 2 * 60_000 }]]),
      ["a"],
      now,
    );
    expect(merged.a?.fresh).toBe(false);
    expect(merged.a?.fetchedAt).toBe(now - 2 * 60_000);
    expect(formatBusiestLocationAge(now - 2 * 60_000, now)).toBe("2 分钟前");
  });

  it("超过 150 秒的缓存不再顶上", () => {
    expect(
      mergeBusiestLocationsWithMeta(
        {},
        new Map([["a", { labels: ["杭州电信"], fetchedAt: now - 3 * 60_000 }]]),
        ["a"],
        now,
      ),
    ).toEqual({});
  });

  it("150 秒整的缓存仍顶上（边界含等于）", () => {
    const merged = mergeBusiestLocationsWithMeta(
      {},
      new Map([["a", { labels: ["杭州电信"], fetchedAt: now - 150_000 }]]),
      ["a"],
      now,
    );
    expect(merged.a?.fresh).toBe(false);
    expect(merged.a?.labels).toEqual(["杭州电信"]);
  });

  it("新数据配旧收到时间、超 150 秒不展示（占位旧响应不借新名义续命）", () => {
    expect(
      mergeBusiestLocationsWithMeta(
        { a: ["杭州电信"] },
        new Map([["a", { labels: ["杭州电信"], fetchedAt: now - 150_001 }]]),
        ["a"],
        now,
      ),
    ).toEqual({});
  });

  it("优先使用新数据覆盖缓存，且只返回请求的 uuid", () => {
    const merged = mergeBusiestLocationsWithMeta(
      { a: ["杭州电信"], b: ["杭州联通"] },
      new Map([["a", { labels: ["旧标签"], fetchedAt: now }]]),
      ["a"],
      now,
    );
    expect(Object.keys(merged)).toEqual(["a"]);
    expect(merged.a?.labels).toEqual(["杭州电信"]);
  });
});
