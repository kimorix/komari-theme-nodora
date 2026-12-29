import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  fetchYesterdayBatch,
  fetchYesterdaySamePeriodBatch,
  fetchYesterdaySnapshot,
  liveFallbackRangeHours,
  metricsCoverageIncomplete,
  recordsCoverageIncomplete,
  resetSamePeriodAvailability,
  resetYesterdaySnapshotCache,
  resolveYesterdayFromSnapshot,
  snapshotWindowResult,
  yesterdayWindow,
} from "@/hooks/useYesterdayTrafficStats";
import { fetchBatchedLoadRecords } from "@/hooks/loadRecordsBatch";
import { getTodayTrafficMetrics } from "@/services/api";
import type { LoadRecord } from "@/types/komari";
import { yesterdayDateStringInTimezone } from "@/utils/yesterdayTopSnapshot";
import {
  NET_TOTAL_DOWN_METRIC,
  NET_TOTAL_UP_METRIC,
  RATE_DOWN_METRIC,
  RATE_UP_METRIC,
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  localDayStartMs,
  type TrafficMetricSeries,
} from "@/utils/trafficStats";

vi.mock("@/services/api", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getTodayTrafficMetrics: vi.fn(),
}));

vi.mock("@/hooks/loadRecordsBatch", () => ({
  fetchBatchedLoadRecords: vi.fn(),
}));

const mockedFetchBatchedLoadRecords = vi.mocked(fetchBatchedLoadRecords);

const mockedGetTodayTrafficMetrics = vi.mocked(getTodayTrafficMetrics);

// 昨日窗口固定用 2026-11-05 全天；快照日期按服务端时区（北京时间）现算，
// 不写死日期字符串，CI 在 UTC 时区下也不会错位（本地昨日在 UTC 下是 11-04，
// 快照是按北京时间冻结的 11-05，必须用服务端时区算）。
const START_MS = Date.parse("2026-11-05T00:00:00+08:00");
const END_MS = Date.parse("2026-11-06T00:00:00+08:00");
const YESTERDAY_STR = yesterdayDateStringInTimezone(END_MS, "Asia/Shanghai");

function snapshotNode(uuid: string, coverage: number) {
  return {
    uuid,
    trafficUp: 1000,
    trafficDown: 2000,
    coverage,
    hasSamples: true,
  };
}

describe("snapshotWindowResult（昨日流量读快照）", () => {
  it("覆盖率 94.9% 标不完整、95.0% 算完整", () => {
    expect(snapshotWindowResult("node-a", snapshotNode("node-a", 0.949)).incomplete).toBe(
      true,
    );
    expect(snapshotWindowResult("node-a", snapshotNode("node-a", 0.95)).incomplete).toBe(
      false,
    );
  });

  it("11 月 5 日实测覆盖率 96–98% 按 95% 口径全部算完整", () => {
    for (const coverage of [277 / 288, 278 / 288, 282 / 288]) {
      expect(
        snapshotWindowResult("node-a", snapshotNode("node-a", coverage)).incomplete,
      ).toBe(false);
    }
  });

  it("快照冻结总量原样带入、来源标 snapshot、峰值与采样数置 null（未知，不冒充 0/换算值）", () => {
    const result = snapshotWindowResult("node-a", snapshotNode("node-a", 0.97));
    expect(result.source).toBe("snapshot");
    expect(result.stat.trafficUp).toBe(1000);
    expect(result.stat.trafficDown).toBe(2000);
    expect(result.stat.hasSamples).toBe(true);
    expect(result.stat.peakUp).toBeNull();
    expect(result.stat.peakDown).toBeNull();
    expect(result.stat.peakUpAt).toBeNull();
    expect(result.stat.peakDownAt).toBeNull();
    expect(result.stat.sampleCount).toBeNull();
  });
});

describe("resolveYesterdayFromSnapshot", () => {
  const snapshot = {
    date: YESTERDAY_STR,
    nodes: [snapshotNode("node-a", 0.97), snapshotNode("node-b", 0.96)],
  };

  it("日期对上时快照里的节点直接用、没有的节点列进 missing", () => {
    const resolved = resolveYesterdayFromSnapshot(snapshot, ["node-a", "node-c"], END_MS);
    expect(resolved?.byUuid["node-a"]?.source).toBe("snapshot");
    expect(resolved?.byUuid["node-a"]?.stat.trafficUp).toBe(1000);
    expect(resolved?.missing).toEqual(["node-c"]);
  });

  it("快照日期对不上或快照缺失时返回 null、调用方整批回落 live", () => {
    expect(
      resolveYesterdayFromSnapshot({ ...snapshot, date: "2000-01-01" }, ["node-a"], END_MS),
    ).toBeNull();
    expect(resolveYesterdayFromSnapshot(null, ["node-a"], END_MS)).toBeNull();
  });
});

describe("metricsCoverageIncomplete（分母按流量桶宽、up/down 分开对齐）", () => {
  const HOUR = 60 * 60 * 1000;
  // 从窗口起点起、每隔 stepMs 一个采样点，共 count 个，拼成一条 series。
  function series(
    metricKey: string,
    intervalSeconds: number,
    startMs: number,
    stepMs: number,
    count: number,
    offsetMs = 0,
  ): TrafficMetricSeries {
    return {
      client: "node-a",
      metricKey,
      intervalSeconds,
      points: Array.from({ length: count }, (_, index) => ({
        time: new Date(startMs + offsetMs + index * stepMs).toISOString(),
        value: 100,
        count: 1,
      })),
    };
  }

  it("up/down 各盖一半、桶互不重叠时标不完整（并集虚增不再算完整）", () => {
    // 2h 桶、24h 窗口：应有 12 桶。up 盖 0–5 桶、down 盖 6–11 桶，
    // 旧算法并集 12 个不同时间戳 / 12 = 完整；新算法 min(6/12, 6/12) = 0.5 不完整。
    const input = [
      series(TRAFFIC_UP_METRIC, 7200, START_MS, 2 * HOUR, 6),
      series(TRAFFIC_DOWN_METRIC, 7200, START_MS, 2 * HOUR, 6, 12 * HOUR),
    ];
    expect(metricsCoverageIncomplete(input, "node-a", START_MS, END_MS, 7200)).toBe(true);
  });

  it("up/down 都盖满 12 个 2h 桶时算完整", () => {
    const input = [
      series(TRAFFIC_UP_METRIC, 7200, START_MS, 2 * HOUR, 12),
      series(TRAFFIC_DOWN_METRIC, 7200, START_MS, 2 * HOUR, 12),
    ];
    expect(metricsCoverageIncomplete(input, "node-a", START_MS, END_MS, 7200)).toBe(false);
  });

  it("大桶小桶混用：分母用流量 series 自身的 5 分钟桶，不用各 series 最大值", () => {
    // traffic 是 5 分钟桶（应有 288 桶），只给了 100 桶；rate 是 2h 大桶，
    // api 返回的 intervalSeconds 是最大值 7200。旧算法分母 12、100/12 算完整；
    // 新算法分母 288、100/288 = 0.347 不完整。rate series 本身不参与计数。
    const fiveMin = 5 * 60 * 1000;
    const input = [
      series(TRAFFIC_UP_METRIC, 300, START_MS, fiveMin, 100),
      series(TRAFFIC_DOWN_METRIC, 300, START_MS, fiveMin, 100),
      series(RATE_UP_METRIC, 7200, START_MS, 2 * HOUR, 12),
      series(RATE_DOWN_METRIC, 7200, START_MS, 2 * HOUR, 12),
    ];
    expect(metricsCoverageIncomplete(input, "node-a", START_MS, END_MS, 7200)).toBe(true);
  });

  it("夏令时 23 小时窗口：分母按实际 276 桶算，不定死 24 小时的 288 桶", () => {
    // 23h 本地日（夏令时调快日）有 276 个 5 分钟桶；给了 270 桶：
    // 按实际窗口 270/276 = 0.978 完整，按定死 24h 270/288 = 0.9375 会误标不完整。
    const fiveMin = 5 * 60 * 1000;
    const end23 = START_MS + 23 * HOUR;
    const input = [
      series(TRAFFIC_UP_METRIC, 300, START_MS, fiveMin, 270),
      series(TRAFFIC_DOWN_METRIC, 300, START_MS, fiveMin, 270),
    ];
    expect(metricsCoverageIncomplete(input, "node-a", START_MS, end23, 300)).toBe(false);
  });

  it("夏令时 25 小时窗口：分母按实际 300 桶算", () => {
    // 25h 本地日（夏令时调慢日）有 300 个 5 分钟桶；给了 276 桶：
    // 按实际窗口 276/300 = 0.92 不完整，按定死 24h 276/288 = 0.958 会误算完整。
    const fiveMin = 5 * 60 * 1000;
    const end25 = START_MS + 25 * HOUR;
    const input = [
      series(TRAFFIC_UP_METRIC, 300, START_MS, fiveMin, 276),
      series(TRAFFIC_DOWN_METRIC, 300, START_MS, fiveMin, 276),
    ];
    expect(metricsCoverageIncomplete(input, "node-a", START_MS, end25, 300)).toBe(true);
  });
});

describe("yesterdayWindow / liveFallbackRangeHours", () => {
  it("昨日窗口是连续两个本地 0 点（CI 为 UTC 时 24 小时）", () => {
    // todayStart 必须用 localDayStartMs 现算：写死的 +08:00 午夜在 UTC 运行时不是本地午夜。
    const todayStart = localDayStartMs(Date.parse("2026-11-06T12:00:00Z"));
    const { startMs, endMs } = yesterdayWindow(todayStart);
    expect(endMs).toBe(todayStart);
    expect(new Date(startMs).getHours()).toBe(0);
    expect(new Date(startMs).getMinutes()).toBe(0);
    expect(endMs - startMs).toBe(24 * 60 * 60 * 1000);
  });

  it("live 回落范围钳制到 25 小时保留期，不请求已被后端丢弃的数据", () => {
    const startMs = Date.parse("2026-11-05T00:00:00+08:00");
    // 当天 23 点：窗口起点距今 47h，旧算法要 48h，钳制到 25h。
    expect(
      liveFallbackRangeHours(startMs, Date.parse("2026-11-06T23:00:00+08:00")),
    ).toBe(25);
    // 当天 08 点：距起点 32h，旧算法要 33h，同样钳制到 25h。
    expect(
      liveFallbackRangeHours(startMs, Date.parse("2026-11-06T08:00:00+08:00")),
    ).toBe(25);
  });

  it("保留期内的短范围不钳制", () => {
    const now = Date.parse("2026-11-06T12:00:00+08:00");
    expect(liveFallbackRangeHours(now - 5 * 60 * 60 * 1000, now)).toBe(6);
  });
});

describe("fetchYesterdayBatch（快照优先、缺失回落 live）", () => {
  const signal = new AbortController().signal;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    resetYesterdaySnapshotCache();
  });

  it("快照有数时用快照、不发 live 查询", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          date: YESTERDAY_STR,
          nodes: [snapshotNode("node-a", 0.97)],
        }),
      })),
    );
    const result = await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    expect(result.source).toBe("snapshot");
    expect(result.byUuid["node-a"]?.stat.trafficDown).toBe(2000);
    expect(result.byUuid["node-a"]?.incomplete).toBe(false);
    expect(mockedGetTodayTrafficMetrics).not.toHaveBeenCalled();
  });

  it("快照取不到时回落 live metrics", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    );
    mockedGetTodayTrafficMetrics.mockResolvedValue({
      series: [
        {
          client: "node-a",
          metricKey: TRAFFIC_UP_METRIC,
          intervalSeconds: 300,
          points: [{ time: "2026-11-05T01:00:00+08:00", value: 500, count: 1 }],
        },
        {
          client: "node-a",
          metricKey: TRAFFIC_DOWN_METRIC,
          intervalSeconds: 300,
          points: [{ time: "2026-11-05T01:00:00+08:00", value: 700, count: 1 }],
        },
        // 今日总量改走 net.total 累计增量：总量由这两条序列的 counterDelta 得出。
        {
          client: "node-a",
          metricKey: NET_TOTAL_UP_METRIC,
          intervalSeconds: 300,
          points: [
            { time: "2026-11-05T00:00:00+08:00", value: 10000, count: 1 },
            { time: "2026-11-05T01:00:00+08:00", value: 10500, count: 1 },
          ],
        },
        {
          client: "node-a",
          metricKey: NET_TOTAL_DOWN_METRIC,
          intervalSeconds: 300,
          points: [
            { time: "2026-11-05T00:00:00+08:00", value: 20000, count: 1 },
            { time: "2026-11-05T01:00:00+08:00", value: 20700, count: 1 },
          ],
        },
      ],
      rangeStartMs: START_MS,
      rangeEndMs: END_MS,
      intervalSeconds: 300,
    });
    const result = await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    expect(result.source).toBe("metrics");
    expect(result.byUuid["node-a"]?.stat.trafficUp).toBe(500);
    expect(result.byUuid["node-a"]?.stat.trafficDown).toBe(700);
    expect(mockedGetTodayTrafficMetrics).toHaveBeenCalledTimes(1);
  });

  it("快照请求挂起 5 秒后超时、回落 live metrics", async () => {
    vi.useFakeTimers();
    try {
      // 挂起的 fetch：只在 signal abort 时 reject（模拟真实 fetch 被超时 abort 的行为）。
      vi.stubGlobal(
        "fetch",
        vi.fn(async (_input: unknown, init?: RequestInit) => {
          await new Promise<never>((_resolve, reject) => {
            init?.signal?.addEventListener(
              "abort",
              () => {
                const error = new Error("aborted");
                error.name = "AbortError";
                reject(error);
              },
              { once: true },
            );
          });
        }),
      );
      mockedGetTodayTrafficMetrics.mockResolvedValue({
        series: [
          {
            client: "node-a",
            metricKey: TRAFFIC_UP_METRIC,
            intervalSeconds: 300,
            points: [{ time: "2026-11-05T01:00:00+08:00", value: 500, count: 1 }],
          },
          {
            client: "node-a",
            metricKey: TRAFFIC_DOWN_METRIC,
            intervalSeconds: 300,
            points: [{ time: "2026-11-05T01:00:00+08:00", value: 700, count: 1 }],
          },
          // 今日总量改走 net.total 累计增量：总量由这两条序列的 counterDelta 得出。
          {
            client: "node-a",
            metricKey: NET_TOTAL_UP_METRIC,
            intervalSeconds: 300,
            points: [
              { time: "2026-11-05T00:00:00+08:00", value: 10000, count: 1 },
              { time: "2026-11-05T01:00:00+08:00", value: 10500, count: 1 },
            ],
          },
          {
            client: "node-a",
            metricKey: NET_TOTAL_DOWN_METRIC,
            intervalSeconds: 300,
            points: [
              { time: "2026-11-05T00:00:00+08:00", value: 20000, count: 1 },
              { time: "2026-11-05T01:00:00+08:00", value: 20700, count: 1 },
            ],
          },
        ],
        rangeStartMs: START_MS,
        rangeEndMs: END_MS,
        intervalSeconds: 300,
      });
      const promise = fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
      await vi.advanceTimersByTimeAsync(5_000);
      const result = await promise;
      expect(result.source).toBe("metrics");
      expect(result.byUuid["node-a"]?.stat.trafficUp).toBe(500);
      expect(mockedGetTodayTrafficMetrics).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("快照里缺的节点走 live 补、有的节点仍用快照", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          date: YESTERDAY_STR,
          nodes: [snapshotNode("node-a", 0.97)],
        }),
      })),
    );
    mockedGetTodayTrafficMetrics.mockResolvedValue({
      series: [
        {
          client: "node-b",
          metricKey: TRAFFIC_UP_METRIC,
          intervalSeconds: 300,
          points: [{ time: "2026-11-05T01:00:00+08:00", value: 300, count: 1 }],
        },
        {
          client: "node-b",
          metricKey: TRAFFIC_DOWN_METRIC,
          intervalSeconds: 300,
          points: [{ time: "2026-11-05T01:00:00+08:00", value: 400, count: 1 }],
        },
        // 今日总量改走 net.total 累计增量：总量由这两条序列的 counterDelta 得出。
        {
          client: "node-b",
          metricKey: NET_TOTAL_UP_METRIC,
          intervalSeconds: 300,
          points: [
            { time: "2026-11-05T00:00:00+08:00", value: 10000, count: 1 },
            { time: "2026-11-05T01:00:00+08:00", value: 10300, count: 1 },
          ],
        },
        {
          client: "node-b",
          metricKey: NET_TOTAL_DOWN_METRIC,
          intervalSeconds: 300,
          points: [
            { time: "2026-11-05T00:00:00+08:00", value: 20000, count: 1 },
            { time: "2026-11-05T01:00:00+08:00", value: 20400, count: 1 },
          ],
        },
      ],
      rangeStartMs: START_MS,
      rangeEndMs: END_MS,
      intervalSeconds: 300,
    });
    const result = await fetchYesterdayBatch(["node-a", "node-b"], START_MS, END_MS, signal);
    expect(result.byUuid["node-a"]?.source).toBe("snapshot");
    expect(result.byUuid["node-b"]?.source).toBe("metrics");
    // 快照与 live 混用时整批来源标 mixed，各节点以自己那条的 source 为准。
    expect(result.source).toBe("mixed");
    expect(result.byUuid["node-b"]?.stat.trafficUp).toBe(300);
    expect(mockedGetTodayTrafficMetrics).toHaveBeenCalledWith(
      ["node-b"],
      START_MS,
      END_MS,
      expect.objectContaining({ signal }),
    );
  });
});

describe("metricsCoverageIncomplete（上下行分开计数）", () => {
  function fullDaySeries(metricKey: string): TrafficMetricSeries {
    return {
      metricKey,
      client: "node-a",
      intervalSeconds: 300,
      points: Array.from({ length: 288 }, (_, index) => ({
        time: new Date(START_MS + index * 300_000).toISOString(),
        value: 100,
        count: 1,
      })),
    };
  }

  it("单向全缺时判不完整：上行满桶、下行零桶也不能顶到 95%", () => {
    expect(
      metricsCoverageIncomplete(
        [fullDaySeries(TRAFFIC_UP_METRIC)],
        "node-a",
        START_MS,
        END_MS,
      ),
    ).toBe(true);
  });

  it("上下行都满桶时判完整", () => {
    expect(
      metricsCoverageIncomplete(
        [fullDaySeries(TRAFFIC_UP_METRIC), fullDaySeries(TRAFFIC_DOWN_METRIC)],
        "node-a",
        START_MS,
        END_MS,
      ),
    ).toBe(false);
  });

  it("任一方向低于 95% 即判不完整", () => {
    const down = fullDaySeries(TRAFFIC_DOWN_METRIC);
    down.points = down.points.slice(0, 200);
    expect(
      metricsCoverageIncomplete(
        [fullDaySeries(TRAFFIC_UP_METRIC), down],
        "node-a",
        START_MS,
        END_MS,
      ),
    ).toBe(true);
  });
});

describe("recordsCoverageIncomplete（头部/尾部/中段/空记录）", () => {
  function loadRecord(timeMs: number): LoadRecord {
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
      time: new Date(timeMs).toISOString(),
    };
  }

  /** 5 分钟一格的整天记录，可按需挖掉一段。 */
  function dayRecords(skip?: (timeMs: number) => boolean): LoadRecord[] {
    const out: LoadRecord[] = [];
    for (let timeMs = START_MS - 300_000; timeMs <= END_MS; timeMs += 300_000) {
      if (skip?.(timeMs)) continue;
      out.push(loadRecord(timeMs));
    }
    return out;
  }

  it("records 为空判不完整：数据缺失，不是完整零流量", () => {
    expect(recordsCoverageIncomplete([], START_MS, END_MS)).toBe(true);
  });

  it("整天满桶判完整", () => {
    expect(recordsCoverageIncomplete(dayRecords(), START_MS, END_MS)).toBe(false);
  });

  it("中段挖掉 2 小时判不完整", () => {
    const holeStart = START_MS + 10 * 3_600_000;
    expect(
      recordsCoverageIncomplete(
        dayRecords((timeMs) => timeMs >= holeStart && timeMs < holeStart + 2 * 3_600_000),
        START_MS,
        END_MS,
      ),
    ).toBe(true);
  });

  it("尾部缺失（最晚一条比终点早 2 小时）判不完整", () => {
    expect(
      recordsCoverageIncomplete(dayRecords((timeMs) => timeMs >= END_MS - 2 * 3_600_000), START_MS, END_MS),
    ).toBe(true);
  });

  it("头部缺失（最早一条比起点晚 2 小时）判不完整", () => {
    expect(
      recordsCoverageIncomplete(dayRecords((timeMs) => timeMs < START_MS + 2 * 3_600_000), START_MS, END_MS),
    ).toBe(true);
  });
});

describe("fetchYesterdayBatch（失败节点带错误标记、来源按节点标）", () => {
  const signal = new AbortController().signal;

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  function noSnapshotFetch() {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })),
    );
  }

  function nodeRecord(timeMs: number, up: number, down: number): LoadRecord {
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
      net_total_up: up,
      net_total_down: down,
      process: 0,
      connections: 0,
      connections_udp: 0,
      client: "node-a",
      time: new Date(timeMs).toISOString(),
    };
  }

  it("records 回退部分失败：成功节点有数、失败节点进 errors，不静默丢弃", async () => {
    noSnapshotFetch();
    mockedGetTodayTrafficMetrics.mockRejectedValue(new Error("metrics down"));
    mockedFetchBatchedLoadRecords.mockResolvedValue([
      {
        uuid: "node-a",
        result: {
          status: "fulfilled",
          value: {
            count: 2,
            records: [
              nodeRecord(START_MS - 300_000, 100, 200),
              nodeRecord(START_MS + 300_000, 1100, 2200),
            ],
          },
        },
      },
      {
        uuid: "node-b",
        result: { status: "rejected", reason: new Error("records timeout") },
      },
    ]);
    const result = await fetchYesterdayBatch(["node-a", "node-b"], START_MS, END_MS, signal);
    expect(result.source).toBe("records");
    expect(result.byUuid["node-a"]?.stat.trafficUp).toBe(1000);
    expect(result.byUuid["node-b"]).toBeUndefined();
    expect(result.errors?.["node-b"]).toMatch("records timeout");
    expect(result.errors?.["node-a"]).toBeUndefined();
  });

  it("live 全失败但快照有数：快照部分照常返回、失败节点进 errors", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({
          date: YESTERDAY_STR,
          nodes: [snapshotNode("node-a", 0.97)],
        }),
      })),
    );
    mockedGetTodayTrafficMetrics.mockRejectedValue(new Error("metrics down"));
    mockedFetchBatchedLoadRecords.mockRejectedValue(new Error("records down"));
    const result = await fetchYesterdayBatch(["node-a", "node-b"], START_MS, END_MS, signal);
    expect(result.source).toBe("snapshot");
    expect(result.byUuid["node-a"]?.stat.trafficDown).toBe(2000);
    expect(result.errors?.["node-b"]).toMatch("records down");
  });
});

describe("fetchYesterdaySnapshot 去重（详情页 + 弹窗各实例不再各发一次）", () => {
  const signal = new AbortController().signal;

  // 前面的 describe（失败节点带错误标记）也会拉快照成功、留下 60 秒缓存；
  // 本组每个用例开始前先清，否则并发用例命中缓存、fetch 一次也不发。
  beforeEach(() => {
    resetYesterdaySnapshotCache();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    resetYesterdaySnapshotCache();
  });

  it("并发调用共享同一份在途请求，只发一次 fetch", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        date: YESTERDAY_STR,
        nodes: [snapshotNode("node-a", 0.97)],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    const [first, second] = await Promise.all([
      fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal),
      fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal),
    ]);
    expect(first.byUuid["node-a"]?.source).toBe("snapshot");
    expect(second.byUuid["node-a"]?.source).toBe("snapshot");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("60 秒内的顺序调用命中缓存，不再重发", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        date: YESTERDAY_STR,
        nodes: [snapshotNode("node-a", 0.97)],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("缓存清空后再次调用重新拉取", async () => {
    const fetchMock = vi.fn(async () => ({
      ok: true,
      json: async () => ({
        date: YESTERDAY_STR,
        nodes: [snapshotNode("node-a", 0.97)],
      }),
    }));
    vi.stubGlobal("fetch", fetchMock);
    await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    resetYesterdaySnapshotCache();
    await fetchYesterdayBatch(["node-a"], START_MS, END_MS, signal);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe("昨日快照共享请求的取消", () => {
  beforeEach(() => resetYesterdaySnapshotCache());
  afterEach(() => {
    vi.unstubAllGlobals();
    resetYesterdaySnapshotCache();
  });

  it("首个调用方取消只结束自己，其余调用方仍拿到快照", async () => {
    let respond: (value: unknown) => void = () => undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(
        (_url: string, init?: RequestInit) =>
          new Promise((resolve, reject) => {
            respond = resolve;
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      ),
    );
    const first = new AbortController();
    const cancelled = fetchYesterdaySnapshot(first.signal);
    const waiting = fetchYesterdaySnapshot(new AbortController().signal);
    const cancelledCheck = expect(cancelled).rejects.toMatchObject({ name: "AbortError" });
    first.abort(new DOMException("unmounted", "AbortError"));
    respond({
      ok: true,
      json: async () => ({
        version: 1,
        date: YESTERDAY_STR,
        nodes: [snapshotNode("node-a", 0.97)],
      }),
    });
    await cancelledCheck;
    expect((await waiting)?.nodes[0]?.uuid).toBe("node-a");
  });
});

describe("fetchYesterdaySamePeriodBatch（昨日同时段）", () => {
  const signal = new AbortController().signal;
  const SP_START = START_MS;
  const SP_END = START_MS + 2 * 3600_000; // 昨日 00:00–02:00，24 个 5 分钟桶
  const pointsFor = (count: number, value: number) =>
    Array.from({ length: count }, (_, index) => ({
      time: new Date(SP_START + index * 300_000).toISOString(),
      value,
      count: 1,
    }));
  const series = (uuid: string, count: number): TrafficMetricSeries[] => [
    { client: uuid, metricKey: TRAFFIC_UP_METRIC, intervalSeconds: 300, points: pointsFor(count, 10) },
    { client: uuid, metricKey: TRAFFIC_DOWN_METRIC, intervalSeconds: 300, points: pointsFor(count, 20) },
  ];

  beforeEach(() => {
    resetSamePeriodAvailability();
    mockedGetTodayTrafficMetrics.mockReset();
  });

  it("覆盖完整的节点标完整、覆盖不足的标不完整，数值按窗口汇总", async () => {
    mockedGetTodayTrafficMetrics.mockResolvedValue({
      series: [...series("node-a", 24), ...series("node-b", 6)],
      rangeStartMs: SP_START,
      rangeEndMs: SP_END,
      intervalSeconds: 300,
    });
    const result = await fetchYesterdaySamePeriodBatch(["node-a", "node-b"], SP_START, SP_END, signal);
    expect(mockedGetTodayTrafficMetrics).toHaveBeenCalledWith(["node-a", "node-b"], SP_START, SP_END, expect.anything());
    expect(result.byUuid["node-a"]?.incomplete).toBe(false);
    expect(result.byUuid["node-a"]?.stat.hasSamples).toBe(true);
    expect(result.byUuid["node-b"]?.incomplete).toBe(true);
  });

  it("查询失败时返回空结果（调用方按进度折算），不抛错", async () => {
    mockedGetTodayTrafficMetrics.mockRejectedValue(new Error("boom"));
    const result = await fetchYesterdaySamePeriodBatch(["node-a"], SP_START, SP_END, signal);
    expect(result.byUuid).toEqual({});
  });

  it("刚过 0 点窗口不足 30 分钟时不查询，也不会把当天记成不可用", async () => {
    const result = await fetchYesterdaySamePeriodBatch(["node-a"], SP_START, SP_START + 25 * 60_000, signal);
    expect(result.byUuid).toEqual({});
    expect(mockedGetTodayTrafficMetrics).not.toHaveBeenCalled();
  });

  it("窗口为空时不发请求", async () => {
    const result = await fetchYesterdaySamePeriodBatch(["node-a"], SP_START, SP_START, signal);
    expect(result.byUuid).toEqual({});
    expect(mockedGetTodayTrafficMetrics).not.toHaveBeenCalled();
  });
});
