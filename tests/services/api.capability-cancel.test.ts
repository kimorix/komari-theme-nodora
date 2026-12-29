import { beforeEach, describe, expect, it, vi } from "vitest";

const { rpcCallMock, MockRpcResponseError } = vi.hoisted(() => ({
  rpcCallMock: vi.fn(),
  MockRpcResponseError: class MockRpcResponseError extends Error {
    constructor(
      message: string,
      public readonly code?: number,
    ) {
      super(message);
    }
  },
}));

vi.mock("@/services/rpc2Client", () => ({
  getRpc2Client: () => ({ call: rpcCallMock }),
  RpcResponseError: MockRpcResponseError,
}));

import { getPingOverview, getTodayTrafficMetrics } from "@/services/api";

describe("metric capability cancellation", () => {
  it("lets a caller stop waiting without cancelling the shared probe", async () => {
    const never = new Promise<never>(() => undefined);
    rpcCallMock.mockImplementation((method: string) => {
      if (method === "public:queryMetrics") {
        return never;
      }
      return Promise.reject(new Error(`Unexpected RPC method: ${method}`));
    });
    const controller = new AbortController();

    const pending = getTodayTrafficMetrics(
      ["node-a"],
      Date.parse("2026-07-15T00:00:00Z"),
      Date.parse("2026-07-15T01:00:00Z"),
      { signal: controller.signal, timeout: 6_000 },
    );
    controller.abort(new DOMException("navigation changed", "AbortError"));

    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    const metricCalls = rpcCallMock.mock.calls.filter(
      ([method]) => method === "public:queryMetrics",
    );
    expect(metricCalls).toHaveLength(1);
    expect(metricCalls[0]?.[1]).toEqual({});
  });
});

describe("共享的 Ping 任务列表请求", () => {
  beforeEach(() => {
    rpcCallMock.mockReset();
  });

  it("第一个调用方取消后，其余等待者仍能拿到任务名", async () => {
    vi.resetModules();
    const api: { getPingOverview: typeof getPingOverview } = await import("@/services/api");
    const tasks = [{ id: 7, name: "东京延迟", type: "icmp", interval: 60, clients: ["node-a"] }];
    let resolveTasks: (value: unknown) => void = () => undefined;
    rpcCallMock.mockImplementation(
      (method: string, params: Record<string, unknown>, options?: { signal?: AbortSignal }) => {
        if (method === "public:queryMetrics") {
          return Promise.resolve({
            start: "2026-07-15T00:00:00Z",
            end: "2026-07-15T01:00:00Z",
            series: [],
          });
        }
        if (method === "public:getPublicPingTasks") {
          return new Promise((resolve, reject) => {
            resolveTasks = resolve;
            options?.signal?.addEventListener("abort", () => reject(options.signal?.reason));
          });
        }
        return Promise.reject(new Error(`Unexpected RPC method: ${method} ${JSON.stringify(params)}`));
      },
    );
    const first = new AbortController();
    const cancelled = api.getPingOverview(1, 7, { signal: first.signal, includeStats: false });
    const waiting = api.getPingOverview(1, 7, { includeStats: false });
    const cancelledCheck = expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    await vi.waitFor(() =>
      expect(rpcCallMock.mock.calls.some(([method]) => method === "public:getPublicPingTasks")).toBe(true),
    );
    first.abort(new DOMException("navigation changed", "AbortError"));
    await cancelledCheck;
    resolveTasks(tasks);

    await expect(waiting).resolves.toMatchObject({ tasks: [{ id: 7, name: "东京延迟" }] });
  });
});
