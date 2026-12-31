// 当期流量基线：面板的“已用”本应是本计费周期的用量，但 agent 上报的是
// 自开机累计的网卡计数器（network.totalUp/totalDown），从不按重置日归零。
// 这里用“当前累计 − 周期开始那一刻的累计（基线）”算出当期用量；基线由
// 面板服务器上的定时脚本在每次重置日快照后写进主题配置（trafficBaselines）。
// 基线对不上当前周期（还没快照、或已过期）时回退到累计值，不编数。
//
// 口径：累计与基线必须同一口径。vnstat 机器的累计是 vnstat 累计，
// 基线就是 vnstat 在周期开始时的累计；没装 vnstat 的机器累计回退到
// agent 计数器，基线就是 agent 计数器在周期开始时的值。调用方负责把
// 各台自己的累计来源喂进来，本函数只做“累计 − 基线”。

import { shanghaiDateParts } from "@/utils/time";
import { formatDateParts, isResetDay, resolveCycleStart } from "./trafficCycle";

export interface TrafficBaseline {
  /** 重置日（1–31），与基线所属周期一致，仅作校验。 */
  resetDay: number;
  /** 基线所属周期的开始日期（Asia/Shanghai 日期，YYYY-MM-DD）。 */
  periodStart: string;
  /** 周期开始那一刻的累计上行（字节）。 */
  baselineUp: number;
  /** 周期开始那一刻的累计下行（字节）。 */
  baselineDown: number;
  /** 快照时间（ISO）。 */
  baselineAt: string;
}

function isPeriodStart(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    !Number.isNaN(new Date(`${value}T00:00:00`).getTime())
  );
}

function isNonNegativeBytes(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isBaseline(value: unknown): value is TrafficBaseline {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return false;
  }
  const entry = value as Record<string, unknown>;
  return (
    isResetDay(entry.resetDay) &&
    isPeriodStart(entry.periodStart) &&
    isNonNegativeBytes(entry.baselineUp) &&
    isNonNegativeBytes(entry.baselineDown) &&
    typeof entry.baselineAt === "string" &&
    entry.baselineAt.trim() !== ""
  );
}

export function normalizeTrafficBaselines(value: unknown): Record<string, TrafficBaseline> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  // 固定键序，避免同一份配置因编辑顺序不同被误判为未保存。
  return Object.fromEntries(
    Object.entries(value)
      .filter(([uuid, baseline]) => uuid.trim() !== "" && isBaseline(baseline))
      .sort(([left], [right]) => left.localeCompare(right)),
  );
}

/**
 * 当前计费周期的开始日期（Asia/Shanghai 日期，YYYY-MM-DD），
 * 与 trafficForecast.getTrafficCycleProgress 用同一套起止口径。
 */
export function getTrafficPeriodStart(resetDay: number, now: number): string | null {
  if (!isResetDay(resetDay) || !Number.isFinite(now)) {
    return null;
  }
  return formatDateParts(resolveCycleStart(shanghaiDateParts(now), resetDay));
}

interface PeriodTraffic {
  period: { up: number; down: number };
  monthly: boolean;
}

/** 标注月流量和计算当期用量必须使用相同的基线判定。 */
export function hasPeriodBaseline(
  day: number | null | undefined,
  baseline: TrafficBaseline | undefined | null,
  now: number,
): baseline is TrafficBaseline {
  return !!baseline && isResetDay(day) && getTrafficPeriodStart(day, now) === baseline.periodStart;
}

/**
 * 把累计上/下行换算成当期用量。基线存在且其 periodStart 与当前周期一致
 * 时做减法（结果截到 ≥ 0，防止机器中途重启导致计数器回绕出负数）；
 * 否则（无基线、重置日无效、基线过期）原样返回累计值，保持老行为。
 * 传入的累计与基线必须是同一口径（vnstat 机器喂 vnstat 累计与 vnstat
 * 基线；其余机器喂 agent 计数器与 agent 基线），本函数不校验口径。
 */
export function resolvePeriodTraffic(
  trafficUp: number,
  trafficDown: number,
  resetDay: number | null | undefined,
  baseline: TrafficBaseline | null | undefined,
  now: number,
): PeriodTraffic {
  if (!hasPeriodBaseline(resetDay, baseline, now)) {
    return { period: { up: trafficUp, down: trafficDown }, monthly: false };
  }
  return {
    period: {
      up: Math.max(0, trafficUp - baseline.baselineUp),
      down: Math.max(0, trafficDown - baseline.baselineDown),
    },
    monthly: true,
  };
}
