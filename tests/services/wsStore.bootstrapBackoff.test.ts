import { afterEach, expect, it, vi } from "vitest";

const getNodesCalls: number[] = [];

vi.mock("@/services/api", () => ({
  getNodes: vi.fn(() => {
    getNodesCalls.push(Date.now());
    // 后端挂起:7 秒后才失败,比 2 秒轮询间隔长。
    return new Promise((_, reject) => setTimeout(() => reject(new Error("timeout")), 7_000));
  }),
  getNodesLatestStatus: vi.fn(async () => ({})),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

// F006:后端挂起期间,轮询 tick 不应再叠加新的 bootstrap;一次失败只翻倍一次退避,
// 第一次失败后约 2 秒(1 个 tick)就重试,而不是被多个共享同一失败的 bootstrap 连翻多倍。
it("backs off once per failed bootstrap while a slow bootstrap is in flight (F006)", async () => {
  vi.useFakeTimers({ now: 0 });
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", {
    visibilityState: "visible",
    hidden: false,
    addEventListener() {},
    removeEventListener() {},
  });
  vi.stubGlobal("addEventListener", () => {});
  vi.stubGlobal("removeEventListener", () => {});

  const { retainStore } = await import("@/services/wsStore");
  const release = retainStore();
  await vi.advanceTimersByTimeAsync(30_000);

  expect(getNodesCalls[0]).toBe(0);
  // 第一次失败在 7 s;退避 1 个 tick(2 s)后应在 ≤ 11 s 内重试。
  expect(getNodesCalls[1]).toBeGreaterThanOrEqual(7_000);
  expect(getNodesCalls[1]).toBeLessThanOrEqual(11_000);
  // 任意时刻只有一个在途 getNodes:相邻调用间隔不短于一次挂起时长。
  for (let i = 1; i < getNodesCalls.length; i += 1) {
    expect(getNodesCalls[i]! - getNodesCalls[i - 1]!).toBeGreaterThanOrEqual(7_000);
  }
  if (typeof release === "function") release();
});
