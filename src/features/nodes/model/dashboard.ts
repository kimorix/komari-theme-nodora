import type { NodeMetrics } from "@/types/komari";
import { HOUR_MS, MINUTE_MS } from "@/utils/time";
import type { TodayTrafficSample } from "@/features/traffic/model/trafficStats";

// 同一轮询中节点上报时间可能相差几秒，以分钟对齐，每台只计一次。
export function hourlyRates(samples: Record<string, TodayTrafficSample[]>, end: number) {
  const start = end - HOUR_MS;
  const totals = new Map<number, TodayTrafficSample>();
  for (const rows of Object.values(samples)) {
    const latest = new Map<number, TodayTrafficSample>();
    for (const point of rows) {
      if (!Number.isFinite(point.timeMs) || point.timeMs < start || point.timeMs > end) {
        continue;
      }
      const key = Math.floor(point.timeMs / MINUTE_MS);
      if ((latest.get(key)?.timeMs ?? -Infinity) < point.timeMs) {
        latest.set(key, point);
      }
    }
    for (const [key, point] of latest) {
      const prev = totals.get(key);
      totals.set(key, {
        timeMs: Math.max(prev?.timeMs ?? start, point.timeMs),
        up: (prev?.up ?? 0) + point.up,
        down: (prev?.down ?? 0) + point.down,
      });
    }
  }
  return [...totals.values()].sort((a, b) => a.timeMs - b.timeMs);
}

type Resource = Pick<
  NodeMetrics,
  | "online"
  | "cpuPct"
  | "ramUsed"
  | "ramTotal"
  | "diskUsed"
  | "diskTotal"
  | "connectionsTcp"
  | "connectionsUdp"
  | "process"
>;

// 离线节点只保留上次上报，不能混进实时使用量。CPU 取节点平均，内存和磁盘按容量加权。
export function summarizeResources(nodes: readonly { cores: number; metrics?: Resource }[]) {
  const result = {
    count: 0,
    cores: 0,
    onlineCores: 0,
    cpu: 0,
    ram: 0,
    ramTotal: 0,
    disk: 0,
    diskTotal: 0,
    tcp: 0,
    udp: 0,
    processes: 0,
  };
  for (const { cores, metrics } of nodes) {
    result.cores += cores;
    if (metrics?.online !== true) {
      continue;
    }
    result.count++;
    result.onlineCores += cores;
    result.cpu += metrics.cpuPct;
    result.ram += metrics.ramUsed;
    result.ramTotal += metrics.ramTotal;
    result.disk += metrics.diskUsed;
    result.diskTotal += metrics.diskTotal;
    result.tcp += metrics.connectionsTcp;
    result.udp += metrics.connectionsUdp;
    result.processes += metrics.process;
  }
  if (result.count) {
    result.cpu /= result.count;
  }
  return result;
}

export function percentage(used: number, total: number) {
  return total > 0 ? (used / total) * 100 : null;
}

export function resourceLabel(used: number, total: number) {
  if (total <= 0) {
    return "—";
  }
  const unit = total >= 1024 ** 4 ? 4 : total >= 1024 ** 3 ? 3 : 2;
  const fmt = (value: number) => {
    const amount = value / 1024 ** unit;
    return String(Number(amount.toFixed(amount >= 100 ? 0 : 1)));
  };
  return `${fmt(used)} / ${fmt(total)} ${["MB", "GB", "TB"][unit - 2]}`;
}
