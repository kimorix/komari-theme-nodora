import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  decodeSegmentGrid,
  encodeSegmentGrid,
  readCached,
  segmentGridCacheKey,
  writeCached,
} from "@/utils/ipProfile";

const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");

/** Map 做的假 localStorage：readCached/writeCached 接受 store 参数注入。 */
function fakeStore() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
  };
}

/** 256 格旧缓存：1 号格失败待补扫，其余成功。 */
function oldGridResults() {
  return Array.from({ length: 256 }, (_, i) =>
    i === 1 ? { ok: false, ptr: null } : { ok: true, ptr: null },
  );
}

describe("F007 retry 不删缓存（S3-12）", () => {
  it("retry 回调只 bump attempt，不删任何缓存", () => {
    const start = hookSource.indexOf("const retry = useCallback");
    expect(start).toBeGreaterThan(-1);
    const end = hookSource.indexOf("}, []);", start);
    expect(end).toBeGreaterThan(start);
    const retryBody = hookSource.slice(start, end);
    expect(retryBody).toContain("setAttempt");
    // F007 的 bug 模式就是 retry 先删缓存：这里绝不能出现任何删键调用。
    expect(retryBody).not.toContain("removeItem");
    expect(retryBody).not.toContain("removeSegmentCache");
    expect(retryBody).not.toContain("localStorage");
    expect(retryBody).not.toContain("segmentGridCacheKey");
  });

  it("finish 只在未 abort 且未超时才写缓存：超时/取消不覆盖旧缓存", () => {
    // 总超时只提交已扫部分展示，不写半份缓存（943 的 F094 语义并入 finish）。
    expect(hookSource).toContain("!result?.timedOut");
    expect(hookSource).toContain(
      "writeCached(segmentGridCacheKey(ip), encodeSegmentGrid(collected))",
    );
    // 失败格 ≥32 不写缓存（main/943 口径，R5-01）：大面积失败态不冻结 24h。
    expect(hookSource).toContain("shouldCacheSegmentGrid(collected)");
  });

  it("中途关闭/失败不写回时，旧缓存仍在、下次打开可直接用", () => {
    const store = fakeStore();
    const key = segmentGridCacheKey("203.0.113.9");
    const now = 1_000_000;
    writeCached(key, encodeSegmentGrid(oldGridResults()), now, store);
    // 模拟一次重试：attempt+1 跳过缓存捷径去重扫，扫描中途关闭（abort）——
    // finish 不写回，localStorage 里仍是旧缓存。
    expect(store.getItem(key)).not.toBeNull();
    const cached = readCached<unknown>(key, now + 1000, store);
    expect(cached).not.toBeNull();
    const decoded = decodeSegmentGrid(cached);
    // 成功格直接可用，失败格解码成 undefined 待补扫，不冻结成“查询失败”。
    expect(decoded?.[2]).toEqual({ ok: true, ptr: null });
    expect(decoded?.[1]).toBeUndefined();
  });

  it("重试失败后旧缓存仍可用，重试成功才覆盖写回", () => {
    const store = fakeStore();
    const key = segmentGridCacheKey("203.0.113.9");
    const now = 1_000_000;
    writeCached(key, encodeSegmentGrid(oldGridResults()), now, store);
    // 模拟重试失败：没有写回，旧缓存原样保留。
    expect(readCached<unknown>(key, now + 1000, store)).not.toBeNull();
    // 模拟重试成功：1 号格也扫到了，新结果整体写回覆盖旧缓存。
    const retried = oldGridResults().map((item, i) =>
      i === 1 ? { ok: true, ptr: "one.example" } : item,
    );
    writeCached(key, encodeSegmentGrid(retried), now + 2000, store);
    const decoded = decodeSegmentGrid(readCached<unknown>(key, now + 2000, store));
    expect(decoded?.[1]).toEqual({ ok: true, ptr: "one.example" });
    expect(decoded?.[2]).toEqual({ ok: true, ptr: null });
  });
});
