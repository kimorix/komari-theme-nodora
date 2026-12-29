// 1.8.958 补的三个清爽组件（大卡 / 迷你 / 列表）+ 小卡清爽字阶改动的渲染单测：在线 / 离线各一例。
// 用 renderToStaticMarkup 在 node 环境里出 HTML（不跑 effect），数据 hook 全部换成固定夹具，
// 只验“信息在、开关生效、离线灰化与速率 —”这些结构性约定，不测像素。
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
  useNodeCardModel: (uuid: string) => makeModel(uuid, uuid === "on"),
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

const { LargeCardClean } = await import("@/components/node/styled/LargeCardClean");
const { MiniCardClean } = await import("@/components/node/styled/MiniCardClean");
const { ListViewClean } = await import("@/components/node/styled/ListViewClean");
const { CompactCardClean } = await import("@/components/node/styled/CompactCardClean");
const { carrierShort } = await import("@/components/node/styled/shared");

function html(el: ReactElement) {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

const cards = [
  ["大卡 · 清爽", (uuid: string) => <LargeCardClean uuid={uuid} showTodayTraffic showCosts />],
  ["迷你 · 清爽", (uuid: string) => <MiniCardClean uuid={uuid} showTodayTraffic showCosts />],
  ["列表 · 清爽", (uuid: string) => <ListViewClean uuids={[uuid]} showCosts hiddenUuids={new Set<string>()} />],
] as const;

beforeEach(() => {
  Object.assign(settings, { showUptimeBadge: true, showConnections: true, compactShowBilling: true });
});

describe.each(cards)("%s", (label, render) => {
  it("在线：名字链到详情页，读数、速率、续费都在，没有离线标记", () => {
    const out = html(render("on"));
    expect(out).toContain("Tokyo-Pro");
    expect(out).toContain('href="/instance/on"');
    expect(out).toContain("37");
    expect(out).toContain("6.71");
    expect(out).toContain("$12/月");
    expect(out).not.toContain("is-offline");
    expect(out).not.toContain("is-stale");
    expect(out).not.toContain("离线");
    // 单位按清爽字阶拆成 <small>，不和数字同字号。
    expect(out).toContain("6.71<small>MB/s</small>");
    if (label === "大卡 · 清爽") expect(out).toContain('data-stub="uptime"');
    if (label === "列表 · 清爽") expect(out).toContain("99.5");
    if (label !== "列表 · 清爽") {
      expect(out).toContain("1,234");
      expect(out).toContain('data-stub="today"');
    }
  });

  it("离线：离线标记 + 数值灰化 + 速率显示 —，在线时长不显示", () => {
    const out = html(render("off"));
    expect(out).toContain("HK-CN2GIA");
    expect(out).toContain("is-offline");
    expect(out).toContain("离线 3h11m");
    expect(out).toContain("is-stale");
    expect(out).not.toContain("6.71");
    expect(out).toContain("—");
    expect(out).not.toMatch(/在线 <b[^>]*>12/);
    if (label === "大卡 · 清爽") expect(out).toContain("sc-stale-note");
    else expect(out).not.toContain("sc-stale-note");
  });
});

describe("清爽开关与字阶", () => {
  it("大卡：连接数、24h、今日流量、费用开关关闭后对应内容消失", () => {
    Object.assign(settings, { showConnections: false, showUptimeBadge: false });
    const out = html(<LargeCardClean uuid="on" showTodayTraffic={false} showCosts={false} />);
    expect(out).not.toContain("1,234");
    expect(out).not.toContain('data-stub="uptime"');
    expect(out).not.toContain('data-stub="today"');
    expect(out).not.toContain("$12/月");
  });

  it("列表：24h 胶囊关闭时不留“24h”", () => {
    Object.assign(settings, { showUptimeBadge: false });
    const out = html(<ListViewClean uuids={["on"]} showCosts hiddenUuids={new Set<string>()} />);
    expect(out).not.toContain("24h");
  });

  it("小卡：续费、累计、今日剩余的单位都拆成 <small>", () => {
    const out = html(<CompactCardClean uuid="on" showTodayTraffic showCosts />);
    expect(out).toContain("20<small>天</small>");
    // 累计磁贴读 vnstat 真累计（1.8.961）：出 45.0 GB、入 46.1 GB，不再是当期 5G/7G。
    expect(out).toContain("45.0<small>GB</small>");
    expect(out).toContain("46.1<small>GB</small>");
    expect(out).toContain("2.00<small>GB</small>");
    expect(out).toContain("6.71<small>MB/s</small>");
    // 额度行第三项：累计 91.1 GB。
    expect(out).toContain("91.1<small>GB</small>");
  });

  it("三网简称：自定义显示名里含运营商时取运营商字", () => {
    expect(carrierShort("杭州电信")).toBe("电");
    expect(carrierShort("上海联通")).toBe("联");
    expect(carrierShort("移动")).toBe("移");
    expect(carrierShort("CN2")).toBe("C");
  });
});
