import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useQuery } from "@tanstack/react-query";
import { useYesterdayTopSnapshot } from "@/hooks/useYesterdayTopSnapshot";
import {
  fetchYesterdaySnapshot,
  resetYesterdaySnapshotCache,
} from "@/hooks/useYesterdayTrafficStats";
import type { YesterdayTopSnapshot } from "@/utils/yesterdayTopSnapshot";

// A02 接线回归（R1a-01）：useYesterdayTopSnapshot 的 queryFn 必须走共用的
// fetchYesterdaySnapshot，而不是自己再独立 fetch（F079）。
// 本仓库 vitest 为 node 环境、无 jsdom：把 useQuery mock 掉、只捕获它收到的
// queryFn 再直接调用——hook 本体不经过 React 渲染也能钉住这条接线。
vi.mock("@tanstack/react-query", () => ({ useQuery: vi.fn(() => ({})) }));

interface CapturedQueryOptions {
  queryKey: unknown;
  queryFn: (context: { signal: AbortSignal }) => Promise<YesterdayTopSnapshot>;
  staleTime?: number;
  refetchInterval?: number;
  retry?: number;
}

function capturedOptions(): CapturedQueryOptions {
  const calls = vi.mocked(useQuery).mock.calls;
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][0] as unknown as CapturedQueryOptions;
}

const SNAPSHOT_JSON = {
  date: "2026-11-05",
  nodes: [
    {
      uuid: "node-a",
      trafficUp: 1000,
      trafficDown: 2000,
      coverage: 0.97,
      hasSamples: true,
    },
  ],
};

const hookSource = readFileSync(
  new URL("../../src/hooks/useYesterdayTopSnapshot.ts", import.meta.url),
  "utf8",
);

describe("useYesterdayTopSnapshot 的 queryFn 走 fetchYesterdaySnapshot（A02 接线）", () => {
  // 942 的 60 秒成功缓存是模块级共享：上一个用例的成功拉取会留在缓存里，
  // 失败用例必须先清缓存，否则 stub 的失败 fetch 根本不会被调用。
  beforeEach(() => {
    resetYesterdaySnapshotCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("queryFn 返回与独立 fetchYesterdaySnapshot 一致的快照", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => SNAPSHOT_JSON })),
    );
    const signal = new AbortController().signal;
    useYesterdayTopSnapshot();
    const viaHook = await capturedOptions().queryFn({ signal });
    const viaDirectFetch = await fetchYesterdaySnapshot(signal);
    expect(viaDirectFetch).not.toBeNull();
    expect(viaHook).toEqual(viaDirectFetch);
    expect(viaHook.date).toBe("2026-11-05");
    expect(viaHook.nodes).toHaveLength(1);
    expect(viaHook.nodes[0].trafficDown).toBe(2000);
  });

  it("快照取不到时 queryFn 抛错（调用方回退现算），而独立 fetch 只返回 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    );
    const signal = new AbortController().signal;
    useYesterdayTopSnapshot();
    await expect(capturedOptions().queryFn({ signal })).rejects.toThrow(
      "yesterday snapshot invalid",
    );
    expect(await fetchYesterdaySnapshot(signal)).toBeNull();
  });

  it("快照格式不对时 queryFn 同样抛错、独立 fetch 返回 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ date: "2026-11-05", nodes: "nope" }),
      })),
    );
    const signal = new AbortController().signal;
    useYesterdayTopSnapshot();
    await expect(capturedOptions().queryFn({ signal })).rejects.toThrow(
      "yesterday snapshot invalid",
    );
    expect(await fetchYesterdaySnapshot(signal)).toBeNull();
  });

  it("queryKey 与缓存参数保持昨日快照语义", () => {
    useYesterdayTopSnapshot();
    const options = capturedOptions();
    expect(options.queryKey).toEqual(["yesterday-top-snapshot"]);
    expect(options.staleTime).toBe(15 * 60_000);
    expect(options.refetchInterval).toBe(15 * 60_000);
  });

  it("源码层面：hook 直接复用 fetchYesterdaySnapshot，不再自己独立 fetch", () => {
    expect(hookSource).toContain(
      'import { fetchYesterdaySnapshot } from "@/hooks/useYesterdayTrafficStats"',
    );
    expect(hookSource).toContain("await fetchYesterdaySnapshot(signal)");
    expect(hookSource).not.toContain("fetchWithTimeout");
    expect(hookSource).not.toContain("/yesterday-top.json");
  });
});
