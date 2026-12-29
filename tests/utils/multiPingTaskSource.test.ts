import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { resolveHomepageMultiPingTaskSource } from "@/utils/pingTasks";

// A03 来源判定回归：逐台覆盖 / 继承全局 / 无任务三态由纯函数判定。
// 卡片上的“继承全局任务”标注已删除（1.8.928），大卡/小卡不再透传来源，
// 接线断言随之移除；ThemeManage 的不完整覆盖提示仍在，保留对应断言。
// 本仓库 vitest 为 node 环境、无 jsdom，ThemeManage 提示用源码断言钉住。
const themeManageSource = readFileSync(
  new URL("../../src/pages/ThemeManage.tsx", import.meta.url),
  "utf8",
);

describe("resolveHomepageMultiPingTaskSource（A03 来源判定）", () => {
  it("无逐台覆盖、全局配满 3 条时来源为 global", () => {
    expect(
      resolveHomepageMultiPingTaskSource("node-a", [1, 2, 3], {}),
    ).toEqual({ taskIds: [1, 2, 3], source: "global", hasNodeOverride: false });
  });

  it("逐台覆盖配满 3 条时来源为 node，优先于全局", () => {
    expect(
      resolveHomepageMultiPingTaskSource("node-a", [1, 2, 3], { "node-a": [4, 5, 6] }),
    ).toEqual({ taskIds: [4, 5, 6], source: "node", hasNodeOverride: true });
  });

  it("全局本身不足 3 条且无逐台覆盖时来源为 none、任务为空（无全局任务可改用）", () => {
    expect(resolveHomepageMultiPingTaskSource("node-a", [1, 2], {})).toEqual({
      taskIds: [],
      source: "none",
      hasNodeOverride: false,
    });
    expect(resolveHomepageMultiPingTaskSource("node-a", [], {})).toEqual({
      taskIds: [],
      source: "none",
      hasNodeOverride: false,
    });
  });

  it("逐台覆盖不足 3 条时整条丢弃、回落全局任务", () => {
    expect(
      resolveHomepageMultiPingTaskSource("node-a", [1, 2, 3], { "node-a": [4, 5] }),
    ).toEqual({ taskIds: [1, 2, 3], source: "global", hasNodeOverride: false });
  });
});

describe("ThemeManage 不完整覆盖提示（A03 + B2/R3-02 边界）", () => {
  it("只在有不完整逐台覆盖时渲染提示", () => {
    expect(themeManageSource).toContain("incompleteMultiPingNodeNames.length > 0 && (");
    expect(themeManageSource).toContain("逐台三网覆盖不完整（不足 3 条任务）");
  });

  it("全局任务完整时断言“已被丢弃、改用全局任务”", () => {
    expect(themeManageSource).toContain("已被丢弃、改用全局任务：");
  });

  it("全局任务本身不完整时不说“改用全局任务”，改说配满 3 条后才按全局任务显示", () => {
    expect(themeManageSource).toContain(
      "已被丢弃（全局任务配满 3 条后才按全局任务显示）：",
    );
    // “改用全局任务”这半句只在全局任务完整时出现：三元条件以 draftMultiPingInvalid 分流。
    expect(themeManageSource).toMatch(
      /draftMultiPingInvalid\s*\?\s*"已被丢弃（全局任务配满 3 条后才按全局任务显示）："\s*:\s*"已被丢弃、改用全局任务："/,
    );
  });
});
