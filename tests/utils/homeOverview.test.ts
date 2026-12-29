import { describe, expect, it } from "vitest";
import { summarizeOverviewNodes } from "@/utils/homeOverview";

describe("summarizeOverviewNodes", () => {
  it("离线节点残留的最后速率不计入实时带宽", () => {
    expect(
      summarizeOverviewNodes([
        { online: true, netUp: 100, netDown: 200 },
        { online: false, netUp: 9_000, netDown: 8_000 },
      ]),
    ).toEqual({ totalNodes: 2, onlineNodes: 1, offlineNodes: 1, netUp: 100, netDown: 200 });
  });

  it("状态未知的节点计入总数，但不算在线也不算离线", () => {
    expect(summarizeOverviewNodes([{ online: null, netUp: 0, netDown: 0 }])).toEqual({
      totalNodes: 1,
      onlineNodes: 0,
      offlineNodes: 0,
      netUp: 0,
      netDown: 0,
    });
  });

  it("没有节点时全部为 0", () => {
    expect(summarizeOverviewNodes([])).toEqual({
      totalNodes: 0,
      onlineNodes: 0,
      offlineNodes: 0,
      netUp: 0,
      netDown: 0,
    });
  });
});
