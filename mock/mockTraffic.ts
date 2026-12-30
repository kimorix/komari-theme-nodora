import { MIB, TIB, nodes } from "./mockNodes";
import { isProfileOnline, statusProfiles } from "./mockProfiles";

// 流量与速率的指标序列。

const FIVE_MINUTES_MS = 5 * 60 * 1000;

interface TrafficParams {
  metric_keys?: string[];
  entity_ids?: string[];
  start?: string;
  end?: string;
}

function todayStart() {
  return new Date().setHours(0, 0, 0, 0);
}

function parseTime(value: string | undefined, fallback: number) {
  const time = Date.parse(value ?? "");
  return Number.isFinite(time) ? time : fallback;
}

const HOME_HISTORY_METRICS = ["net.out.rate", "net.in.rate", "cpu.usage"];

/** 首页近一小时曲线：上下行速率，以及巡检判定用的 CPU。 */
export function isRateOnlyQuery(metricKeys: string[]) {
  return (
    metricKeys.includes("net.out.rate") &&
    metricKeys.every((key) => HOME_HISTORY_METRICS.includes(key))
  );
}

/** 演示短时下载突发和持续双向传输，覆盖两种不同高度的峰。 */
function burstRate(index: number, pointIndex: number, up: boolean) {
  const minute = pointIndex + Math.sin(index);
  const burst = (at: number, duration: number) => Math.exp(-(((minute - at) / duration) ** 2));
  const peak = 7 * burst(41, 1.6) + 9 * burst(45, 1.2) + 5 * burst(48, 4) + 8 * burst(54, 1.3);
  const wave = 0.7 + 0.28 * Math.sin(minute * 1.7 + index);
  return up
    ? statusProfiles[index][5] * (wave + peak * 1.7 + 0.5 * burst(14, 1))
    : statusProfiles[index][6] * (wave + peak * 0.8 + 4 * burst(14, 1));
}

function trafficSample(metricKey: string, index: number, pointIndex: number) {
  const phase = pointIndex / 9 + index * 0.8;
  switch (metricKey) {
    case "traffic.up":
    case "net.total.up":
      return (12 + index * 3) * MIB * (0.72 + Math.sin(phase) * 0.24);
    case "traffic.down":
    case "net.total.down":
      return (28 + index * 5) * MIB * (0.74 + Math.cos(phase) * 0.22);
    case "net.out.rate":
      return statusProfiles[index][5] * (0.62 + Math.sin(phase) * 0.34);
    default:
      return statusProfiles[index][6] * (0.66 + Math.cos(phase) * 0.3);
  }
}

function homeSample(metricKey: string, index: number, pointIndex: number, rateOnly: boolean) {
  if (metricKey === "cpu.usage") {
    return statusProfiles[index][0];
  }
  return rateOnly
    ? burstRate(index, pointIndex, metricKey === "net.out.rate")
    : trafficSample(metricKey, index, pointIndex);
}

export function trafficMetricPayload(params: TrafficParams) {
  const start = parseTime(params.start, todayStart());
  const end = parseTime(params.end, Date.now());
  const entityIds = params.entity_ids?.length ? params.entity_ids : nodes.map((node) => node.uuid);
  const metricKeys = params.metric_keys ?? [];
  const rateOnly = isRateOnlyQuery(metricKeys);
  const intervalMs = rateOnly ? FIVE_MINUTES_MS / 5 : FIVE_MINUTES_MS;
  const pointCount = Math.max(1, Math.ceil((end - start) / intervalMs));
  const pastWindow = end <= todayStart();
  const series = entityIds.flatMap((uuid) => {
    const index = nodes.findIndex((node) => node.uuid === uuid);
    // 离线节点没有实时采样。
    if (index < 0 || !isProfileOnline(index)) {
      return [];
    }
    // 过去窗口（昨日）：这台前 6 小时没有采样，用来展示“昨日数据不完整”。
    const skipPoints = pastWindow && uuid === "new-york-worker-01" ? 72 : 0;
    return metricKeys.map((metricKey) => {
      // net.total 是累计计数器：以 1TiB 为基数逐点累加增量，与真实后端口径一致。
      const isCounter = metricKey.startsWith("net.total.");
      let cumulative = 1 * TIB;
      return {
        metric_key: metricKey,
        entity_id: uuid,
        interval_seconds: intervalMs / 1000,
        points: Array.from({ length: pointCount - skipPoints }, (_, offset) => {
          const pointIndex = offset + skipPoints;
          const sample = homeSample(metricKey, index, pointIndex, rateOnly);
          cumulative += Math.max(0, sample);
          return {
            time: new Date(start + pointIndex * intervalMs).toISOString(),
            value: isCounter ? cumulative : Math.max(0, sample),
            count: 1,
          };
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
