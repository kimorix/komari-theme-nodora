import { describe, expect, it } from "vitest";
import {
  compareTraffic,
  describeTrafficCompare,
  formatTrafficCompare,
  pickTopTrafficNode,
} from "@/utils/trafficCompare";

describe("compareTraffic", () => {
  it("今日多于昨日为 up，百分比按昨日为基数", () => {
    expect(compareTraffic(150, 100)).toEqual({ pct: 50, direction: "up" });
  });

  it("今日少于昨日为 down", () => {
    const result = compareTraffic(25, 100);
    expect(result.direction).toBe("down");
    expect(result.pct).toBe(-75);
  });

  it("变化不足 0.5% 视为持平", () => {
    expect(compareTraffic(1004, 1000).direction).toBe("flat");
    expect(compareTraffic(996, 1000).direction).toBe("flat");
    expect(compareTraffic(1005, 1000).direction).toBe("up");
  });

  it("昨日为 0：今日也为 0 是持平，否则不给百分比", () => {
    expect(compareTraffic(0, 0)).toEqual({ pct: 0, direction: "flat" });
    expect(compareTraffic(10, 0)).toEqual({ pct: null, direction: "none" });
  });

  it("无效输入返回 none", () => {
    expect(compareTraffic(null, 100).direction).toBe("none");
    expect(compareTraffic(100, undefined).direction).toBe("none");
    expect(compareTraffic(Number.NaN, 100).direction).toBe("none");
    expect(compareTraffic(-1, 100).direction).toBe("none");
    expect(compareTraffic(100, Number.POSITIVE_INFINITY).direction).toBe("none");
  });
});

describe("formatTrafficCompare", () => {
  it("10% 以内保留 1 位小数，整数去掉 .0", () => {
    expect(formatTrafficCompare(compareTraffic(105.25, 100))).toBe("+5.3%");
    expect(formatTrafficCompare(compareTraffic(105, 100))).toBe("+5%");
    expect(formatTrafficCompare(compareTraffic(92, 100))).toBe("-8%");
  });

  it("10% 以上取整，超大封顶", () => {
    expect(formatTrafficCompare(compareTraffic(212.6, 100))).toBe("+113%");
    expect(formatTrafficCompare(compareTraffic(30, 100))).toBe("-70%");
    expect(formatTrafficCompare(compareTraffic(100_000, 10))).toBe("+999%+");
  });

  it("持平与不可比", () => {
    expect(formatTrafficCompare(compareTraffic(100, 100))).toBe("持平");
    expect(formatTrafficCompare(compareTraffic(5, 0))).toBe("—");
  });
});

describe("describeTrafficCompare", () => {
  it("说明今日只截至目前，不完整时不作对比", () => {
    expect(describeTrafficCompare(compareTraffic(150, 100))).toContain("今日截至目前");
    expect(describeTrafficCompare(compareTraffic(150, 100))).toContain("+50%");
    expect(describeTrafficCompare(compareTraffic(150, 100), { incomplete: true })).toContain(
      "不完整",
    );
    expect(describeTrafficCompare(compareTraffic(5, 0), { yesterdayZero: true })).toContain(
      "昨日为 0",
    );
  });
});

describe("pickTopTrafficNode", () => {
  it("取上下行合计最多的节点，跳过无采样与 0", () => {
    const top = pickTopTrafficNode([
      { uuid: "a", trafficUp: 10, trafficDown: 20, hasSamples: true },
      { uuid: "b", trafficUp: 5, trafficDown: 40, hasSamples: true },
      { uuid: "c", trafficUp: 999, trafficDown: 999, hasSamples: false },
      { uuid: "d", trafficUp: 0, trafficDown: 0, hasSamples: true },
    ]);
    expect(top).toMatchObject({ uuid: "b", total: 45, incomplete: false, othersIncomplete: false });
  });

  it("并列取先出现的", () => {
    const top = pickTopTrafficNode([
      { uuid: "a", trafficUp: 10, trafficDown: 10, hasSamples: true },
      { uuid: "b", trafficUp: 15, trafficDown: 5, hasSamples: true },
    ]);
    expect(top?.uuid).toBe("a");
  });

  it("标注自身或其它节点数据不完整", () => {
    expect(
      pickTopTrafficNode([
        { uuid: "a", trafficUp: 10, trafficDown: 10, hasSamples: true, incomplete: true },
      ]),
    ).toMatchObject({ incomplete: true, othersIncomplete: false });
    expect(
      pickTopTrafficNode([
        { uuid: "a", trafficUp: 100, trafficDown: 10, hasSamples: true },
        { uuid: "b", trafficUp: 1, trafficDown: 1, hasSamples: true, incomplete: true },
      ]),
    ).toMatchObject({ uuid: "a", incomplete: false, othersIncomplete: true });
  });

  it("没有可用数据返回 null", () => {
    expect(pickTopTrafficNode([])).toBeNull();
    expect(
      pickTopTrafficNode([{ uuid: "a", trafficUp: 0, trafficDown: 0, hasSamples: false }]),
    ).toBeNull();
  });
});
