/** 首页的巡检状态：离线、告警、正常，以及还没拿到上报的“待定”。 */
export type NodeHealth = "ok" | "alert" | "offline" | "pending";

type ResourceKey = "cpuPct" | "ramPct" | "diskPct";

export interface HealthReading extends Record<ResourceKey, number> {
  /** true 在线、false 离线、null 尚未拿到状态。 */
  online: boolean | null | undefined;
  /** 各线路里最重的丢包；没有数据为 null。 */
  loss: number | null;
}

/** 一次判定的结果；下一次判定要靠它知道哪些资源还在告警中。 */
export interface HealthVerdict {
  state: NodeHealth;
  /** 正在告警的资源。丢包不记：它没有缓冲区间，只看当前值。 */
  hot: readonly ResourceKey[];
}

const RESOURCE_LABELS: Record<ResourceKey, string> = {
  cpuPct: "CPU",
  ramPct: "内存",
  diskPct: "磁盘",
};
const RESOURCE_KEYS = Object.keys(RESOURCE_LABELS) as ResourceKey[];

const ALERT_LOSS_PCT = 1;
const ALERT_USAGE_PCT = 90;
/** 占用回落到这个值以下才解除告警，避免在 90% 附近来回跳，让筛选结果一直变。 */
const CLEAR_USAGE_PCT = 85;

const isLossy = (loss: number | null): loss is number => loss != null && loss >= ALERT_LOSS_PCT;

/**
 * 每项资源各自记着是否在告警：只有自己到过 90% 的才适用 85% 的解除线，
 * 丢包或别的资源告警过不算。
 */
export function classifyNode(reading: HealthReading, previous?: HealthVerdict): HealthVerdict {
  if (reading.online == null) {
    return { state: "pending", hot: [] };
  }
  if (!reading.online) {
    return { state: "offline", hot: [] };
  }
  const hot = RESOURCE_KEYS.filter(
    (key) => reading[key] >= (previous?.hot.includes(key) ? CLEAR_USAGE_PCT : ALERT_USAGE_PCT),
  );
  return { state: hot.length > 0 || isLossy(reading.loss) ? "alert" : "ok", hot };
}

export function sameVerdict(a: HealthVerdict | undefined, b: HealthVerdict | undefined): boolean {
  return a?.state === b?.state && a?.hot.join() === b?.hot.join();
}

/** 告警原因：丢包优先，其次是正在告警的资源里占用最高的一项。carrier 是丢包最重的线路，认不出时不写。 */
export function describeAlert(
  reading: HealthReading,
  hot: HealthVerdict["hot"],
  carrier = "",
): string {
  if (isLossy(reading.loss)) {
    return `${carrier}丢包 ${reading.loss.toFixed(1)}%`;
  }
  const worst = (hot.length > 0 ? hot : RESOURCE_KEYS).reduce((top, key) =>
    reading[key] > reading[top] ? key : top,
  );
  return `${RESOURCE_LABELS[worst]} ${Math.round(reading[worst])}%`;
}

/** 几条线路里最重的丢包；都没有数据时为 null。 */
export function worstLossOf(losses: readonly (number | null | undefined)[]): number | null {
  const known = losses.filter((loss): loss is number => loss != null && Number.isFinite(loss));
  return known.length > 0 ? Math.max(...known) : null;
}

export type HealthCounts = Record<NodeHealth, number>;

export function countHealth(health: ReadonlyMap<string, NodeHealth>): HealthCounts {
  const counts: HealthCounts = { ok: 0, alert: 0, offline: 0, pending: 0 };
  for (const state of health.values()) {
    counts[state] += 1;
  }
  return counts;
}
