import type { NodeInfo, NodeMetrics } from "@/types/komari";
import {
  alignEmptyMetricsTotals,
  emptyMetrics,
  mergeRealtime,
  normalizeRealtime,
  resolveOnline,
  shallowEqualMetrics,
} from "./nodeRealtime";
import type { NodeStoreState } from "./nodeStoreState";
import {
  EMPTY_TRAFFIC_TREND,
  updateTrafficTrendSeries,
  type NodeTrafficTrend,
} from "./trafficTrend";

// 把接口返回并进仓库状态：纯函数，只算出新索引和变动的节点，不提交也不通知。

/** 会影响界面的节点资料字段；updated_at 是未展示的心跳字段，不应触发整个节点列表重渲染。 */
const NODE_INFO_KEYS = [
  "uuid",
  "name",
  "group",
  "region",
  "hidden",
  "ipv4",
  "ipv6",
  "cpu_name",
  "cpu_cores",
  "arch",
  "virtualization",
  "os",
  "kernel_version",
  "gpu_name",
  "mem_total",
  "swap_total",
  "disk_total",
  "weight",
  "price",
  "billing_cycle",
  "auto_renewal",
  "currency",
  "expired_at",
  "tags",
  "public_remark",
  "traffic_limit",
  "traffic_limit_type",
  "created_at",
] as const satisfies readonly (keyof NodeInfo)[];

function isSameNodeInfo(left: NodeInfo, right: NodeInfo) {
  return NODE_INFO_KEYS.every((key) => left[key] === right[key]);
}

/** 写时复制的索引：安静的一轮不克隆整张表。 */
function createIndexDraft<T>(base: Record<string, T>) {
  let next = base;
  return {
    set(key: string, value: T) {
      if (next === base) {
        next = { ...base };
      }
      next[key] = value;
    },
    get value() {
      return next;
    },
  };
}

function advanceTrafficTrend(previous: NodeTrafficTrend, metrics: NodeMetrics) {
  const { netUp, netDown, updatedAt, online } = metrics;
  const up = updateTrafficTrendSeries(previous.up, netUp, updatedAt, online);
  const down = updateTrafficTrendSeries(previous.down, netDown, updatedAt, online);
  if (!up.changed && !down.changed) {
    return null;
  }
  return {
    up: up.series,
    down: down.series,
    snapshot: { up: up.series.snapshot, down: down.series.snapshot },
  };
}

function mergeStatusRecord(record: unknown, meta: NodeInfo, previous: NodeMetrics): NodeMetrics {
  const online = resolveOnline(record);
  const realtime = normalizeRealtime(record, meta, previous);
  return realtime ? mergeRealtime(previous, realtime, online) : { ...previous, online };
}

export interface StatusMergeResult {
  metricsByUuid: Record<string, NodeMetrics>;
  trafficTrends: Record<string, NodeTrafficTrend>;
  touchedMetrics: string[];
  touchedTrafficTrends: string[];
}

export function mergeLatestStatus(
  base: NodeStoreState,
  records: Record<string, unknown>,
): StatusMergeResult {
  const metrics = createIndexDraft(base.metricsByUuid);
  const trends = createIndexDraft(base.trafficTrends);
  const touchedMetrics: string[] = [];
  const touchedTrafficTrends: string[] = [];

  for (const uuid of base.order) {
    const meta = base.metaByUuid[uuid];
    const previous = base.metricsByUuid[uuid];
    if (!meta || !previous) {
      continue;
    }
    const merged = mergeStatusRecord(records[uuid], meta, previous);
    if (!shallowEqualMetrics(previous, merged)) {
      metrics.set(uuid, merged);
      touchedMetrics.push(uuid);
    } else if (merged.updatedAt !== previous.updatedAt) {
      // 只有心跳时间推进、指标值全都没变：新值照存（不丢“更新于”时间），但不通知订阅方。
      metrics.set(uuid, merged);
    }

    const trend = advanceTrafficTrend(base.trafficTrends[uuid] ?? EMPTY_TRAFFIC_TREND, merged);
    if (trend) {
      trends.set(uuid, trend);
      touchedTrafficTrends.push(uuid);
    }
  }

  return {
    metricsByUuid: metrics.value,
    trafficTrends: trends.value,
    touchedMetrics,
    touchedTrafficTrends,
  };
}

export interface NodeListMergeResult {
  next: NodeStoreState;
  touchedMeta: Set<string>;
  touchedMetrics: Set<string>;
  /** 节点增删、换序。 */
  orderChanged: boolean;
  /** 可见列表变化：换序，或有节点切换了隐藏。 */
  visibleListChanged: boolean;
}

export function mergeNodeList(base: NodeStoreState, nodes: NodeInfo[]): NodeListMergeResult {
  const sorted = [...nodes].sort((left, right) => left.weight - right.weight);
  const order = sorted.map((node) => node.uuid);
  const orderChanged =
    order.length !== base.order.length || order.some((uuid, index) => uuid !== base.order[index]);
  const metaByUuid: Record<string, NodeInfo> = {};
  const metricsByUuid: Record<string, NodeMetrics> = {};
  const trafficTrends: Record<string, NodeTrafficTrend> = {};
  const touchedMeta = new Set<string>();
  const touchedMetrics = new Set<string>();

  for (const info of sorted) {
    const { uuid } = info;
    const previousMeta = base.metaByUuid[uuid];
    if (previousMeta && isSameNodeInfo(previousMeta, info)) {
      metaByUuid[uuid] = previousMeta;
    } else {
      metaByUuid[uuid] = { ...info };
      touchedMeta.add(uuid);
    }

    const previousMetrics = base.metricsByUuid[uuid];
    const metrics = previousMetrics
      ? alignEmptyMetricsTotals(previousMetrics, info)
      : emptyMetrics(info, null);
    metricsByUuid[uuid] = metrics;
    if (!previousMetrics || !shallowEqualMetrics(previousMetrics, metrics)) {
      touchedMetrics.add(uuid);
    }
    trafficTrends[uuid] = base.trafficTrends[uuid] ?? EMPTY_TRAFFIC_TREND;
  }

  for (const uuid of base.order) {
    if (!(uuid in metaByUuid)) {
      touchedMeta.add(uuid);
      touchedMetrics.add(uuid);
    }
  }

  const visibilityChanged = [...touchedMeta].some(
    (uuid) => Boolean(base.metaByUuid[uuid]?.hidden) !== Boolean(metaByUuid[uuid]?.hidden),
  );

  return {
    next: { ...base, order, metaByUuid, metricsByUuid, trafficTrends },
    touchedMeta,
    touchedMetrics,
    orderChanged,
    visibleListChanged: orderChanged || visibilityChanged,
  };
}
