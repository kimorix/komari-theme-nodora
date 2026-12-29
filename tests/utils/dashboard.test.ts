import { describe, expect, it } from "vitest";
import { hourlyRates, percentage, resourceLabel, summarizeResources } from "@/utils/dashboard";
import { HOUR_MS, MINUTE_MS } from "@/utils/time";

describe("首页总览", () => {
  it("跨日按分钟汇总，每台节点只取最新一条，排除窗口外与无效时间", () => {
    const end = Date.UTC(2026, 11, 28, 0, 15);
    const start = end - HOUR_MS;
    const point = (timeMs: number, up: number) => ({ timeMs, up, down: up * 2 });
    expect(
      hourlyRates(
        {
          a: [point(end, 1), point(start + 4, 3), point(start, 5), point(end + 1, 7)],
          b: [point(start - 1, 8), point(start + 1, 4), point(start + MINUTE_MS, 9), point(NaN, 1)],
        },
        end,
      ),
    ).toEqual([point(start + 4, 7), point(start + MINUTE_MS, 9), point(end, 1)]);
    expect(hourlyRates({}, end)).toEqual([]);
  });
  it("离线和待上报节点只计入总核心数，容量按总量计算", () => {
    const metrics = {
      online: true,
      cpuPct: 20,
      ramUsed: 1,
      ramTotal: 2,
      diskUsed: 4,
      diskTotal: 5,
      connectionsTcp: 7,
      connectionsUdp: 2,
      process: 6,
    };
    const result = summarizeResources([
      { cores: 4, metrics },
      { cores: 2, metrics: { ...metrics, cpuPct: 60, ramTotal: 8 } },
      { cores: 8, metrics: { ...metrics, online: false } },
      { cores: 1 },
    ]);
    expect(result).toEqual({
      count: 2,
      cores: 15,
      onlineCores: 6,
      cpu: 40,
      ram: 2,
      ramTotal: 10,
      disk: 8,
      diskTotal: 10,
      tcp: 14,
      udp: 4,
      processes: 12,
    });
    expect(percentage(result.ram, result.ramTotal)).toBe(20);
    expect(summarizeResources([]).count).toBe(0);
  });
  it("无容量时不伪造百分比，单位跟随总容量", () => {
    expect(percentage(0, 0)).toBeNull();
    expect(resourceLabel(0, 0)).toBe("—");
    expect(resourceLabel(1024 ** 2, 512 * 1024 ** 2)).toBe("1 / 512 MB");
    expect(resourceLabel(398.4 * 1024 ** 3, 480 * 1024 ** 3)).toBe("398 / 480 GB");
    expect(resourceLabel(512 * 1024 ** 3, 1024 ** 4)).toBe("0.5 / 1 TB");
  });
});
