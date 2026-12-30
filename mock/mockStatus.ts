import { GIB, MIB, TIB, nodes } from "./mockNodes";
import { OFFLINE_LAST_SEEN_AT, statusProfiles } from "./mockProfiles";

// 实时状态与负载历史。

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

export function latestStatus() {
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

export function loadRecords(uuid: string) {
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

export function loadMetricPayload(params: { metric_keys?: string[]; entity_ids?: string[] }) {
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
