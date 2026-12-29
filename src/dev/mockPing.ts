import { nodes } from "./mockNodes";
import { OFFLINE_LAST_SEEN_AT, isProfileOnline, statusProfiles } from "./mockProfiles";

// Ping 任务、延迟/丢包指标与旧版记录。

export const pingTasks = [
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
export function pingMetricPayload(params: {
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
          if (!isProfileOnline(index) && pointTime > OFFLINE_LAST_SEEN_AT) {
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

export function pingRecords(uuid?: string, taskId = 1) {
  const taskClients = pingTasks.find((task) => task.id === taskId)?.clients ?? [];
  const clients = taskClients.filter((client) => !uuid || client === uuid);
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
