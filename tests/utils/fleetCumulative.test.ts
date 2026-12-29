import { describe, expect, it } from "vitest";
import {
  parseFleetCumulative,
  resolveNodeCumulative,
  resolveOverviewCumulative,
} from "@/utils/fleetCumulative";

const GIB = 1024 ** 3;

function mockPayload() {
  return {
    generated_at: "2026-11-19T14:00:00+00:00",
    fleet: {
      up: 90_000_000_000,
      down: 160_000_000_000,
      total: 250_000_000_000,
      up_gib: 83.82,
      down_gib: 149.01,
      total_gib: 232.83,
    },
    nodes: {
      "vnstat-uuid": { name: "Node A", source: "vnstat", up: 45 * GIB, down: 46.1 * GIB, total: 91.1 * GIB },
      "agent-uuid": { name: "Node B", source: "komari", up: 38.9 * GIB, down: 101.5 * GIB, total: 140.4 * GIB },
    },
  };
}

describe("parseFleetCumulative", () => {
  it("解析汇总 json，保留 fleet 与按 uuid 的节点累计", () => {
    const parsed = parseFleetCumulative(mockPayload());
    expect(parsed).not.toBeNull();
    expect(parsed?.fleet.up).toBe(90_000_000_000);
    expect(parsed?.fleet.down).toBe(160_000_000_000);
    expect(parsed?.nodes["vnstat-uuid"]?.up).toBe(45 * GIB);
    expect(parsed?.nodes["vnstat-uuid"]?.down).toBe(46.1 * GIB);
    expect(parsed?.nodes["agent-uuid"]?.total).toBe(140.4 * GIB);
  });

  it("形状不对返回 null，不抛错", () => {
    expect(parseFleetCumulative(null)).toBeNull();
    expect(parseFleetCumulative({})).toBeNull();
    expect(parseFleetCumulative({ fleet: { up: 1 }, nodes: {} })).toBeNull();
    expect(parseFleetCumulative({ fleet: { up: -1, down: 0, total: 0 }, nodes: {} })).toBeNull();
    expect(parseFleetCumulative({ fleet: { up: 1, down: 2, total: 3 }, nodes: { a: { up: 1 } } })).toBeNull();
  });

  it("多余字段不影响解析", () => {
    const parsed = parseFleetCumulative({ ...mockPayload(), extra: true });
    expect(parsed?.fleet.total).toBe(250_000_000_000);
  });
});

describe("resolveNodeCumulative", () => {
  it("汇总里有该台就用汇总的真累计", () => {
    const data = parseFleetCumulative(mockPayload());
    expect(resolveNodeCumulative("vnstat-uuid", data, 1, 2)).toEqual({
      up: 45 * GIB,
      down: 46.1 * GIB,
    });
  });

  it("汇总里没有该台、汇总为空、汇总解析失败时回退到 agent 计数器", () => {
    const data = parseFleetCumulative(mockPayload());
    expect(resolveNodeCumulative("unknown-uuid", data, 100, 200)).toEqual({ up: 100, down: 200 });
    expect(resolveNodeCumulative("vnstat-uuid", null, 100, 200)).toEqual({ up: 100, down: 200 });
    expect(resolveNodeCumulative("vnstat-uuid", undefined, 100, 200)).toEqual({ up: 100, down: 200 });
  });
});

describe("resolveOverviewCumulative", () => {
  const rawNodes = [
    { uuid: "vnstat-uuid", trafficUp: 45 * GIB, trafficDown: 46.1 * GIB },
    { uuid: "agent-uuid", trafficUp: 38.9 * GIB, trafficDown: 101.5 * GIB },
    { uuid: "hidden-uuid", trafficUp: 10 * GIB, trafficDown: 10 * GIB },
  ];
  const visible = new Set(["vnstat-uuid", "agent-uuid"]);

  it("汇总在就用 fleet.up/down（全舰队真累计），不再对各卡当期值求和", () => {
    const data = parseFleetCumulative(mockPayload());
    expect(resolveOverviewCumulative(data?.fleet, visible, rawNodes)).toEqual({
      up: 90_000_000_000,
      down: 160_000_000_000,
    });
  });

  it("读不到汇总时回退到可见节点的 agent 计数器原始值之和（隐藏节点不计）", () => {
    // 期望值按函数累加顺序逐项相加，避免 (45+38.9)*GIB 的浮点末位差异。
    expect(resolveOverviewCumulative(null, visible, rawNodes)).toEqual({
      up: 45 * GIB + 38.9 * GIB,
      down: 46.1 * GIB + 101.5 * GIB,
    });
    expect(resolveOverviewCumulative(undefined, visible, rawNodes)).toEqual({
      up: 45 * GIB + 38.9 * GIB,
      down: 46.1 * GIB + 101.5 * GIB,
    });
  });
});
