import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { rpcCallMock } = vi.hoisted(() => ({ rpcCallMock: vi.fn() }));

vi.mock("@/services/rpc2Client", () => ({
  getRpc2Client: () => ({ call: rpcCallMock }),
  RpcResponseError: class RpcResponseError extends Error {},
}));

import { getNodes } from "@/services/api";

// common:getNodes 返回 uuid → 节点 的对象。单个坏条目只应被丢弃,不能让整表解析失败、
// 回退到抹掉 IP 的 /api/nodes(F005)。
describe("getNodes lenient RPC map parsing (F005)", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    rpcCallMock.mockReset();
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify([{ uuid: "node-a", name: "A" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("drops a malformed node entry and keeps the others' IPs", async () => {
    rpcCallMock.mockResolvedValue({
      "node-a": { uuid: "node-a", name: "A", ipv4: "203.0.113.11" },
      "node-b": { name: "B without uuid", ipv4: "203.0.113.21" },
      "node-c": { uuid: "node-c", name: "C", ipv6: "2001:db8::31" },
    });

    const nodes = await getNodes();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(nodes.map((node) => node.uuid)).toEqual(["node-a", "node-c"]);
    expect(nodes[0]?.ipv4).toBe("203.0.113.11");
    expect(nodes[1]?.ipv6).toBe("2001:db8::31");
  });

  it("still falls back to /api/nodes when the RPC payload is not a map", async () => {
    rpcCallMock.mockResolvedValue("not-a-map");

    const nodes = await getNodes();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(nodes.map((node) => node.uuid)).toEqual(["node-a"]);
  });

  it("still falls back to /api/nodes when the RPC call fails", async () => {
    rpcCallMock.mockRejectedValue(new Error("ws down"));

    const nodes = await getNodes();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(nodes.map((node) => node.uuid)).toEqual(["node-a"]);
  });
});

describe("getNodes all-malformed RPC map (F005)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("falls back to /api/nodes when every RPC entry is malformed", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify([{ uuid: "node-a", name: "A" }]), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "warn").mockImplementation(() => {});
    rpcCallMock.mockReset();
    rpcCallMock.mockResolvedValue({ "node-x": { name: "no uuid" } });

    const nodes = await getNodes();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(nodes.map((node) => node.uuid)).toEqual(["node-a"]);
  });
});
