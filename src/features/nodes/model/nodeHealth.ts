/** 首页的巡检状态：离线、告警、正常，以及还没拿到上报的“待定”。 */
export type NodeHealth = "ok" | "alert" | "offline" | "pending";

type ResourceKey = "cpuAvg" | "ramPct" | "diskPct";

export interface HealthReading {
  /** true 在线、false 离线、null 尚未拿到状态。 */
  online: boolean | null | undefined;
  /** 近 5 分钟平均 CPU；采样不够时为 null。 */
  cpuAvg: number | null;
  ramPct: number;
  diskPct: number;
  /** 每条线路近 10 分钟的丢包率；采样不够的为 null。 */
  lineLosses: readonly (number | null)[];
}

/** 一次判定的结果；下一次判定要靠它知道哪些原因还没解除。 */
export interface HealthVerdict {
  state: NodeHealth;
  /** 正在告警的资源。 */
  hot: readonly ResourceKey[];
  /** 线路是否全断。普通丢包不算告警，只在卡片的网络分区提示。 */
  linesDown: boolean;
  /** CPU 告警时的平均占用（整数），给文案用；没在告警时为 null。 */
  cpuAvg: number | null;
}

/** 占用到 alert 告警，回落到 clear 以下才解除，避免在边界来回跳。 */
const USAGE_LIMITS: Record<ResourceKey, { alert: number; clear: number }> = {
  cpuAvg: { alert: 80, clear: 70 },
  ramPct: { alert: 90, clear: 85 },
  diskPct: { alert: 90, clear: 85 },
};
const RESOURCE_KEYS = Object.keys(USAGE_LIMITS) as ResourceKey[];

/** 至少有这么多条线路才判断是否全断：只有一条时，也可能是探测目标自己挂了。 */
const MIN_LINES_FOR_OUTAGE = 2;
/** 每条线路丢包都到这个百分比算全断，任意一条回到 clear 以下就解除。 */
const OUTAGE_LOSS_PCT = { alert: 80, clear: 50 };

function areLinesDown(losses: HealthReading["lineLosses"], wasDown: boolean): boolean {
  const limit = wasDown ? OUTAGE_LOSS_PCT.clear : OUTAGE_LOSS_PCT.alert;
  return (
    losses.length >= MIN_LINES_FOR_OUTAGE && losses.every((loss) => loss != null && loss >= limit)
  );
}

const idle = (state: NodeHealth): HealthVerdict => ({
  state,
  hot: [],
  linesDown: false,
  cpuAvg: null,
});

export const PENDING_VERDICT = idle("pending");

/** 告警只表示这台机器需要处理。每个原因各自触发、各自解除，互不影响。 */
export function classifyNode(reading: HealthReading, previous?: HealthVerdict): HealthVerdict {
  if (reading.online == null) {
    return PENDING_VERDICT;
  }
  if (!reading.online) {
    return idle("offline");
  }
  const hot = RESOURCE_KEYS.filter((key) => {
    const { alert, clear } = USAGE_LIMITS[key];
    const value = reading[key];
    return value != null && value >= (previous?.hot.includes(key) ? clear : alert);
  });
  const linesDown = areLinesDown(reading.lineLosses, previous?.linesDown ?? false);
  return {
    state: hot.length > 0 || linesDown ? "alert" : "ok",
    hot,
    linesDown,
    cpuAvg: hot.includes("cpuAvg") ? Math.round(reading.cpuAvg ?? 0) : null,
  };
}

export function sameVerdict(a: HealthVerdict | undefined, b: HealthVerdict | undefined): boolean {
  return (
    a?.state === b?.state &&
    a?.hot.join() === b?.hot.join() &&
    a?.linesDown === b?.linesDown &&
    a?.cpuAvg === b?.cpuAvg
  );
}

/** 告警原因：label 是最要紧的一条，title 列出全部。线路全断排最前，其余按占用从高到低。 */
export function describeAlert(
  { hot, linesDown, cpuAvg }: HealthVerdict,
  usage: { ramPct: number; diskPct: number },
): { label: string; title: string } {
  const resources = {
    cpuAvg: { value: cpuAvg ?? 0, label: "CPU 持续", title: "CPU 近 5 分钟平均" },
    ramPct: { value: usage.ramPct, label: "内存", title: "内存" },
    diskPct: { value: usage.diskPct, label: "磁盘", title: "磁盘" },
  };
  const reasons = hot
    .map((key) => resources[key])
    .sort((a, b) => b.value - a.value)
    .map(({ value, label, title }) => ({
      label: `${label} ${Math.round(value)}%`,
      title: `${title} ${Math.round(value)}%`,
    }));
  if (linesDown) {
    reasons.unshift({ label: "线路全断", title: "近 10 分钟所有线路几乎都不通" });
  }
  return {
    label: reasons[0]?.label ?? "告警",
    title: reasons.map((reason) => reason.title).join("；"),
  };
}

export type HealthCounts = Record<NodeHealth, number>;

export function countHealth(health: ReadonlyMap<string, NodeHealth>): HealthCounts {
  const counts: HealthCounts = { ok: 0, alert: 0, offline: 0, pending: 0 };
  for (const state of health.values()) {
    counts[state] += 1;
  }
  return counts;
}
