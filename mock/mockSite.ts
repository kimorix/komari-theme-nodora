import { getTrafficPeriodStart } from "@/features/traffic/model/trafficBaseline";
import { getTrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import { GIB, nodes } from "./mockNodes";

// 站点级数据：累计流量汇总与默认主题设置。

/**
 * vnstat 真累计汇总 mock：与面板服务器提供的 /fleet-traffic-total.json 同格式。
 * 每台固定 GiB 累计，fleet 由各节点求和得出（保证 mock 里总览与各卡数字一致）。
 * 流量值按本 repo 约定的字节口径给出（1 GiB = 1024^3 字节）。
 */
const MOCK_FLEET_CUMULATIVE_GIB: Readonly<Record<string, { name: string; up: number; down: number }>> = {
  "tokyo-edge-01": { name: "Tokyo Edge", up: 45.0, down: 46.1 },
  "singapore-api-01": { name: "Singapore API", up: 36.4, down: 43.3 },
  "frankfurt-db-01": { name: "Frankfurt DB", up: 38.9, down: 40.0 },
  "new-york-worker-01": { name: "NewYork-Worker-East41", up: 27.2, down: 30.4 },
  "hong-kong-cache-01": { name: "HongKong-Cache-Premium-06", up: 38.9, down: 101.5 },
  "frankfurt-plain-01": { name: "Frankfurt Plain", up: 14.6, down: 18.4 },
  "sydney-backup-01": { name: "Sydney Backup", up: 7.5, down: 8.8 },
  "istanbul-unlimited-01": { name: "Istanbul Unlimited", up: 2.7, down: 15.2 },
};

// 有重置日的节点提供同期基线，无重置日保留回退场景。
function mockTrafficBaselines() {
  const now = Date.now();
  return Object.fromEntries(nodes.flatMap((node) => {
    const reset = getTrafficResetDisplay(node.expired_at, now);
    const sample = MOCK_FLEET_CUMULATIVE_GIB[node.uuid];
    if (!reset || !sample) {
      return [];
    }
    return [[node.uuid, {
      resetDay: reset.day,
      periodStart: getTrafficPeriodStart(reset.day, now),
      baselineUp: Math.floor(sample.up * GIB / 2),
      baselineDown: Math.floor(sample.down * GIB / 2),
      baselineAt: new Date(now).toISOString(),
    }]];
  }));
}

export function mockFleetCumulative() {
  const nodes: Record<string, { name: string; source: string; up: number; down: number; total: number }> = {};
  let fleetUp = 0;
  let fleetDown = 0;
  for (const [uuid, entry] of Object.entries(MOCK_FLEET_CUMULATIVE_GIB)) {
    const up = Math.round(entry.up * GIB);
    const down = Math.round(entry.down * GIB);
    nodes[uuid] = { name: entry.name, source: "vnstat", up, down, total: up + down };
    fleetUp += up;
    fleetDown += down;
  }
  const toGib = (bytes: number) => Math.round((bytes / GIB) * 100) / 100;
  return {
    generated_at: new Date().toISOString(),
    fleet: {
      up: fleetUp,
      down: fleetDown,
      total: fleetUp + fleetDown,
      up_gib: toGib(fleetUp),
      down_gib: toGib(fleetDown),
      total_gib: toGib(fleetUp + fleetDown),
    },
    nodes,
  };
}

/** 首次打开时的主题设置；保存过之后以保存的为准。 */
export function defaultThemeSettings() {
  return {
    trafficBaselines: mockTrafficBaselines(),
    desktopNodeViewMode: "compact",
    mobileNodeViewMode: "compact",
    showHomeOverview: true,
    showGroupTabs: true,
    showRegionBar: true,
    showCostSummary: true,
    showCostsToGuests: true,
    showPingChart: true,
    // 单任务刻意和三网首项不同，便于回归验证列表没有误读全局三网数据。
    homepagePingBindings: { "2": nodes.map((node) => node.uuid) },
    enableHomepageMultiPing:
      new URLSearchParams(window.location.search).get("multiPing") === "1",
    homepageMultiPingTaskIds: [1, 2, 3],
    homepageMultiPingNodeTaskIds: {
      ...(nodes[0] ? { [nodes[0].uuid]: [3, 2, 1] } : {}),
      ...(nodes[1] ? { [nodes[1].uuid]: [1, 4, 3] } : {}),
    },
    // Singapore 的线路来自主题设置(节点标签里没有路线关键词):前三回程、后三去程;
    // 电信去回同为 CN2 GT(无标记),联通去 4837 · 回 9929(卡片只显示回程 + 角上小圆点),移动只有回程。
    // 第 1 台演示跨网:联通回程走移动 CMIN2(灰色“联｜经移动”),移动自家 CMIN2 仍是精品,电信经移动转接。
    multiPingNodeRoutes: {
      ...(nodes[0] ? { [nodes[0].uuid]: ["163（经移动转接）", "CMIN2", "CMIN2"] } : {}),
      ...(nodes[1] ? { [nodes[1].uuid]: ["CN2 GT", "9929", "CMIN2", "CN2 GT", "4837", ""] } : {}),
    },
  };
}
