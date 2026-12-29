import { getTrafficPeriodStart } from "@/features/traffic/model/trafficBaseline";
import { getTrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import { mockIpProfileFetch } from "./mockIpProfile";
import { GIB, MIB, TIB, nodes } from "./mockNodes";

/** ?mockNodesFail=1：模拟节点列表读取失败（首页“读取失败 · 立即重试”与真正空状态的区分）。 */
function nodesFailMode() {
  return new URLSearchParams(window.location.search).get("mockNodesFail") === "1";
}

// ?mockNoIp=1:模拟后端关闭 SendIpAddrToGuest(访客拿不到 ipv4/ipv6),复现“标签行为空”的场景。
function publicNodes() {
  if (!new URLSearchParams(window.location.search).has("mockNoIp")) {
    return nodes;
  }
  return nodes.map((node) => ({ ...node, ipv4: "", ipv6: "" }));
}

const statusProfiles = [
  [18, 2.1, 0.7, 34, 11, 18_000_000, 72_000_000, 820 * GIB, 1.1 * TIB, true],
  [46, 9.2, 2.6, 57, 38, 32_000_000, 98_000_000, 1.8 * TIB, 2.2 * TIB, true],
  [91, 27.4, 8.8, 83, 161, 8_000_000, 24_000_000, 3.6 * TIB, 2.9 * TIB, true],
  [63, 11.8, 3.4, 66, 78, 21_000_000, 54_000_000, 1.4 * TIB, 1.7 * TIB, true],
  [31, 3.4, 1.2, 42, 24, 28_000_000, 86_000_000, 740 * GIB, 1.3 * TIB, true],
  [22, 0.6, 0.4, 28, 9, 6_000_000, 14_000_000, 210 * GIB, 460 * GIB, true],
  [0, 0, 0, 38, 232, 0, 0, 1.1 * TIB, 880 * GIB, false],
  [0.4, 0.02, 0, 26, 188, 200, 9_820, 25.1 * GIB, 40.8 * GIB, true],
] as const;

// 离线节点 Sydney Backup 的最后上报时间:页面加载前 3 小时 12 分,用来展示离线时长徽标。
const OFFLINE_LAST_SEEN_AT = Date.now() - (3 * 60 + 12) * 60_000;

function offlineLastReport(node: (typeof nodes)[number]) {
  return {
    online: false,
    cpu: 12,
    ram: node.mem_total * 0.21,
    ram_total: node.mem_total,
    swap: node.swap_total * 0.04,
    swap_total: node.swap_total,
    load: 0.42,
    load5: 0.38,
    load15: 0.31,
    disk: node.disk_total * 0.71,
    disk_total: node.disk_total,
    net_out: 0,
    net_in: 0,
    net_total_up: 1.1 * TIB,
    net_total_down: 880 * GIB,
    uptime: 41 * 86_400,
    process: 142,
    connections: 0,
    connections_udp: 0,
    time: new Date(OFFLINE_LAST_SEEN_AT).toISOString(),
  };
}

function latestStatus() {
  const now = Date.now();
  return Object.fromEntries(
    nodes.map((node, index) => {
      const [cpu, load, swapPct, diskPct, , up, down, totalUp, totalDown, online] =
        statusProfiles[index];
      // 离线节点:Komari 仍返回最后一次上报(time = 最后上报时间,online=false)。
      if (!online) {
        return [node.uuid, offlineLastReport(node)];
      }
      const memoryPct = index === 2 ? 88 : 36 + index * 7;
      return [
        node.uuid,
        {
          online: true,
          cpu,
          ram: (node.mem_total * memoryPct) / 100,
          ram_total: node.mem_total,
          swap: (node.swap_total * swapPct) / 100,
          swap_total: node.swap_total,
          load,
          load5: load * 0.86,
          load15: load * 0.72,
          disk: (node.disk_total * diskPct) / 100,
          disk_total: node.disk_total,
          net_out: up,
          net_in: down,
          net_total_up: totalUp,
          net_total_down: totalDown,
          uptime: (index + 3) * 864_000,
          process: 96 + index * 21,
          connections: 180 + index * 44,
          connections_udp: 12 + index * 3,
          updated_at: now,
        },
      ];
    }),
  );
}

function loadRecords(uuid: string) {
  const node = nodes.find((item) => item.uuid === uuid) ?? nodes[0];
  const index = nodes.indexOf(node);
  const profile = statusProfiles[Math.max(0, index)];
  const now = Date.now();
  return Array.from({ length: 72 }, (_, sample) => {
    const phase = sample / 7 + index;
    const cpu = Math.max(2, Math.min(98, profile[0] + Math.sin(phase) * 10));
    const ram = node.mem_total * Math.min(0.94, 0.35 + index * 0.08 + Math.cos(phase) * 0.04);
    return {
      cpu,
      gpu: 0,
      ram,
      ram_total: node.mem_total,
      swap: node.swap_total * 0.08,
      swap_total: node.swap_total,
      load: profile[1] + Math.sin(phase) * 0.8,
      temp: 48 + index * 4 + Math.sin(phase) * 3,
      disk: node.disk_total * (profile[3] / 100),
      disk_total: node.disk_total,
      net_in: Math.max(0, profile[6] * (0.7 + Math.sin(phase) * 0.24)),
      net_out: Math.max(0, profile[5] * (0.7 + Math.cos(phase) * 0.24)),
      net_total_up: Math.max(0, profile[7] - (71 - sample) * (12 + index * 3) * MIB),
      net_total_down: Math.max(0, profile[8] - (71 - sample) * (28 + index * 5) * MIB),
      process: 100 + index * 20,
      connections: 180 + index * 40,
      connections_udp: 16,
      time: now - (71 - sample) * 300_000,
      client: node.uuid,
    };
  });
}

function trafficMetricPayload(params: {
  metric_keys?: string[];
  entity_ids?: string[];
  start?: string;
  end?: string;
}) {
  const start = Number.isFinite(Date.parse(params.start ?? ""))
    ? Date.parse(params.start ?? "")
    : new Date().setHours(0, 0, 0, 0);
  const end = Number.isFinite(Date.parse(params.end ?? ""))
    ? Date.parse(params.end ?? "")
    : Date.now();
  const entityIds = params.entity_ids?.length ? params.entity_ids : nodes.map((node) => node.uuid);
  const metricKeys = params.metric_keys ?? [];
  const hourly = metricKeys.length === 2 && metricKeys.includes("net.out.rate") && metricKeys.includes("net.in.rate");
  const intervalMs = (hourly ? 1 : 5) * 60 * 1000;
  const pointCount = Math.max(1, Math.ceil((end - start) / intervalMs));
  // 过去窗口(昨日):New York Worker 前 6 小时没有采样,用来展示“昨日数据不完整”。
  const pastWindow = end <= new Date().setHours(0, 0, 0, 0);
  const series = entityIds.flatMap((uuid) => {
    const index = nodes.findIndex((node) => node.uuid === uuid);
    // 离线节点（statusProfiles 第 10 列 false）没有实时采样。
    if (index < 0 || statusProfiles[index]?.[9] === false) {
      return [];
    }
    const skipPoints = pastWindow && uuid === "new-york-worker-01" ? 72 : 0;
    return metricKeys.map((metricKey) => {
      // net.total 是累计计数器：用 traffic.up/down 的每桶增量累加（加 1TiB 基数
      // 扮成真实累计量），与今日汇总的新口径一致；否则落到速率分支会得到波动
      // 的小值，counterDelta 会算出无意义的数。
      let cumulative = 1 * TIB;
      return {
        metric_key: metricKey,
        entity_id: uuid,
        interval_seconds: intervalMs / 1000,
        points: Array.from({ length: pointCount - skipPoints }, (_, offset) => {
          const pointIndex = offset + skipPoints;
          const phase = pointIndex / 9 + index * 0.8;
          const time = new Date(start + pointIndex * intervalMs).toISOString();
          const upBytes = (12 + index * 3) * MIB * (0.72 + Math.sin(phase) * 0.24);
          const downBytes = (28 + index * 5) * MIB * (0.74 + Math.cos(phase) * 0.22);
          let value: number;
          if (hourly) {
            // 演示短时下载突发和持续双向传输，覆盖两种不同高度的峰。
            const minute = pointIndex + Math.sin(index);
            const burst = (at: number, duration: number) => Math.exp(-(((minute-at)/duration)**2));
            const up = metricKey === "net.out.rate";
            const peak = 7 * burst(41, 1.6) + 9 * burst(45, 1.2) + 5 * burst(48, 4) + 8 * burst(54, 1.3);
            value = statusProfiles[index][up?5:6] * (0.7 + 0.28*Math.sin(minute*1.7+index)
              + peak*(up ? 1.7 : 0.8) + (up ? 0.5 : 4)*burst(14,1));
          } else if (metricKey === "traffic.up") {
            value = upBytes;
          }
          else if (metricKey === "traffic.down") {
            value = downBytes;
          }
          else if (metricKey === "net.total.up") {
            cumulative += Math.max(0, upBytes);
            value = cumulative;
          } else if (metricKey === "net.total.down") {
            cumulative += Math.max(0, downBytes);
            value = cumulative;
          } else if (metricKey === "net.out.rate") {
            value = statusProfiles[index][5] * (0.62 + Math.sin(phase) * 0.34);
          } else {
            value = statusProfiles[index][6] * (0.66 + Math.cos(phase) * 0.3);
          }
          return { time, value: Math.max(0, value), count: 1 };
        }),
      };
    });
  });
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    series,
    count: series.length,
  };
}

/**
 * 各节点的 Ping 丢包剧本,让首页可用率角标三种颜色都能看到:
 * - Tokyo:偶发 1/3 丢包(两格琥珀)+ 一次 3 分钟全断(一格红),整体仍 ≥ 99.9% 附近;
 * - Frankfurt:原有的周期性全丢(红角标);
 * - Singapore:轻度丢包(琥珀角标);
 * - 其余全绿。短区间(首页 1h 延迟条)只保留 Frankfurt 的原剧本。
 */
function mockPingLossRatio(index: number, pointIndex: number, pointCount: number, hours: number) {
  if (index === 2) {
    return pointIndex % 17 === 0 ? 1 : 0;
  }
  if (hours <= 6) {
    return 0;
  }
  const fromEnd = pointCount - 1 - pointIndex;
  if (index === 0) {
    if (fromEnd === 140) {
      return 1;
    }
    if (fromEnd === 30 || fromEnd === 300) {
      return 1 / 3;
    }
    return 0;
  }
  if (index === 1) {
    return pointIndex % 23 === 0 ? 1 / 3 : 0;
  }
  return 0;
}

// queryMetrics 的 ping 路径:latency/loss 双序列,tags 携带 task_id;丢包桶 latency 为
// null、loss 为 1,与真实后端聚合语义一致(mergePingMetricSeries 会还原成 -1 记录)。
function pingMetricPayload(params: {
  metric_keys?: string[];
  entity_ids?: string[];
  hours?: number;
  tags?: { task_id?: string };
}) {
  const end = Date.now();
  const hours = typeof params.hours === "number" && params.hours > 0 ? params.hours : 6;
  // 长区间按真实后端的聚合习惯放宽到 3 分钟一个点(24h ≈ 480 点),每点 3 个样本。
  const intervalMs = hours > 6 ? 180_000 : 60_000;
  const samplesPerPoint = intervalMs / 60_000;
  const pointCount = Math.min(500, Math.max(12, Math.round((hours * 3_600_000) / intervalMs)));
  const start = end - pointCount * intervalMs;
  const entityIds = params.entity_ids?.length ? params.entity_ids : nodes.map((node) => node.uuid);
  const requestedTask = Number(params.tags?.task_id);
  const tasks =
    Number.isFinite(requestedTask) && requestedTask > 0
      ? pingTasks.filter((task) => task.id === requestedTask)
      : pingTasks;
  const metricKeys = (params.metric_keys ?? []).filter((key) => key.startsWith("ping."));
  const series = entityIds.flatMap((uuid) => {
    const index = nodes.findIndex((node) => node.uuid === uuid);
    if (index < 0) {
      return [];
    }
    return tasks.filter((task) => task.clients.includes(uuid)).flatMap((task) =>
      metricKeys.map((metricKey) => ({
        metric_key: metricKey,
        entity_id: uuid,
        tags: { task_id: String(task.id) },
        interval_seconds: intervalMs / 1000,
        points: Array.from({ length: pointCount }, (_, pointIndex) => {
          const pointTime = start + (pointIndex + 1) * intervalMs;
          const time = new Date(pointTime).toISOString();
          // 离线节点在最后上报之后没有 Ping 记录(探测由 agent 发起)。
          if (statusProfiles[index]?.[9] === false && pointTime > OFFLINE_LAST_SEEN_AT) {
            return null;
          }
          const lossRatio = mockPingLossRatio(index, pointIndex, pointCount, hours);
          const count = samplesPerPoint;
          if (metricKey === "ping.loss") {
            return { time, value: lossRatio, count };
          }
          const baseline = statusProfiles[index][4] + (task.id - 1) * 18;
          return {
            time,
            value:
              lossRatio >= 1
                ? null
                : Math.max(1, baseline + Math.round(Math.sin(pointIndex / 5 + index) * 9)),
            count,
          };
        }).filter((point) => point != null),
      })),
    );
  });
  return {
    start: new Date(start).toISOString(),
    end: new Date(end).toISOString(),
    series,
    count: series.length,
  };
}

// queryMetrics 的负载路径:直接把 loadRecords 的字段转成对应 metric 序列。
const LOAD_METRIC_RECORD_FIELD = {
  "cpu.usage": "cpu",
  "memory.used": "ram",
  "swap.used": "swap",
  "load.average": "load",
  "disk.used": "disk",
  "net.in.rate": "net_in",
  "net.out.rate": "net_out",
  "net.total.up": "net_total_up",
  "net.total.down": "net_total_down",
  "process.count": "process",
  "connections.tcp": "connections",
  "connections.udp": "connections_udp",
} as const;

function loadMetricPayload(params: { metric_keys?: string[]; entity_ids?: string[] }) {
  const entityIds = params.entity_ids?.length ? params.entity_ids : [nodes[0].uuid];
  const metricKeys = (params.metric_keys ?? []).filter(
    (key): key is keyof typeof LOAD_METRIC_RECORD_FIELD => key in LOAD_METRIC_RECORD_FIELD,
  );
  const series = entityIds.flatMap((uuid) => {
    const records = loadRecords(uuid);
    return metricKeys.map((metricKey) => ({
      metric_key: metricKey,
      entity_id: uuid,
      interval_seconds: 300,
      points: records.map((record) => ({
        time: new Date(record.time).toISOString(),
        value: record[LOAD_METRIC_RECORD_FIELD[metricKey]],
        count: 1,
      })),
    }));
  });
  const now = Date.now();
  return {
    start: new Date(now - 72 * 300_000).toISOString(),
    end: new Date(now).toISOString(),
    series,
    count: series.length,
  };
}

function pingRecords(uuid?: string, taskId = 1) {
  const taskClients = pingTasks.find((task) => task.id === taskId)?.clients ?? [];
  const clients = uuid ? (taskClients.includes(uuid) ? [uuid] : []) : taskClients;
  const now = Date.now();
  return clients.flatMap((client) => {
    const index = nodes.findIndex((node) => node.uuid === client);
    const baseline = statusProfiles[Math.max(0, index)][4] + (taskId - 1) * 18;
    return Array.from({ length: 60 }, (_, sample) => ({
      task_id: taskId,
      time: now - (59 - sample) * 60_000,
      value:
        index === 2 && sample % 17 === 0
          ? -1
          : Math.max(1, baseline + Math.round(Math.sin(sample / 5 + index) * 9)),
      client,
    }));
  });
}

const pingTasks = [
  // 复现用：站长常把三网起成“杭州电信”这类带城市的长名。
  { id: 1, name: "杭州电信", target: "电信探针" },
  { id: 2, name: "杭州联通", target: "联通探针" },
  { id: 3, name: "浙江杭州移动", target: "移动探针" },
  {
    id: 4,
    name: "JP-Probe",
    target: "日本探针",
    clients: nodes[0] ? [nodes[0].uuid] : [],
  },
].map((task, index) => ({
  ...task,
  interval: 60,
  loss: 0,
  clients: task.clients ?? nodes.map((node) => node.uuid),
  type: "icmp",
  weight: index + 1,
}));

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

function mockFleetCumulative() {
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

function json(data: unknown, init?: ResponseInit) {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "Content-Type": "application/json" },
    ...init,
  });
}

export function installDevMockApi() {
  const nativeFetch = window.fetch.bind(window);
  // ?mock=1&admin=1 模拟已登录管理员,连带放开 /api/admin/*,ThemeManage 才可在 dev 调试。
  const adminMode = new URLSearchParams(window.location.search).get("admin") === "1";
  // 保存后的主题设置驻留内存,让「保存 → /api/public refetch」链路在 dev 里闭环。
  const defaultTheme = "Nodora";
  const savedThemeSettings: Record<string, Record<string, unknown>> = {};

  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const url = new URL(request.url, window.location.origin);

    if (url.hostname === "api.frankfurter.dev") {
      return json([
        { base: "USD", quote: "CNY", rate: 7.18 },
        { base: "USD", quote: "EUR", rate: 0.86 },
        { base: "USD", quote: "JPY", rate: 146.4 },
      ]);
    }

    const ipProfileMock = await mockIpProfileFetch(url);
    if (ipProfileMock) {
      return ipProfileMock;
    }

    // vnstat 真累计汇总：非 /api/ 路径，不走 /api/ 分支，在此拦截。
    if (url.pathname === "/fleet-traffic-total.json") {
      return json(mockFleetCumulative());
    }

    if (url.origin !== window.location.origin || !url.pathname.startsWith("/api/")) {
      return nativeFetch(input, init);
    }

    if (url.pathname === "/api/me") {
      return json(
        adminMode
          ? { logged_in: true, username: "mock-admin", uuid: "mock-admin-uuid" }
          : { logged_in: false, username: "", uuid: "" },
      );
    }

    if (url.pathname === "/api/admin/client/list") {
      if (!adminMode) {
        return json({ message: "unauthorized" }, { status: 401 });
      }
      return json(
        nodes.map(({ uuid, name, group, region, weight, expired_at }) => ({
          expired_at,
          uuid,
          name,
          group,
          region,
          weight,
        })),
      );
    }

    if (url.pathname === "/api/admin/ping") {
      if (!adminMode) {
        return json({ message: "unauthorized" }, { status: 401 });
      }
      return json(pingTasks);
    }

    if (url.pathname === "/api/admin/theme/settings") {
      if (!adminMode) {
        return json({ message: "unauthorized" }, { status: 401 });
      }
      const theme = url.searchParams.get("theme") ?? defaultTheme;
      savedThemeSettings[theme] = (await request.json()) as Record<string, unknown>;
      return json({ status: "success" });
    }

    if (url.pathname === "/api/public") {
      const theme = url.searchParams.get("theme") ?? defaultTheme;
      return json({
        sitename: "Nodora Ops",
        description: "全球节点运行状态",
        theme: defaultTheme,
        allow_cors: false,
        disable_password_login: false,
        oauth_enable: false,
        private_site: false,
        record_enabled: true,
        record_preserve_time: 30,
        ping_record_preserve_time: 30,
        metric_retention_days: 90,
        custom_head: "",
        custom_body: "",
        theme_settings: savedThemeSettings[theme] ?? {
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
        },
      });
    }

    if (url.pathname === "/api/nodes") {
      if (nodesFailMode()) {
        return json({ message: "mock failure" }, { status: 503 });
      }
      return json(publicNodes());
    }

    if (url.pathname === "/api/admin/ip-info/v1/refresh" && request.method === "POST") {
      if (!adminMode) {
        return json({ message: "unauthorized" }, { status: 401 });
      }
      const { uuid, ip } = await request.json() as { uuid: string; ip: string };
      const query = new URLSearchParams({ uuid, ip });
      const base = await (await window.fetch(new URL(`/api/public/ip-info/v1/lookup?${query}`, url))).json();
      const latency = await (await window.fetch(new URL(`/api/public/ip-info/v1/latency?${query}`, url))).json();
      return json({ ...base, related: { latency } });
    }

    if (url.pathname === "/api/public/ip-info/v1/status") {
      return json({
        ok: true,
        data: {
          available: true,
          version: "0.0.1",
          schema_version: 5,
          mainland_china_excluded: true,
          capabilities: {
            geo: true,
            network: true,
            reputation: false,
            native_classification: true,
            global_latency: true,
            media_unlock: false,
            ai_unlock: false,
          },
        },
      });
    }

    if (url.pathname === "/api/public/ip-info/v1/lookup") {
      const ip = url.searchParams.get("ip") ?? "";
      const uuid = url.searchParams.get("uuid") ?? "";
      const family = ip.includes(":") ? 6 : 4;
      const isTokyo = uuid === "tokyo-edge-01";
      const updatedAt = new Date(Date.now() - 14 * 60_000).toISOString();
      return json({
        ok: true,
        data: {
          uuid,
          schema_version: 5,
          excluded: false,
          excluded_reason: null,
          address: { value: ip, family },
          location: {
            continent: "Asia",
            continent_code: "AS",
            country: isTokyo ? "Japan" : "Singapore",
            country_code: isTokyo ? "JP" : "SG",
            registered_country: isTokyo ? "Japan" : "Singapore",
            registered_country_code: isTokyo ? "JP" : "SG",
            region: isTokyo ? "Tokyo" : "Singapore",
            region_code: null,
            city: isTokyo ? "Tokyo" : "Singapore",
            postal_code: null,
            timezone: isTokyo ? "Asia/Tokyo" : "Asia/Singapore",
            latitude: isTokyo ? 35.6762 : 1.3521,
            longitude: isTokyo ? 139.6503 : 103.8198,
            accuracy_radius: 20,
          },
          network: {
            asn: "AS13335",
            asn_number: 13335,
            organization: "Cloudflare, Inc.",
            operator: "Cloudflare, Inc.",
            network_type: "hosting",
            company_type: "hosting",
            route: family === 6 ? "2001:db8::/32" : "203.0.113.0/24",
            rir: "APNIC",
            domain: "cloudflare.com",
            datacenter: null,
          },
          classification: {
            type: family === 4 ? "broadcast" : "native",
            label: family === 4 ? "广播 IP (DE)" : "原生 IP",
            geolocated_country_code: family === 4 ? "SG" : "JP",
            registered_country_code: family === 4 ? "DE" : "JP",
            confidence: 96,
            source: "provider_verdict",
          },
          reputation: {
            available: false,
            purity_score: null,
            risk_score: null,
            pollution_score: null,
            risk_level: null,
            pollution_level: null,
            positive_signal_count: 0,
            valid_signal_count: 0,
            signals: {
              proxy: false,
              tor: false,
              vpn: false,
              datacenter: null,
              abuser: false,
              crawler: false,
            },
            database_scores: {},
            database_signals: {},
            available_sources: [],
            failed_sources: [],
            method: { id: "not-exposed", status: "unavailable" },
          },
          capabilities: { media_unlock: false, ai_unlock: false },
          provider: {
            id: "net-coffee",
            name: "Net.Coffee",
            homepage: "https://ip.net.coffee",
            base_source: "net-coffee",
            quality_sources: [],
            security_data_available: false,
          },
        },
        meta: {
          cache: "hit",
          stale: false,
          updated_at: updatedAt,
          expires_at: new Date(Date.now() + 23 * 60 * 60_000).toISOString(),
          stale_until: new Date(Date.now() + 7 * 86_400_000).toISOString(),
          warning: null,
        },
      });
    }

    if (url.pathname === "/api/public/ip-info/v1/latency") {
      const ip = url.searchParams.get("ip") ?? "";
      const uuid = url.searchParams.get("uuid") ?? "";
      const family = ip.includes(":") ? 6 : 4;
      const updatedAt = new Date(Date.now() - 3 * 60_000).toISOString();
      return json({
        ok: true,
        data: {
          uuid,
          schema_version: 5,
          address: { value: ip, family },
          classification: {
            type: family === 4 ? "broadcast" : "native",
            label: family === 4 ? "广播 IP (DE)" : "原生 IP",
            geolocated_country_code: family === 4 ? "SG" : "JP",
            registered_country_code: family === 4 ? "DE" : "JP",
            confidence: 96,
            source: "provider_verdict",
          },
          latency: {
            nodes: [
              { id: "n02", name: "香港", city: "香港", country_code: "HK", latency_ms: 19, status: "ok" },
              { id: "n03", name: "日本", city: "东京", country_code: "JP", latency_ms: 30, status: "ok" },
              { id: "n04", name: "新加坡", city: "新加坡", country_code: "SG", latency_ms: 51, status: "ok" },
              { id: "n09", name: "美西", city: "洛杉矶", country_code: "US", latency_ms: 129, status: "ok" },
              { id: "n11", name: "加拿大", city: "温哥华", country_code: "CA", latency_ms: 140, status: "ok" },
              { id: "n13", name: "德国", city: "法兰克福", country_code: "DE", latency_ms: 237, status: "ok" },
            ],
            available_count: 6,
            timeout_count: 0,
            provider_cached: false,
          },
          provider: {
            id: "net-coffee",
            name: "Net.Coffee",
            homepage: "https://ip.net.coffee",
            classification_available: true,
            latency_available: true,
          },
        },
        meta: {
          cache: "hit",
          stale: false,
          updated_at: updatedAt,
          expires_at: new Date(Date.now() + 57 * 60_000).toISOString(),
          stale_until: new Date(Date.now() + 24 * 60 * 60_000).toISOString(),
          warning: null,
        },
      });
    }

    if (url.pathname === "/api/rpc2") {
      const payload = (await request.json()) as {
        id?: number | string;
        method?: string;
        params?: {
          uuid?: string;
          type?: string;
          task_id?: number;
          hours?: number;
          metric_keys?: string[];
          entity_ids?: string[];
          tags?: { task_id?: string };
          start?: string;
          end?: string;
        };
      };
      const reply = (result: unknown) => json({ jsonrpc: "2.0", id: payload.id, result });
      const methodNotFound = () =>
        json({
          jsonrpc: "2.0",
          id: payload.id,
          error: { code: -32601, message: `Method not found: ${payload.method}` },
        });

      switch (payload.method) {
        case "public:queryMetrics": {
          // 各类 metric key 都要有响应:任何一类返回 Method not found 都会置位全局
          // 降级标志,把其余 metrics 路径一并拖下水(dev 与真实后端行为背离)。
          const metricKeys = payload.params?.metric_keys ?? [];
          if (metricKeys.some((key) => key.startsWith("ping."))) {
            return reply(pingMetricPayload(payload.params ?? {}));
          }
          if (
            metricKeys.some((key) => key === "traffic.up" || key === "traffic.down") ||
            (metricKeys.length === 2 && metricKeys.includes("net.out.rate") && metricKeys.includes("net.in.rate"))
          ) {
            return reply(trafficMetricPayload(payload.params ?? {}));
          }
          return reply(loadMetricPayload(payload.params ?? {}));
        }
        case "public:getPingMetricStats":
          // 统计接口不实现:api.ts 对它单独 catch 后会用 records 本地计算,足够 dev 用。
          return methodNotFound();
        case "public:getPublicPingTasks":
          return reply(pingTasks);
        case "common:getNodes":
          // 与 /api/nodes 一起失败，RPC 回退到 HTTP 时才会真正走到“读取失败”。
          if (nodesFailMode()) {
            return methodNotFound();
          }
          return reply(Object.fromEntries(publicNodes().map((node) => [node.uuid, node])));
        case "common:getNodesLatestStatus":
          return reply(latestStatus());
        case "common:getRecords": {
          const isPing = payload.params?.type === "ping";
          const records = isPing
            ? pingRecords(payload.params?.uuid, payload.params?.task_id)
            : loadRecords(payload.params?.uuid ?? nodes[0].uuid);
          return reply({ count: records.length, records, tasks: isPing ? pingTasks : [] });
        }
        default:
          // 未实现的方法返回标准错误,与真实后端一致——空对象伪装成功会让 dev 测不出接口缺失。
          return methodNotFound();
      }
    }

    return json({ message: `No mock for ${url.pathname}` }, { status: 404 });
  };
}
