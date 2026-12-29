// 1.8.959：IP 栈 V4/V6 在所有视图 × 风格统一用同一个胶囊组件 IpStackBadges（DESIGN.md §4.8）。
// 这里不 mock IpStackBadges，直接出真组件的 HTML：每个清爽 / 数据组件都要有 .ip-stack-badge 的 V4、V6，
// 不再出现拼成文字的“V4 · V6”；列表整行是链接，胶囊只能是静态 <span>，不能嵌 <button>。
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { describe, expect, it, vi } from "vitest";

const NOW = Date.UTC(2026, 10, 11, 0, 0, 0);
const OFFLINE_SINCE = NOW - (3 * 60 + 11) * 60_000;

const settings = {
  isReady: true,
  showIpProfile: true,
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
      ipv4: uuid === "v4only" ? "198.51.100.7" : "198.51.100.8",
      ipv6: uuid === "v4only" ? "" : "2001:db8::8",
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
    // 迷你 / 列表与经典同口径读 footerTags（含路线标签）。
    footerTags: [
      { label: "API", color: "blue" },
      { label: "CN2", color: "gray" },
    ],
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
vi.mock("@/hooks/useNodeCardModel", () => ({
  useNodeCardModel: (uuid: string) => makeModel(uuid, true),
}));
vi.mock("@/hooks/useInViewOnce", () => ({ useInViewOnce: () => [{ current: null }, true] }));
vi.mock("@/hooks/useUptimeSummary", () => ({ useUptimeSummary: () => null }));
vi.mock("@/hooks/useTodayTrafficStats", () => ({
  useNodeTodayTraffic: () => ({ stat: null }),
  useTodayTrafficStats: () => ({ data: { rows: [] } }),
}));
vi.mock("@/hooks/useYesterdayTrafficStats", () => ({
  useYesterdayTrafficStats: () => ({ data: { byUuid: {} } }),
}));
vi.mock("@/components/instance/ipProfileNav", () => ({ useOpenHomeIpProfile: () => () => {} }));
vi.mock("@/components/node/UptimeBadge", () => ({ UptimeBadge: () => null }));
vi.mock("@/components/node/NodeTodayTrafficPopover", () => ({ NodeTodayTrafficPopover: () => null }));
vi.mock("@/components/node/CarrierRouteBadge", () => ({ CarrierRouteBadge: () => null }));
vi.mock("@/components/traffic/TrafficCompareBadge", () => ({ TrafficCompareBadge: () => null }));

const { LargeCardClean } = await import("@/components/node/styled/LargeCardClean");
const { LargeCardData } = await import("@/components/node/styled/LargeCardData");
const { CompactCardClean } = await import("@/components/node/styled/CompactCardClean");
const { CompactCardData } = await import("@/components/node/styled/CompactCardData");
const { MiniCardClean } = await import("@/components/node/styled/MiniCardClean");
const { MiniCardData } = await import("@/components/node/styled/MiniCardData");
const { ListViewClean } = await import("@/components/node/styled/ListViewClean");
const { ListViewData } = await import("@/components/node/styled/ListViewData");
const { SplitSummaryClean } = await import("@/components/node/styled/SplitSummaryClean");
const { SplitSummaryData } = await import("@/components/node/styled/SplitSummaryData");

function html(el: ReactElement) {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

const hidden = new Set<string>();
const views = [
  ["大卡 · 清爽", (u: string) => <LargeCardClean uuid={u} showTodayTraffic={false} showCosts />, false],
  ["大卡 · 数据", (u: string) => <LargeCardData uuid={u} showTodayTraffic={false} showCosts />, false],
  ["小卡 · 清爽", (u: string) => <CompactCardClean uuid={u} showTodayTraffic={false} showCosts />, false],
  ["小卡 · 数据", (u: string) => <CompactCardData uuid={u} showTodayTraffic={false} showCosts />, false],
  ["迷你 · 清爽", (u: string) => <MiniCardClean uuid={u} showTodayTraffic={false} showCosts />, false],
  ["迷你 · 数据", (u: string) => <MiniCardData uuid={u} showTodayTraffic={false} showCosts />, false],
  ["列表 · 清爽", (u: string) => <ListViewClean uuids={[u]} showCosts hiddenUuids={hidden} />, true],
  ["列表 · 数据", (u: string) => <ListViewData uuids={[u]} showCosts hiddenUuids={hidden} />, true],
  ["分栏摘要 · 清爽", (u: string) => <SplitSummaryClean uuid={u} showTodayTraffic={false} showCosts />, false],
  ["分栏摘要 · 数据", (u: string) => <SplitSummaryData uuid={u} showTodayTraffic={false} showCosts />, false],
] as const;

const badges = (out: string) =>
  [...out.matchAll(/<(span|button)[^>]*class="ip-stack-badge[^"]*"[^>]*>(V[46])<\/\1>/g)].map((m) => ({ tag: m[1], label: m[2] }));

describe.each(views)("%s：V4/V6 用 ip-stack-badge 胶囊", (_label, render, insideLink) => {
  it("双栈节点出 V4、V6 两枚胶囊，不再拼“V4 · V6”文字", () => {
    const out = html(render("dual"));
    expect(badges(out).map((b) => b.label)).toEqual(["V4", "V6"]);
    expect(out).not.toContain("V4 · V6");
    expect(out).toContain('data-tag="green"');
  });

  it("只有 IPv4 的节点只出 V4", () => {
    const out = html(render("v4only"));
    expect(badges(out).map((b) => b.label)).toEqual(["V4"]);
  });

  it(insideLink ? "整行是链接：胶囊是静态 span，不嵌按钮" : "开了 IP 画像：胶囊是可点按钮", () => {
    const tags = badges(html(render("dual"))).map((b) => b.tag);
    expect(tags).toEqual(insideLink ? ["span", "span"] : ["button", "button"]);
  });
});
