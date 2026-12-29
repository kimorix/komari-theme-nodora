// 1.8.959：列表 · 数据的节点列——三网路线胶囊与大卡 / 小卡同一组件（CarrierRouteBadge），
// 和 V4/V6、标签胶囊一起放在节点名下面的标签行；该行 flex-wrap，放不下时胶囊整枚换行完整显示，
// 不再被压成“电｜”；节点名一行只放名字与状态。顺带：经典迷你标签行 20px，V4/V6 胶囊同高不被裁。
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router";
import type { ReactElement } from "react";
import { readFileSync } from "node:fs";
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
    carrierRoutes: [{ carrier: "ct" }],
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
vi.mock("@/components/node/CarrierRouteBadge", () => ({
  CarrierRouteBadge: () => <span className="carrier-route-badge">电｜163</span>,
}));
vi.mock("@/components/traffic/TrafficCompareBadge", () => ({ TrafficCompareBadge: () => null }));

const { ListViewData } = await import("@/components/node/styled/ListViewData");

function html(el: ReactElement) {
  return renderToStaticMarkup(<MemoryRouter>{el}</MemoryRouter>);
}

function block(out: string, cls: string) {
  const start = out.indexOf(`<div class="${cls}">`);
  expect(start).toBeGreaterThanOrEqual(0);
  // .ld-nm / .ld-sub 内部没有嵌套 div，取到第一个 </div> 即为整块。
  return out.slice(start, out.indexOf("</div>", start));
}

const css = (file: string) => readFileSync(new URL(`../../../../src/styles/${file}`, import.meta.url), "utf8");
const rule = (text: string, selector: string) => {
  const i = text.indexOf(`${selector} {`);
  expect(i, selector).toBeGreaterThanOrEqual(0);
  return text.slice(i, text.indexOf("}", i));
};

describe("列表 · 数据：节点列胶囊", () => {
  it("路线胶囊、V4/V6、标签都在节点名下面的标签行，名字行只有名字", () => {
    const out = html(<ListViewData uuids={["dual"]} showCosts hiddenUuids={new Set()} />);
    const nm = block(out, "ld-nm");
    const sub = block(out, "ld-sub");
    expect(nm).toContain("ld-name");
    expect(nm).not.toContain("sc-tag");
    expect(nm).not.toContain("carrier-route-badge");
    expect(sub).toContain("carrier-route-badge");
    expect(sub).toContain("ip-stack-badge");
    expect(sub).toContain("sc-tag");
    // 顺序：系统名 / V4 V6 标签 路线；“/”只出现一次（文字与胶囊之间）。
    expect(sub.indexOf("ip-stack-badge")).toBeLessThan(sub.indexOf("sc-tags"));
    expect(sub.indexOf("sc-tags")).toBeLessThan(sub.indexOf("carrier-route-badge"));
    expect(sub.match(/ld-sep/g)).toHaveLength(1);
  });

  it("标签行换行而不是压缩胶囊：路线胶囊不缩、不超过整列", () => {
    const styled = css("styled-cards.css");
    expect(rule(styled, ".ld-sub")).toContain("flex-wrap: wrap");
    const badge = rule(styled, ".ld-sub .carrier-route-badge");
    expect(badge).toContain("flex: 0 0 auto");
    expect(badge).toContain("max-width: 100%");
    expect(badge).toContain("height: 20px");
  });

  it("经典迷你标签行 20px：V4/V6 胶囊同高 20px，不被裁掉 1px", () => {
    const mini = css("mini-node-card.css");
    expect(rule(mini, ".mini-node-chip-row")).toContain("max-height: 20px");
    expect(rule(mini, ".mini-node-chip-row .ip-stack-badge")).toContain("height: 20px");
  });
});
