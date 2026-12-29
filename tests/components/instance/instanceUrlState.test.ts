import { describe, expect, it } from "vitest";
import {
  formatRangeParam,
  formatRegionLabel,
  parseInstanceTab,
  parseRangeParam,
  pickRange,
  readHomeFilters,
} from "@/components/instance/instanceUrlState";
import { resolveSiblings, type SwitchableNode } from "@/components/instance/useSwitchableNodes";

describe("instance url state", () => {
  it("round-trips ranges", () => {
    for (const hours of [0, 1, 4, 24, 168, 720]) {
      expect(parseRangeParam(formatRangeParam(hours))).toBe(hours);
    }
    expect(formatRangeParam(24)).toBe("24h");
    expect(formatRangeParam(168)).toBe("7d");
    expect(formatRangeParam(0)).toBe("live");
  });

  it("rejects invalid values", () => {
    expect(parseRangeParam("abc")).toBeNull();
    expect(parseRangeParam("-4h")).toBeNull();
    expect(parseInstanceTab("foo")).toBeNull();
    expect(parseInstanceTab("PING")).toBe("ping");
    expect(pickRange("5h", [{ value: 1 }, { value: 4 }])).toBeNull();
    expect(pickRange("4h", [{ value: 1 }, { value: 4 }])).toBe(4);
  });

  it("reads home filters", () => {
    expect(readHomeFilters("?group=%E7%94%9F%E4%BA%A7&region=jp&mock=1")).toEqual({
      group: "生产",
      region: "JP",
    });
    expect(readHomeFilters("?group=__all__")).toEqual({ group: null, region: null });
    expect(formatRegionLabel("JP")).toBe("🇯🇵 JP");
  });
});

describe("resolveSiblings", () => {
  const node = (uuid: string, group = "", region = ""): SwitchableNode => ({
    uuid,
    name: uuid,
    group,
    region,
    online: true,
  });
  const nodes = [node("a", "prod", "🇯🇵"), node("b", "dev"), node("c", "prod", "🇯🇵"), node("d")];

  it("cycles through all nodes", () => {
    const r = resolveSiblings(nodes, "a", null);
    expect(r.prev?.uuid).toBe("d");
    expect(r.next?.uuid).toBe("b");
    expect(r.index).toBe(0);
  });

  it("stays inside the home filter when the current node matches", () => {
    const r = resolveSiblings(nodes, "c", { group: "prod", region: null });
    expect(r.list.map((n) => n.uuid)).toEqual(["a", "c"]);
    expect(r.next?.uuid).toBe("a");
  });

  it("falls back to all nodes when the filter does not include the current node", () => {
    const r = resolveSiblings(nodes, "b", { group: "prod", region: null });
    expect(r.list).toHaveLength(4);
  });
});
