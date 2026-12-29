import { describe, expect, it } from "vitest";
import {
  createHomepageMultiPingTaskOverride,
  detectPingTaskCarrier,
  findIncompleteHomepageMultiPingNodeTaskIds,
  matchCarrierPingTasks,
  normalizeHomepageMultiPingNodeLabels,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  invertHomepagePingTaskBindings,
  hasHomepagePingTaskBinding,
  normalizeHomepagePingTaskBindings,
  resolveHomepageMultiPingNodeLabel,
  resolveHomepagePingSelections,
  resolveHomepageMultiPingTaskIds,
  resolveHomepageMultiPingTaskSource,
} from "@/utils/pingTasks";

describe("homepage ping task bindings", () => {
  it("accepts only positive decimal safe integers", () => {
    expect(
      normalizeHomepagePingTaskBindings({
        "1e3": ["exponent"],
        "1.5": ["fraction"],
        "0x10": ["hex"],
        "9007199254740992": ["unsafe"],
        "42": ["valid"],
      }),
    ).toEqual({ "42": ["valid"] });
  });

  it("merges IDs that normalize to the same decimal integer", () => {
    expect(
      normalizeHomepagePingTaskBindings({
        "01": ["node-a", "node-b"],
        "1": ["node-b", "node-c"],
      }),
    ).toEqual({ "1": ["node-b", "node-c", "node-a"] });
  });

  it("inverts normalized bindings and gives the lowest task ID precedence", () => {
    expect(
      invertHomepagePingTaskBindings({
        "02": ["node-a"],
        "1": ["node-a", "node-b"],
      }),
    ).toEqual(
      new Map([
        ["node-a", 1],
        ["node-b", 1],
      ]),
    );
  });

  it("reuses the inverted binding index for a stable bindings object", () => {
    const bindings = { "8": ["node-a"], "9": ["node-b"] };
    expect(invertHomepagePingTaskBindings(bindings)).toBe(
      invertHomepagePingTaskBindings(bindings),
    );
  });

  it("reports a binding before overview data has loaded", () => {
    const bindings = { "8": ["node-a"], "9": ["node-b"] };
    expect(hasHomepagePingTaskBinding("node-a", bindings)).toBe(true);
    expect(hasHomepagePingTaskBinding("node-c", bindings)).toBe(false);
  });

  it("normalizes the global three-task selection in display order", () => {
    expect(normalizeHomepageMultiPingTaskIds(["3", 1, 3, 2, 4])).toEqual([3, 1, 2]);
  });

  it("keeps only complete per-node three-task overrides", () => {
    expect(
      normalizeHomepageMultiPingNodeTaskIds({
        " node-a ": [3, 1, 2],
        "node-b": [1, 1, 2],
        "node-c": ["4", "5", "6", "7"],
        "": [1, 2, 3],
      }),
    ).toEqual({
      "node-a": [3, 1, 2],
      "node-c": [4, 5, 6],
    });
  });

  it("prefers a node override and otherwise inherits the global order", () => {
    const overrides = { "node-a": [7, 8, 9] };
    expect(resolveHomepageMultiPingTaskIds("node-a", [1, 2, 3], overrides)).toEqual([
      7, 8, 9,
    ]);
    expect(resolveHomepageMultiPingTaskIds("node-b", [1, 2, 3], overrides)).toEqual([
      1, 2, 3,
    ]);
  });

  it("initializes an override once without replacing an existing selection", () => {
    expect(
      createHomepageMultiPingTaskOverride(undefined, [1, 2, 3], [2, 3, 4, 5]),
    ).toEqual([2, 3, 4]);
    expect(
      createHomepageMultiPingTaskOverride([4, 5, 6], [1, 2, 3], [1, 2, 3, 4, 5, 6]),
    ).toBeNull();
    expect(
      createHomepageMultiPingTaskOverride(undefined, [1, 2, 3], [1, 2]),
    ).toBeNull();
  });

  it("uses multi-ping when available and falls back to each node's single binding", () => {
    const multiSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
      [3, 1, 2],
    );

    expect(multiSelections.singleTaskIdsByClient).toEqual(new Map());
    expect(multiSelections.multiTaskIdsByClient).toEqual(
      new Map([
        ["node-a", [3, 1, 2]],
        ["node-b", [3, 1, 2]],
      ]),
    );
    expect(multiSelections.requestedTaskIdsByClient).toEqual(
      multiSelections.multiTaskIdsByClient,
    );

    const singleSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
    );
    expect(singleSelections.singleTaskIdsByClient).toEqual(
      new Map([
        ["node-a", [8]],
        ["node-b", [9]],
      ]),
    );
    expect(singleSelections.multiTaskIdsByClient).toEqual(new Map());
    expect(singleSelections.requestedTaskIdsByClient).toEqual(
      singleSelections.singleTaskIdsByClient,
    );

    const mixedSelections = resolveHomepagePingSelections(
      ["node-a", "node-b"],
      { "8": ["node-a"], "9": ["node-b"] },
      [],
      { "node-a": [3, 1, 2] },
    );
    expect(mixedSelections.multiTaskIdsByClient).toEqual(
      new Map([["node-a", [3, 1, 2]]]),
    );
    expect(mixedSelections.singleTaskIdsByClient).toEqual(
      new Map([["node-b", [9]]]),
    );
  });
});

describe("carrier ping task matching (F055)", () => {
  it("matches telecom / unicom / mobile by Chinese task names in slot order", () => {
    expect(
      matchCarrierPingTasks([
        { id: 9, name: "其他探针" },
        { id: 1, name: "中国电信", target: "电信探针" },
        { id: 2, name: "中国联通", target: "联通探针" },
        { id: 3, name: "中国移动", target: "移动探针" },
      ]),
    ).toEqual([1, 2, 3]);
  });

  it("does not silently fill when the first three tasks are not carrier tasks", () => {
    expect(
      matchCarrierPingTasks([
        { id: 1, name: "香港探针" },
        { id: 2, name: "新加坡探针" },
        { id: 3, name: "东京探针" },
      ]),
    ).toBeNull();
    // 缺一个运营商也不填:不能拿别的任务顶替移动槽位。
    expect(
      matchCarrierPingTasks([
        { id: 1, name: "中国电信" },
        { id: 2, name: "中国联通" },
        { id: 3, name: "香港探针" },
      ]),
    ).toBeNull();
  });

  it("recognizes carrier names in English and line codes in the task name", () => {
    expect(detectPingTaskCarrier({ name: "Telecom CN2 GIA" })).toBe("ct");
    expect(detectPingTaskCarrier({ name: "9929 线路" })).toBe("cu");
    expect(detectPingTaskCarrier({ name: "CMIN2" })).toBe("cm");
    expect(detectPingTaskCarrier({ name: "Unicom" })).toBe("cu");
    expect(detectPingTaskCarrier({ name: "香港探针", target: "8.8.8.8" })).toBeNull();
    // 目标里的数字串不认线路代号:IP 里出现 163 也不能算电信。
    expect(detectPingTaskCarrier({ name: "探针", target: "203.0.113.163" })).toBeNull();
  });
});

describe("per-node override fallback (F056)", () => {
  it("lists incomplete per-node overrides that normalize drops", () => {
    expect(
      findIncompleteHomepageMultiPingNodeTaskIds({
        "node-a": [1, 2, 3],
        "node-b": [1, 2],
        "node-c": [1, 1],
        "node-d": [],
        "node-e": [1, 2, 3, 4],
      }),
    ).toEqual(["node-b", "node-c"]);
  });

  it("distinguishes node override from inherited global tasks", () => {
    expect(
      resolveHomepageMultiPingTaskSource("node-a", [1, 2, 3], {
        "node-a": [7, 8, 9],
      }),
    ).toEqual({ taskIds: [7, 8, 9], source: "node", hasNodeOverride: true });
    // 没有逐台覆盖时明确是继承全局,不是逐台配置。
    expect(
      resolveHomepageMultiPingTaskSource("node-b", [1, 2, 3], {
        "node-a": [7, 8, 9],
      }),
    ).toEqual({ taskIds: [1, 2, 3], source: "global", hasNodeOverride: false });
    // 逐台覆盖不完整(只有两项)时同样回落全局,且标记为无逐台覆盖。
    expect(
      resolveHomepageMultiPingTaskSource("node-c", [1, 2, 3], {
        "node-c": [7, 8],
      }),
    ).toEqual({ taskIds: [1, 2, 3], source: "global", hasNodeOverride: false });
    expect(
      resolveHomepageMultiPingTaskSource("node-d", [], {}),
    ).toEqual({ taskIds: [], source: "none", hasNodeOverride: false });
  });
});

describe("multi-ping node labels", () => {
  it("trims labels, pads short rows and drops all-empty rows", () => {
    expect(
      normalizeHomepageMultiPingNodeLabels({
        " hk-uuid ": [" 香港电信ipv6 ", "", "香港移动ipv6"],
        "empty-uuid": ["", "  ", ""],
        "short-uuid": ["只改一条"],
        "bad-uuid": "not-an-array",
      }),
    ).toEqual({
      "hk-uuid": ["香港电信ipv6", "", "香港移动ipv6"],
      "short-uuid": ["只改一条", "", ""],
    });
    expect(normalizeHomepageMultiPingNodeLabels(null)).toEqual({});
    expect(normalizeHomepageMultiPingNodeLabels([])).toEqual({});
  });

  it("prefers the custom label and falls back to the task name per slot", () => {
    const labels = normalizeHomepageMultiPingNodeLabels({
      "hk-uuid": ["香港电信ipv6", "", "香港移动ipv6"],
    });
    expect(
      resolveHomepageMultiPingNodeLabel("hk-uuid", 0, labels, "杭州电信 IPv6"),
    ).toBe("香港电信ipv6");
    expect(
      resolveHomepageMultiPingNodeLabel("hk-uuid", 1, labels, "杭州联通 IPv6"),
    ).toBe("杭州联通 IPv6");
    expect(
      resolveHomepageMultiPingNodeLabel("hk-uuid", 2, labels, "杭州移动 IPv6"),
    ).toBe("香港移动ipv6");
    expect(
      resolveHomepageMultiPingNodeLabel("other-uuid", 0, labels, "杭州电信"),
    ).toBe("杭州电信");
  });
});
