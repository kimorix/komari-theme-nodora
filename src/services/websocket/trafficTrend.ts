import type { TrafficTrendSample } from "@/types/komari";

// 节点卡片上下行趋势点阵的环形缓冲：纯函数，由 wsStore 在每次状态刷新时推进。

interface TrafficTrendSeries {
  buffer: TrafficTrendSample[];
  start: number;
  size: number;
  signature: string;
  snapshot: TrafficTrendSample[];
}

export interface NodeTrafficTrend {
  up: TrafficTrendSeries;
  down: TrafficTrendSeries;
  snapshot: {
    up: TrafficTrendSample[];
    down: TrafficTrendSample[];
  };
}

const TRAFFIC_TREND_SAMPLE_COUNT = 18;
/** 有流量时的最低柱高，保证看得见。 */
const MIN_ACTIVE_LEVEL = 0.2;
const EMPTY_TRAFFIC_TREND_SAMPLE: TrafficTrendSample = {
  value: 0,
  level: 0.25,
  opacity: 0.52,
};
const EMPTY_TRAFFIC_TREND_SNAPSHOT = Array.from(
  { length: TRAFFIC_TREND_SAMPLE_COUNT },
  () => EMPTY_TRAFFIC_TREND_SAMPLE,
);
const EMPTY_TRAFFIC_TREND_SERIES: TrafficTrendSeries = {
  buffer: [],
  start: 0,
  size: 0,
  signature: "",
  snapshot: EMPTY_TRAFFIC_TREND_SNAPSHOT,
};
const EMPTY_NODE_TRAFFIC_TREND_SNAPSHOT = {
  up: EMPTY_TRAFFIC_TREND_SNAPSHOT,
  down: EMPTY_TRAFFIC_TREND_SNAPSHOT,
};
export const EMPTY_TRAFFIC_TREND: NodeTrafficTrend = {
  up: EMPTY_TRAFFIC_TREND_SERIES,
  down: EMPTY_TRAFFIC_TREND_SERIES,
  snapshot: EMPTY_NODE_TRAFFIC_TREND_SNAPSHOT,
};

function materializeTrafficTrendSnapshot(
  buffer: TrafficTrendSample[],
  start: number,
  size: number,
) {
  if (size <= 0) {
    return EMPTY_TRAFFIC_TREND_SNAPSHOT;
  }

  const snapshot = new Array<TrafficTrendSample>(TRAFFIC_TREND_SAMPLE_COUNT);
  const padding = TRAFFIC_TREND_SAMPLE_COUNT - size;

  for (let i = 0; i < padding; i++) {
    snapshot[i] = EMPTY_TRAFFIC_TREND_SAMPLE;
  }

  for (let i = 0; i < size; i++) {
    snapshot[padding + i] = buffer[(start + i) % TRAFFIC_TREND_SAMPLE_COUNT]!;
  }

  return snapshot;
}

/** 与现有样本里的最大值相比，算出新样本的柱高与透明度。 */
function createTrafficTrendSample(value: number, series: TrafficTrendSeries): TrafficTrendSample {
  if (value <= 0) {
    return EMPTY_TRAFFIC_TREND_SAMPLE;
  }
  const values = listSamples(series).map((sample) => sample.value);
  const level = Math.max(MIN_ACTIVE_LEVEL, value / Math.max(value, ...values));
  return { value, level, opacity: 0.4 + level * 0.48 };
}

/** 按时间先后列出已有样本。 */
function listSamples({ buffer, start, size }: TrafficTrendSeries): TrafficTrendSample[] {
  return Array.from(
    { length: size },
    (_, index) => buffer[(start + index) % TRAFFIC_TREND_SAMPLE_COUNT]!,
  );
}

/** 写入一个样本；满了就覆盖最旧的那个。 */
function appendSample(series: TrafficTrendSeries, sample: TrafficTrendSample) {
  const { start, size } = series;
  const buffer = [...series.buffer];
  buffer[(start + size) % TRAFFIC_TREND_SAMPLE_COUNT] = sample;
  return size < TRAFFIC_TREND_SAMPLE_COUNT
    ? { buffer, start, size: size + 1 }
    : { buffer, start: (start + 1) % TRAFFIC_TREND_SAMPLE_COUNT, size };
}

export function updateTrafficTrendSeries(
  prevSeries: TrafficTrendSeries,
  value: number,
  updatedAt: number,
  online: boolean | null,
) {
  if (online === false) {
    const alreadyEmpty = !prevSeries.signature && prevSeries.size === 0;
    return alreadyEmpty
      ? { series: prevSeries, changed: false }
      : { series: EMPTY_TRAFFIC_TREND_SERIES, changed: true };
  }

  const safeValue = Number.isFinite(value) && value > 0 ? value : 0;
  const signature = `${updatedAt || 0}:${safeValue}`;
  if (signature === prevSeries.signature) {
    return { series: prevSeries, changed: false };
  }

  const next = appendSample(prevSeries, createTrafficTrendSample(safeValue, prevSeries));
  return {
    series: {
      ...next,
      signature,
      snapshot: materializeTrafficTrendSnapshot(next.buffer, next.start, next.size),
    },
    changed: true,
  };
}
