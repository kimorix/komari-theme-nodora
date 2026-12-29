// 阶段 5 四个风格组件的最小渲染单测：在线 / 离线各一例。
// 用 renderToStaticMarkup 在 node 环境里出 HTML（不跑 effect），数据 hook 全部换成固定夹具，
// 只验“信息在、开关生效、离线灰化与速率 —”这些结构性约定，不测像素。
import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const NOW = Date.UTC(2026, 10, 11, 0, 0, 0);
const OFFLINE_SINCE = NOW - (3 * 60 + 11) * 60_000;

const settings = {
  isReady: true,
  showUptimeBadge: true,
  showConnections: true,
  compactShowTrafficTotal: true,
  compactShowBilling: true,
  compactShowUptime: true,
};

function makeModel(uuid: string, online: boolean) {
  return {
    node: {
      uuid,
      name: online ? "Tokyo-Pro" : "HK-CN2GIA",
      region: "JP",
      ipv4: "x",
      ipv6: "",
      os: "debian",
      cpu_cores: 4,
      cpuPct: 37.4,
      ramPct: 61.2,
      ramUsed: 2 * 1024 ** 3,
      ramTotal: 4 * 1024 ** 3,
      diskPct: 48,
      diskUsed: 20 * 1024 ** 3,
      diskTotal: 40 * 1024 ** 3,
      load1: 0.82,
      trafficUp: 5 * 1024 ** 3,
      trafficDown: 7 * 1024 ** 3,
      // vnstat 真累计（1.8.961）：当期 5G/7G（12G），累计 45G/46.1G（91.1G）。
      cumulativeUp: 45 * 1024 ** 3,
      cumulativeDown: 46.1 * 1024 ** 3,
      connectionsTcp: 1234,
      connectionsUdp: 56,
      online,
      updatedAt: online ? NOW : OFFLINE_SINCE,
      traffic_limit_type: "sum",
      traffic_limit: 1024 ** 4,
    },
    traffic: {
      fraction: 0.4,
      color: "var(--status-success)",
      remainingLabel: "600 GB",
      detail: "400 GB / 1 TB",
      typeLabel: "双向",
      unlimited: false,
      usageCompact: "400/1T",
    },
    cumulativeLabel: "91.1 GB",
    trafficReset: { label: "2天后重置", title: "", day: 13, date: "11-13" },
    trafficTrend: {
      up: [{ value: 1 }, { value: 3 }, { value: 2 }],
      down: [{ value: 2 }, { value: 1 }, { value: 4 }],
    },
    carrierRoutes: [],
    subtitle: "生产",
    expire: { value: "20", unit: "天" },
    expireColor: "var(--ink-warn)",
    uptime: { value: "12", unit: "天" },
    renewalPrice: "$12/月",
    loadFraction: 0.2,
    upRate: { value: "6.71", unit: "MB/s" },
    downRate: { value: "9.02", unit: "MB/s" },
    isOnline: online,
    isOffline: !online,
    osName: "Debian",
    cardFooterTags: [
      { label: "API", color: "blue" },
      { label: "备份", color: "gray" },
    ],
    compactFooterTags: [{ label: "API", color: "blue" }],
    footerTags: [{ label: "API", color: "blue" }],
    homepagePingLines: [],
    shouldRenderPingBars: true,
    ping: { lastValue: 82, loss: 0.4 },
    pingBuckets: [
      { index: 0, value: 80 },
      { index: 1, value: 90 },
    ],
  };
}

vi.mock("@/hooks/useClock", () => ({
  useMinuteClock: () => NOW,
  useHourlyClock: () => NOW,
}));
vi.mock("@/hooks/useThemeSettings", () => ({ useThemeSettings: () => settings }));
// "unl"：在线、无流量上限（traffic_limit 0）但有重置日、三网（任务名“杭州电信”这类四个字）。
function makeUnlimitedModel(uuid: string) {
  const base = makeModel(uuid, true);
  const line = (taskId: number, taskName: string) => ({
    taskId,
    taskName,
    lastValue: 120 + taskId,
    loss: 0,
    buckets: [{ index: 0, value: 120 }],
  });
  return {
    ...base,
    node: { ...base.node, traffic_limit: 0 },
    traffic: {
      fraction: 0,
      color: "var(--status-success)",
      remainingLabel: "∞",
      detail: "66.0 GB / ∞",
      typeLabel: "上行+下行",
      unlimited: true,
      usageCompact: "66.0G/∞",
    },
    trafficReset: { label: "5天后重置", title: "", day: 16, date: "11-16" },
    homepagePingLines: [line(1, "杭州电信"), line(2, "杭州联通"), line(3, "杭州移动")],
  };
}

vi.mock("@/hooks/useNodeCardModel", () => ({
  useNodeCardModel: (uuid: string) => (uuid === "unl" ? makeUnlimitedModel(uuid) : makeModel(uuid, uuid === "on")),
}));
vi.mock("@/hooks/useInViewOnce", () => ({ useInViewOnce: () => [{ current: null }, true] }));
vi.mock("@/hooks/useUptimeSummary", () => ({
  useUptimeSummary: (_uuid: string, enabled: boolean) =>
    enabled ? { uptimePct: 99.5, lossPct: 0.5, tone: "ok", slotMs: 3_600_000, buckets: [] } : null,
}));
vi.mock("@/hooks/useTodayTrafficStats", () => ({
  useNodeTodayTraffic: () => ({
    stat: { hasSamples: true, trafficUp: 1024 ** 3, trafficDown: 1024 ** 3 },
  }),
  useTodayTrafficStats: (uuids: string[]) => ({
    data: { rows: uuids.map((uuid) => ({ uuid, hasSamples: true, trafficUp: 1024 ** 3, trafficDown: 1024 ** 3 })) },
  }),
}));
vi.mock("@/hooks/useYesterdayTrafficStats", () => ({
  useYesterdayTrafficStats: () => ({ data: { byUuid: {} } }),
}));
// 可点的入口组件有自己的弹层 / 媒体查询逻辑，这里换成占位，只验“开关打开时它在”。
vi.mock("@/components/node/UptimeBadge", () => ({ UptimeBadge: () => <span data-stub="uptime" /> }));
vi.mock("@/components/node/NodeTodayTrafficPopover", () => ({
  NodeTodayTrafficPopover: () => <span data-stub="today" />,
}));
vi.mock("@/components/node/IpStackBadges", () => ({ IpStackBadges: () => <span data-stub="ipstack" /> }));
vi.mock("@/components/node/CarrierRouteBadge", () => ({ CarrierRouteBadge: () => null }));
vi.mock("@/components/traffic/TrafficCompareBadge", () => ({ TrafficCompareBadge: () => null }));

const { LargeCardData } = await import("@/components/node/styled/LargeCardData");
const { CompactCardClean } = await import("@/components/node/styled/CompactCardClean");
const { MiniCardData } = await import("@/components/node/styled/MiniCardData");
const { ListViewData } = await import("@/components/node/styled/ListViewData");
const { carrierShort } = await import("@/components/node/styled/shared");
const { LargeCardClean } = await import("@/components/node/styled/LargeCardClean");
const { CompactCardData } = await import("@/components/node/styled/CompactCardData");
const { MiniCardClean } = await import("@/components/node/styled/MiniCardClean");
const { ListViewClean } = await import("@/components/node/styled/ListViewClean");
const { SplitSummaryClean } = await import("@/components/node/styled/SplitSummaryClean");
const { SplitSummaryData } = await import("@/components/node/styled/SplitSummaryData");

function html(el: ReactElement) {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

const cards = [
  ["大卡 · 数据", (uuid: string) => <LargeCardData uuid={uuid} showTodayTraffic showCosts />],
  ["小卡 · 清爽", (uuid: string) => <CompactCardClean uuid={uuid} showTodayTraffic showCosts />],
  ["迷你 · 数据", (uuid: string) => <MiniCardData uuid={uuid} showTodayTraffic showCosts />],
  [
    "列表 · 数据",
    (uuid: string) => <ListViewData uuids={[uuid]} showCosts hiddenUuids={new Set<string>()} />,
  ],
] as const;

beforeEach(() => {
  Object.assign(settings, {
    showUptimeBadge: true,
    showConnections: true,
    compactShowBilling: true,
    compactShowTrafficTotal: true,
  });
});

describe.each(cards)("%s", (label, render) => {
  it("在线：名字链到详情页，读数与实时速率都在，没有离线标记", () => {
    const out = html(render("on"));
    expect(out).toContain("Tokyo-Pro");
    expect(out).toContain('href="/instance/on"');
    expect(out).toContain("37");
    expect(out).toContain("6.71");
    expect(out).not.toContain("is-offline");
    expect(out).not.toContain("is-stale");
    expect(out).not.toContain("离线");
    if (label !== "迷你 · 数据") {
      // 24h 可用率：卡片里是按钮占位，列表行里是读数。
      expect(out).toMatch(/data-stub="uptime"|99\.5/);
    }
    // 连接数开关打开时 TCP 读数出现（经典迷你 / 列表本来就不显示连接，列表不做要求）。
    if (label !== "列表 · 数据") expect(out).toContain("1,234");
  });

  it("离线：离线标记 + 数值灰化 + 速率显示 —", () => {
    const out = html(render("off"));
    expect(out).toContain("HK-CN2GIA");
    expect(out).toContain("is-offline");
    expect(out).toContain("离线 3h11m");
    expect(out).toContain("is-stale");
    expect(out).not.toContain("6.71");
    expect(out).toContain("—");
    // 说明条只在大卡出现（DESIGN.md §4.3：小卡 / 迷你 / 列表密度优先）。
    if (label === "大卡 · 数据") expect(out).toContain("sc-stale-note");
    else expect(out).not.toContain("sc-stale-note");
  });
});

describe("开关", () => {
  it("连接数与 24h 胶囊关闭后，大卡里对应内容消失", () => {
    Object.assign(settings, { showConnections: false, showUptimeBadge: false });
    const out = html(<LargeCardData uuid="on" showTodayTraffic={false} showCosts />);
    expect(out).not.toContain("1,234");
    expect(out).not.toContain('data-stub="uptime"');
    expect(out).not.toContain('data-stub="today"');
  });

  it("列表在 24h 胶囊关闭时不留“— 24h”", () => {
    Object.assign(settings, { showUptimeBadge: false });
    const out = html(<ListViewData uuids={["on"]} showCosts hiddenUuids={new Set<string>()} />);
    expect(out).not.toContain("24h");
  });

  it("小卡关闭费用到期和累计流量后，页脚和角标也不重复显示", () => {
    Object.assign(settings, { compactShowBilling: false, compactShowTrafficTotal:false });
    for (const Card of [CompactCardClean, CompactCardData]) {
      const out = html(<Card uuid="on" showTodayTraffic showCosts />);
      expect(out).not.toContain("20天后到期");
      expect(out).not.toContain("累计");
    }
  });
});

describe("无流量上限节点（1.8.959：与有上限同一结构，用户 2026-11-12 要求）", () => {
  // 无上限与有上限走同一组件同一结构：写“剩余 ∞”、上限写 ∞，轨道与有上限同一条实心 .sc-bar.sc-quota
  // （fraction 0 → 与“有上限、用量为 0”同样的最小填充），不再有虚线 / 不限量的单独分支。
  it.each([
    ["大卡 · 数据", () => <LargeCardData uuid="unl" showTodayTraffic showCosts />],
    ["大卡 · 清爽", () => <LargeCardClean uuid="unl" showTodayTraffic showCosts />],
    ["小卡 · 清爽", () => <CompactCardClean uuid="unl" showTodayTraffic showCosts />],
    ["小卡 · 数据", () => <CompactCardData uuid="unl" showTodayTraffic showCosts />],
    ["列表 · 清爽", () => <ListViewClean uuids={["unl"]} showCosts hiddenUuids={new Set()} />],
    ["列表 · 数据", () => <ListViewData uuids={["unl"]} showCosts hiddenUuids={new Set()} />],
    ["分栏摘要 · 清爽", () => <SplitSummaryClean uuid="unl" showTodayTraffic showCosts />],
    ["分栏摘要 · 数据", () => <SplitSummaryData uuid="unl" showTodayTraffic showCosts />],
  ])("%s：同一条实心轨道，无虚线、无“不限量”分支", (_name, render) => {
    const out = html(render());
    expect(out).not.toContain("sc-quota-unlimited");
    expect(out).not.toContain("不限量");
    expect(out).toMatch(/<span class="sc-bar sc-quota"[^>]*><i /);
  });

  it.each([
    ["大卡 · 数据", () => <LargeCardData uuid="unl" showTodayTraffic showCosts />],
    ["大卡 · 清爽", () => <LargeCardClean uuid="unl" showTodayTraffic showCosts />],
    ["小卡 · 清爽", () => <CompactCardClean uuid="unl" showTodayTraffic showCosts />],
    ["小卡 · 数据", () => <CompactCardData uuid="unl" showTodayTraffic showCosts />],
    ["分栏摘要 · 清爽", () => <SplitSummaryClean uuid="unl" showTodayTraffic showCosts />],
    ["分栏摘要 · 数据", () => <SplitSummaryData uuid="unl" showTodayTraffic showCosts />],
  ])("%s：写“剩余 ∞”，与有上限同一位置", (_name, render) => {
    const visible = html(render()).replace(/title="[^"]*"/g, "").replace(/<[^>]*>/g, "");
    expect(visible).toMatch(/剩余?\s*∞/);
    expect(visible).toContain("∞");
  });

  it("分栏摘要 · 数据：每行指标都包在 .sd-row 里（手机两行布局靠它，否则一行拆成四行）", () => {
    const out = html(<SplitSummaryData uuid="unl" showTodayTraffic showCosts />);
    const bareKeys = out.match(/<div class="sd-rows[^"]*">\s*<span class="sd-k"/g);
    expect(bareKeys).toBeNull();
    expect((out.match(/class="sd-row"/g) ?? []).length).toBeGreaterThanOrEqual(10);
  });

  it("迷你 · 清爽：无上限不画虚线轨道", () => {
    const out = html(<MiniCardClean uuid="unl" showTodayTraffic showCosts />);
    expect(out).not.toContain("sc-quota-unlimited");
    expect(out).not.toContain("不限量");
  });

  it("有上限时仍画热度额度条并写剩余", () => {
    const out = html(<LargeCardData uuid="on" showTodayTraffic showCosts />);
    expect(out).toMatch(/<span class="sc-bar sc-quota"[^>]*><i /);
    expect(out).toContain("剩余");
  });
});

describe("大卡 · 数据手机布局类名（1.8.958）", () => {
  it("每个指标包成 .sd-row（手机两行：名称 · 数值 · 次要信息 / 全宽图），三网卡带 has-multi", () => {
    const out = html(<LargeCardData uuid="unl" showTodayTraffic showCosts />);
    expect(out).toContain("has-multi");
    // 资源 4 + 网络 2 + 连接 1 + 额度 1 + 三网 3
    expect(out.match(/class="sd-row[" ]/g)?.length).toBe(11);
    expect(out).toContain('class="sd-row is-text"');
    expect(out).toContain("sd-g-none");
    // 每行四格顺序固定：标签、图、数值、明细（手机 CSS 用 :nth-child(2) 把图放到下一行全宽）。
    expect(out).toMatch(/<div class="sd-row"><span class="sd-k"[^>]*>杭州电信<\/span><span class="sc-pingbars/);
  });

  it("单条 Ping 的卡不加 has-multi", () => {
    const out = html(<LargeCardData uuid="on" showTodayTraffic showCosts />);
    expect(out).not.toContain("has-multi");
  });

  it("三网短名按运营商取字，不取城市首字", () => {
    expect(carrierShort("杭州电信")).toBe("电");
    expect(carrierShort("中国联通")).toBe("联");
    expect(carrierShort("移动")).toBe("移");
    expect(carrierShort("JP-Probe")).toBe("J");
    expect(carrierShort("中国电信")).toBe("电");
    expect(carrierShort("上海移动")).toBe("移");
    expect(carrierShort("China Telecom")).toBe("电");
    expect(carrierShort("CMCC")).toBe("移");
    expect(carrierShort("  香港")).toBe("香");
    expect(carrierShort("")).toBe("");
  });

  it("三网短名全站只有一份实现：pingRowsOf 的 row.short 与组件都用 shared.carrierShort", () => {
    const dir = new URL("../../../../src/components/node/styled/", import.meta.url);
    const offenders = readdirSync(dir)
      .filter((f) => /\.tsx?$/.test(f) && f !== "shared.tsx")
      .filter((f) => /function\s+carrierShort|carrierShortLabel|CARRIER_KEYS|CARRIERS\b/.test(readFileSync(new URL(f, dir), "utf8")));
    expect(offenders).toEqual([]);
  });
});
