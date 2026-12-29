import { describe, expect, it } from "vitest";
import {
  parseYesterdayTopSnapshot,
  SNAPSHOT_COVERAGE_THRESHOLD,
  snapshotMatchesYesterday,
  yesterdayDateString,
  yesterdayDateStringInTimezone,
} from "@/utils/yesterdayTopSnapshot";

describe("parseYesterdayTopSnapshot", () => {
  it("昨日不完整阈值与现算口径统一为 0.95（小于 95% 不完整）", () => {
    expect(SNAPSHOT_COVERAGE_THRESHOLD).toBe(0.95);
    // 同一份快照 coverage 0.96–0.97 时，轮播与详情页/列表/弹窗都判完整。
    for (const coverage of [0.95, 0.96, 0.97]) {
      expect(coverage < SNAPSHOT_COVERAGE_THRESHOLD).toBe(false);
    }
    expect(0.949 < SNAPSHOT_COVERAGE_THRESHOLD).toBe(true);
  });
  it("接受服务端快照的正常形状", () => {
    const snapshot = parseYesterdayTopSnapshot({
      version: 1,
      date: "2026-11-04",
      nodes: [
        {
          uuid: "node-a",
          trafficUp: 100,
          trafficDown: 200,
          coverage: 0.9965,
          hasSamples: true,
        },
      ],
    });
    expect(snapshot?.date).toBe("2026-11-04");
    expect(snapshot?.nodes).toHaveLength(1);
    expect(snapshot?.nodes[0].coverage).toBe(0.9965);
  });

  it("coverage 非法时跳过该节点、不用其流量数，好节点照常解析", () => {
    const snapshot = parseYesterdayTopSnapshot({
      date: "2026-11-04",
      nodes: [
        { uuid: "node-a", trafficUp: 100, trafficDown: 200, coverage: 0.97, hasSamples: true },
        // 越界 / 负数 / 非数 / 字符串 / 缺失：脏 coverage 不再静默置 0 继续用。
        { uuid: "bad-high", trafficUp: 1, trafficDown: 1, coverage: 1.2 },
        { uuid: "bad-low", trafficUp: 1, trafficDown: 1, coverage: -0.1 },
        { uuid: "bad-nan", trafficUp: 1, trafficDown: 1, coverage: Number.NaN },
        { uuid: "bad-str", trafficUp: 1, trafficDown: 1, coverage: "0.9" },
        { uuid: "bad-missing", trafficUp: 1, trafficDown: 1 },
        { uuid: "node-b", trafficUp: 300, trafficDown: 400, coverage: 0.96, hasSamples: true },
      ],
    });
    expect(snapshot?.nodes.map((node) => node.uuid)).toEqual(["node-a", "node-b"]);
  });

  it("坏节点只跳过该节点、好节点照常解析，不再整文件丢弃", () => {
    const snapshot = parseYesterdayTopSnapshot({
      date: "2026-11-04",
      nodes: [
        { uuid: "node-a", trafficUp: 100, trafficDown: 200, coverage: 0.97, hasSamples: true },
        { uuid: "", trafficUp: 1, trafficDown: 1 },
        { uuid: "node-b", trafficUp: -1, trafficDown: 0 },
        { uuid: "node-c", trafficUp: Number.NaN, trafficDown: 0 },
        "not-an-object",
        { uuid: "node-d", trafficUp: 300, trafficDown: 400, coverage: 0.96, hasSamples: true },
      ],
    });
    expect(snapshot?.nodes.map((node) => node.uuid)).toEqual(["node-a", "node-d"]);
  });

  it("不存在的日期判非法、整文件丢弃", () => {
    const goodNode = { uuid: "node-a", trafficUp: 1, trafficDown: 1, coverage: 0.99 };
    for (const date of ["2026-13-45", "2026-02-30", "2026-00-10", "2026-04-31"]) {
      expect(parseYesterdayTopSnapshot({ date, nodes: [goodNode] })).toBeNull();
    }
    // 闰年 2 月 29 日合法、平年非法。
    expect(
      parseYesterdayTopSnapshot({ date: "2024-02-29", nodes: [goodNode] })?.date,
    ).toBe("2024-02-29");
    expect(parseYesterdayTopSnapshot({ date: "2026-02-29", nodes: [goodNode] })).toBeNull();
  });

  it("顶层结构非法或没有任何可用节点时才返回 null、调用方回退现算", () => {
    expect(parseYesterdayTopSnapshot(null)).toBeNull();
    expect(parseYesterdayTopSnapshot({ date: "11-04", nodes: [] })).toBeNull();
    expect(parseYesterdayTopSnapshot({ date: "2026-11-04", nodes: "nope" })).toBeNull();
    expect(parseYesterdayTopSnapshot({ date: "2026-11-04", nodes: [] })).toBeNull();
    expect(
      parseYesterdayTopSnapshot({
        date: "2026-11-04",
        nodes: [{ uuid: "node-a", trafficUp: -1, trafficDown: 0, coverage: 0.9 }],
      }),
    ).toBeNull();
    expect(
      parseYesterdayTopSnapshot({
        date: "2026-11-04",
        nodes: [{ uuid: "node-a", trafficUp: 1, trafficDown: 1, coverage: 1.5 }],
      }),
    ).toBeNull();
    expect(parseYesterdayTopSnapshot({ date: "2026-11-04", nodes: [] })).toBeNull();
  });
});

describe("snapshotMatchesYesterday（快照按服务端时区比对）", () => {
  it("快照无 timezone 字段时按北京时间算昨日：UTC 23:30 仍命中 11-05 的快照", () => {
    // 2026-11-05T23:30Z：UTC 的昨日是 11-04，北京时间已是 11-06 07:30、昨日是 11-05。
    const endMs = Date.parse("2026-11-05T23:30:00Z");
    expect(snapshotMatchesYesterday({ date: "2026-11-05", nodes: [] }, endMs)).toBe(true);
    expect(snapshotMatchesYesterday({ date: "2026-11-04", nodes: [] }, endMs)).toBe(false);
  });

  it("快照带 timezone 字段时按该时区算", () => {
    const endMs = Date.parse("2026-11-05T23:30:00Z");
    expect(
      snapshotMatchesYesterday({ date: "2026-11-04", nodes: [], timezone: "UTC" }, endMs),
    ).toBe(true);
    expect(
      snapshotMatchesYesterday({ date: "2026-11-05", nodes: [], timezone: "UTC" }, endMs),
    ).toBe(false);
  });

  it("yesterdayDateStringInTimezone 不依赖浏览器本地时区", () => {
    const nowMs = Date.parse("2026-11-05T23:30:00Z");
    expect(yesterdayDateStringInTimezone(nowMs, "Asia/Shanghai")).toBe("2026-11-05");
    expect(yesterdayDateStringInTimezone(nowMs, "UTC")).toBe("2026-11-04");
  });

  it("parse 接受可选的 timezone / generatedAt 字段，老格式快照也不算坏", () => {
    const snapshot = parseYesterdayTopSnapshot({
      date: "2026-11-04",
      timezone: "Asia/Shanghai",
      generatedAt: Date.parse("2026-11-05T00:10:00+08:00"),
      nodes: [{ uuid: "node-a", trafficUp: 1, trafficDown: 1, coverage: 0.99 }],
    });
    expect(snapshot?.timezone).toBe("Asia/Shanghai");
    expect(snapshot?.generatedAt).toBe(Date.parse("2026-11-05T00:10:00+08:00"));
    expect(parseYesterdayTopSnapshot({ date: "2026-11-04", nodes: [] })?.timezone).toBeUndefined();
  });
});

describe("yesterdayDateString", () => {
  // 快照 date 是北京时间的日期：断言用固定 nowMs 写死期望值，不依赖运行时区，
  // CI 跑 UTC 也成立；其中 23:30Z 一例是分水岭——北京时间已是次日 07:30，
  // 本地时区算法会错算成前一天。
  it("取北京时间（Asia/Shanghai）的昨日日期，与访客本地时区无关", () => {
    // 北京时间 11-05 00:30 → 昨日 11-04。
    expect(yesterdayDateString(Date.parse("2026-11-05T00:30:00+08:00"))).toBe("2026-11-04");
    // UTC 11-05 12:00 = 北京时间 11-05 20:00 → 昨日 11-04。
    expect(yesterdayDateString(Date.parse("2026-11-05T12:00:00Z"))).toBe("2026-11-04");
    // UTC 11-05 23:30 = 北京时间 11-06 07:30 → 昨日 11-05（本地 UTC 算法会得 11-04）。
    expect(yesterdayDateString(Date.parse("2026-11-05T23:30:00Z"))).toBe("2026-11-05");
    // 美东 11-06 00:30 = 北京时间 11-06 13:30 → 昨日 11-05。
    expect(yesterdayDateString(Date.parse("2026-11-06T00:30:00-05:00"))).toBe("2026-11-05");
    // 北京时间 11-06 00:30（午夜刚过）→ 昨日 11-05。
    expect(yesterdayDateString(Date.parse("2026-11-06T00:30:00+08:00"))).toBe("2026-11-05");
  });
});
