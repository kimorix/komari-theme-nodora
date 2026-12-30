/** 首页的巡检状态：离线、告警、正常，以及还没拿到上报的“待定”。 */
export type NodeHealth = "ok" | "alert" | "offline" | "pending";

export interface HealthReading {
  /** true 在线、false 离线、null 尚未拿到状态。 */
  online: boolean | null | undefined;
  cpuPct: number;
  ramPct: number;
  diskPct: number;
  /** 各线路里最重的丢包；没有数据为 null。 */
  loss: number | null;
}

const ALERT_LOSS_PCT = 1;
const ALERT_USAGE_PCT = 90;
/** 占用回落到这个值以下才解除告警，避免在 90% 附近来回跳，让筛选结果一直变。 */
const CLEAR_USAGE_PCT = 85;

export function classifyNode(reading: HealthReading, previous?: NodeHealth): NodeHealth {
  if (reading.online == null) {
    return "pending";
  }
  if (!reading.online) {
    return "offline";
  }
  const limit = previous === "alert" ? CLEAR_USAGE_PCT : ALERT_USAGE_PCT;
  const usage = Math.max(reading.cpuPct, reading.ramPct, reading.diskPct);
  const lossy = reading.loss != null && reading.loss >= ALERT_LOSS_PCT;
  return lossy || usage >= limit ? "alert" : "ok";
}

/** 告警原因：丢包优先，其次占用最高的一项。 */
export function describeAlert({ cpuPct, ramPct, diskPct, loss }: HealthReading): string {
  if (loss != null && loss >= ALERT_LOSS_PCT) {
    return `丢包 ${loss.toFixed(1)}%`;
  }
  const [label, value] = [
    ["CPU", cpuPct] as const,
    ["内存", ramPct] as const,
    ["磁盘", diskPct] as const,
  ].reduce((worst, item) => (item[1] > worst[1] ? item : worst));
  return `${label} ${Math.round(value)}%`;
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
