import { describe, expect, it } from "vitest";
import type { LoadRecord } from "@/types/komari";
import {
  buildTodayTrafficMetricSamples,
  buildTodayTrafficRecordSamples,
  localDayStartMs,
  NET_TOTAL_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  RATE_DOWN_METRIC,
  RATE_UP_METRIC,
  summarizeTodayTrafficMetrics,
  summarizeTodayTrafficRecords,
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  type TrafficMetricSeries,
} from "@/utils/trafficStats";

function metricSeries(
  metricKey: string,
  values: Array<[string, number | null, number?]>,
): TrafficMetricSeries {
  return {
    metricKey,
    client: "node-a",
    intervalSeconds: 300,
    points: values.map(([time, value, count = 1]) => ({ time, value, count })),
  };
}

function record(time: string, overrides: Partial<LoadRecord> = {}): LoadRecord {
  return {
    cpu: 0,
    gpu: 0,
    ram: 0,
    ram_total: 0,
    swap: 0,
    swap_total: 0,
    load: 0,
    temp: 0,
    disk: 0,
    disk_total: 0,
    net_in: 0,
    net_out: 0,
    net_total_up: 0,
    net_total_down: 0,
    process: 0,
    connections: 0,
    connections_udp: 0,
    client: "node-a",
    time,
    ...overrides,
  };
}

describe("today traffic stats", () => {
  it("derives today traffic from net.total counter deltas, not traffic bucket sums", () => {
    const stats = summarizeTodayTrafficMetrics(
      [
        // traffic.up/down 仍会拉取，但汇总时不再用它算总量：这里故意给大数，
        // 若误加和会立刻被发现。
        metricSeries(TRAFFIC_UP_METRIC, [
          ["2026-07-16T00:00:00Z", 100],
          ["2026-07-16T00:05:00Z", 50],
        ]),
        metricSeries(TRAFFIC_DOWN_METRIC, [["2026-07-16T00:00:00Z", 300]]),
        metricSeries(NET_TOTAL_UP_METRIC, [
          ["2026-07-16T00:00:00Z", 1000],
          ["2026-07-16T00:05:00Z", 1150],
          ["2026-07-16T00:10:00Z", 1200],
        ]),
        metricSeries(NET_TOTAL_DOWN_METRIC, [
          ["2026-07-16T00:00:00Z", 2000],
          ["2026-07-16T00:05:00Z", 2300],
        ]),
        metricSeries(RATE_UP_METRIC, [
          ["2026-07-16T00:00:00Z", 10],
          ["2026-07-16T00:05:00Z", 25],
        ]),
        metricSeries(RATE_DOWN_METRIC, [
          ["2026-07-16T00:00:00Z", 40],
          ["2026-07-16T00:05:00Z", 30],
        ]),
      ],
      ["node-a", "node-b"],
    );

    expect(stats[0]).toMatchObject({
      trafficUp: 200, // (1150 - 1000) + (1200 - 1150)
      trafficDown: 300, // 2300 - 2000
      peakUp: 25,
      peakUpAt: Date.parse("2026-07-16T00:05:00Z"),
      peakDown: 40,
      peakDownAt: Date.parse("2026-07-16T00:00:00Z"),
      sampleCount: 3,
      hasSamples: true,
    });
    expect(stats[1]).toMatchObject({ uuid: "node-b", hasSamples: false, sampleCount: 0 });
  });

  it("handles net.total counter resets in the metrics path", () => {
    const stats = summarizeTodayTrafficMetrics(
      [
        metricSeries(NET_TOTAL_UP_METRIC, [
          ["2026-07-16T00:00:00Z", 1000],
          ["2026-07-16T00:05:00Z", 1150],
          // 计数器回落（agent 重启）：只计回落后的当前值 20，不计负数。
          ["2026-07-16T00:10:00Z", 20],
          ["2026-07-16T00:15:00Z", 70],
        ]),
        metricSeries(NET_TOTAL_DOWN_METRIC, [
          ["2026-07-16T00:00:00Z", 500],
          ["2026-07-16T00:05:00Z", 560],
        ]),
      ],
      ["node-a"],
    );

    expect(stats[0]).toMatchObject({
      trafficUp: 220, // (1150 - 1000) + 20（重置）+ (70 - 20)
      trafficDown: 60,
    });
  });

  it("counts a single-hour 3.5GiB net.total jump in full (burst)", () => {
    // 回归：短时间突发大流量时，旧口径（traffic.up/down 5 分钟增量求和）会大幅少记。
    // net.total 累计计数器口径必须把跳涨完整计入。时间用 UTC 写死，与运行时区无关。
    const MIB = 1024 * 1024;
    const baseUp = 10 * MIB;
    const baseDown = 20 * MIB;
    const stats = summarizeTodayTrafficMetrics(
      [
        metricSeries(NET_TOTAL_UP_METRIC, [
          ["2026-11-29T04:55:00Z", baseUp],
          ["2026-11-29T05:00:00Z", baseUp + 2 * MIB],
          ["2026-11-29T05:05:00Z", baseUp + 2 * MIB + 1536 * MIB],
          ["2026-11-29T05:10:00Z", baseUp + 2 * MIB + 1536 * MIB + 3 * MIB],
        ]),
        metricSeries(NET_TOTAL_DOWN_METRIC, [
          ["2026-11-29T04:55:00Z", baseDown],
          ["2026-11-29T05:00:00Z", baseDown + 3 * MIB],
          ["2026-11-29T05:05:00Z", baseDown + 3 * MIB + 2048 * MIB],
          ["2026-11-29T05:10:00Z", baseDown + 3 * MIB + 2048 * MIB + 2 * MIB],
        ]),
      ],
      ["node-a"],
    );

    expect(stats[0].trafficUp).toBe((2 + 1536 + 3) * MIB);
    expect(stats[0].trafficDown).toBe((3 + 2048 + 2) * MIB);
  });

  it("derives counter deltas across resets for the compatibility path", () => {
    const start = Date.parse("2026-07-16T00:00:00Z");
    const stats = summarizeTodayTrafficRecords(
      "node-a",
      [
        record("2026-07-15T23:55:00Z", { net_total_up: 100, net_total_down: 200 }),
        record("2026-07-16T00:05:00Z", {
          net_total_up: 150,
          net_total_down: 260,
          net_out: 12,
          net_in: 24,
        }),
        record("2026-07-16T00:10:00Z", {
          net_total_up: 20,
          net_total_down: 30,
          net_out: 30,
          net_in: 18,
        }),
      ],
      start,
      Date.parse("2026-07-16T01:00:00Z"),
    );

    expect(stats).toMatchObject({
      trafficUp: 70,
      trafficDown: 90,
      peakUp: 30,
      peakDown: 24,
      sampleCount: 2,
      hasSamples: true,
    });
  });

  it("does not assign a pseudo peak timestamp when every rate sample is zero", () => {
    const metricStat = summarizeTodayTrafficMetrics(
      [
        metricSeries(RATE_UP_METRIC, [["2026-07-16T00:05:00Z", 0]]),
        metricSeries(RATE_DOWN_METRIC, [["2026-07-16T00:05:00Z", 0]]),
      ],
      ["node-a"],
    )[0];
    const recordStat = summarizeTodayTrafficRecords(
      "node-a",
      [record("2026-07-16T00:05:00Z")],
      Date.parse("2026-07-16T00:00:00Z"),
      Date.parse("2026-07-16T01:00:00Z"),
    );

    expect(metricStat).toMatchObject({
      peakUp: 0,
      peakUpAt: null,
      peakDown: 0,
      peakDownAt: null,
    });
    expect(recordStat).toMatchObject({
      peakUp: 0,
      peakUpAt: null,
      peakDown: 0,
      peakDownAt: null,
    });
  });

  it("builds newest-first upload and download samples for the detail table", () => {
    const metricSamples = buildTodayTrafficMetricSamples(
      [
        metricSeries(RATE_UP_METRIC, [
          ["2026-07-16T00:00:00Z", 10],
          ["2026-07-16T00:05:00Z", 20],
        ]),
        metricSeries(RATE_DOWN_METRIC, [
          ["2026-07-16T00:00:00Z", 30],
          ["2026-07-16T00:05:00Z", 40],
        ]),
      ],
      "node-a",
    );

    expect(metricSamples).toEqual([
      { timeMs: Date.parse("2026-07-16T00:05:00Z"), up: 20, down: 40 },
      { timeMs: Date.parse("2026-07-16T00:00:00Z"), up: 10, down: 30 },
    ]);

    const recordSamples = buildTodayTrafficRecordSamples(
      [
        record("2026-07-15T23:55:00Z", { net_out: 1, net_in: 2 }),
        record("2026-07-16T00:05:00Z", { net_out: 3, net_in: 4 }),
      ],
      Date.parse("2026-07-16T00:00:00Z"),
      Date.parse("2026-07-16T01:00:00Z"),
    );
    expect(recordSamples).toEqual([
      { timeMs: Date.parse("2026-07-16T00:05:00Z"), up: 3, down: 4 },
    ]);
  });
});

describe("localDayStartMs", () => {
  it("返回同一本地日的 0 点（与运行时区无关）", () => {
    const now = Date.parse("2026-07-16T15:30:00Z");
    const start = localDayStartMs(now);
    const d = new Date(start);
    expect(d.getHours()).toBe(0);
    expect(d.getMinutes()).toBe(0);
    expect(d.getSeconds()).toBe(0);
    expect(d.getMilliseconds()).toBe(0);
    expect(start).toBeLessThanOrEqual(now);
    expect(now - start).toBeLessThan(24 * 60 * 60 * 1000);
    expect(localDayStartMs(start)).toBe(start);
  });
});
