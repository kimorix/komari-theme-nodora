import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const NODE = {
  uuid: "n-1",
  name: "Tokyo",
  cpu_name: "EPYC",
  virtualization: "kvm",
  arch: "amd64",
  cpu_cores: 4,
  os: "Debian",
  kernel_version: "6.1",
  gpu_name: "",
  ipv4: "203.0.113.1",
  ipv6: "",
  region: "JP",
  public_remark: "",
  mem_total: 1024,
  swap_total: 0,
  disk_total: 2048,
  weight: 1,
  price: 0,
  billing_cycle: 30,
  auto_renewal: false,
  currency: "$",
  expired_at: "",
  group: "JP",
  tags: "",
  hidden: false,
  traffic_limit: 0,
  traffic_limit_type: "sum",
  created_at: "",
  updated_at: "",
};

const STATUS = {
  online: true,
  cpu: 42.5,
  ram: 512,
  disk: 1024,
  net_in: 2048,
  net_out: 1024,
  net_total_up: 10_000,
  net_total_down: 20_000,
  updated_at: "2026-12-26T10:00:00Z",
};

const after = <T,>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

async function startStore(
  getNodes: () => Promise<unknown>,
  getNodesLatestStatus: (uuids?: string[]) => Promise<unknown>,
) {
  const api = { getNodes: vi.fn(getNodes), getNodesLatestStatus: vi.fn(getNodesLatestStatus) };
  vi.doMock("@/services/api", () => api);
  const store = await import("@/services/wsStore");
  const hydratedCommits = vi.fn();
  store.subscribeStoreStatus(() => {
    if (store.getStoreStatusSnapshot().hydrated) hydratedCommits();
  });
  return { api, store, hydratedCommits, release: store.retainStore() };
}

describe("wsStore 首屏并发启动", () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: 1_000 });
    vi.stubGlobal("window", globalThis);
    vi.stubGlobal("document", {
      visibilityState: "visible",
      addEventListener() {},
      removeEventListener() {},
    });
    vi.stubGlobal("addEventListener", () => {});
    vi.stubGlobal("removeEventListener", () => {});
  });
  afterEach(() => {
    vi.resetModules();
    vi.doUnmock("@/services/api");
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("两个请求同时发出，状态先到时与节点列表合成一次提交", async () => {
    const { api, store, hydratedCommits, release } = await startStore(
      () => after(80, [NODE]),
      () => after(60, { "n-1": STATUS }),
    );
    expect(api.getNodes).toHaveBeenCalledTimes(1);
    expect(api.getNodesLatestStatus).toHaveBeenCalledTimes(1);

    await vi.advanceTimersByTimeAsync(90);
    expect(hydratedCommits).toHaveBeenCalledTimes(1);
    expect(store.getNodeMetricsSnapshot("n-1")).toMatchObject({
      online: true,
      netDown: 2048,
      netUp: 1024,
    });
    expect(api.getNodesLatestStatus).toHaveBeenCalledTimes(1);
    release();
  });

  it("状态接口慢时不拖住节点列表，期间也不重叠再发", async () => {
    const { api, store, release } = await startStore(
      () => after(80, [NODE]),
      () => after(5_000, { "n-1": STATUS }),
    );
    await vi.advanceTimersByTimeAsync(90);
    expect(store.getStoreStatusSnapshot().hydrated).toBe(true);
    expect(store.getNodeMetricsSnapshot("n-1")?.online).toBeNull();

    await vi.advanceTimersByTimeAsync(4_800);
    expect(api.getNodesLatestStatus).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(200);
    expect(store.getNodeMetricsSnapshot("n-1")?.online).toBe(true);
    release();
  });

  it.each([
    ["失败", () => Promise.reject(new Error("boom"))],
    ["返回空表", () => Promise.resolve({})],
  ])("首次取全站状态%s时，按节点列表再取一次", async (_name, firstReply) => {
    const { api, store, release } = await startStore(
      () => after(10, [NODE]),
      (uuids) => (uuids ? Promise.resolve({ "n-1": STATUS }) : firstReply()),
    );
    await vi.advanceTimersByTimeAsync(20);
    expect(api.getNodesLatestStatus).toHaveBeenLastCalledWith(["n-1"], expect.anything());
    expect(store.getNodeMetricsSnapshot("n-1")?.online).toBe(true);
    expect(store.getStoreStatusSnapshot().failureStreak).toBe(0);
    release();
  });
});
