import { describe, expect, it } from "vitest";
import { summarizeYesterday, type YesterdaySummaryEntry } from "@/utils/yesterdaySummary";

function entry(
  name: string,
  today: [number, number] | null,
  yesterday: [number, number] | null,
  incomplete = false,
): YesterdaySummaryEntry {
  return {
    name,
    today: { trafficUp: today?.[0] ?? 0, trafficDown: today?.[1] ?? 0, hasSamples: today != null },
    yesterday: yesterday
      ? { stat: { trafficUp: yesterday[0], trafficDown: yesterday[1], hasSamples: true }, incomplete }
      : null,
  };
}

describe("summarizeYesterday", () => {
  it("不完整的节点计入昨日总量但不进对比，并记下名字", () => {
    const result = summarizeYesterday([
      entry("A", [10, 20], [30, 40]),
      entry("B", [1, 2], [3, 4], true),
      entry("C", [5, 5], [6, 6]),
    ]);
    expect(result.up).toBe(39);
    expect(result.down).toBe(50);
    expect(result.sampled).toBe(3);
    expect(result.incompleteNames).toEqual(["B"]);
    expect(result.compare).toEqual({
      todayUp: 15,
      todayDown: 25,
      yesterdayUp: 36,
      yesterdayDown: 46,
      nodes: 2,
    });
  });

  it("今日无采样的节点不进对比，昨日无数据的节点完全跳过", () => {
    const result = summarizeYesterday([entry("A", null, [30, 40]), entry("B", [1, 1], null)]);
    expect(result.sampled).toBe(1);
    expect(result.compare.nodes).toBe(0);
    expect(result.incompleteNames).toEqual([]);
  });
});
