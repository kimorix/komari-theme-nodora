import { isRecord } from "@/utils/guards";
import { isFiniteNumber } from "@/utils/numbers";
import type { NodeTrafficTotals } from "@/types/komari";
import { validBytes } from "./traffic";

// 昨日流量快照：Komari 指标保留期只有约 1 天，现算“昨日”会在一天内不断缩水
// （早上还剩约 10 小时、晚上只剩最后 1 个多小时），昨日最多条目会跟着变、且不准。
// 因此服务端每天 23:55（当天）与 00:10（次日）各跑一次快照脚本，把完整一天的
// 各节点上下行合计冻结到 yesterday-top.json；面板读到与北京时间昨日日期相符的
// 快照时直接用它，不再现算；快照缺失、过期或格式不对时回退现算（带不完整标注）。

interface YesterdayTopSnapshotNode extends NodeTrafficTotals {
  /** 该节点当天的 5 分钟采样桶覆盖率（0~1），快照脚本在 23:55 跑时约 0.997。 */
  coverage: number;
  hasSamples: boolean;
}

export interface YesterdayTopSnapshot {
  date: string;
  nodes: YesterdayTopSnapshotNode[];
  /**
   * 快照生成端所在的时区（IANA 名，如 "Asia/Shanghai"）；快照文件里没有该字段时
   * 默认按服务端时区算（见 SERVER_TIMEZONE）。
   */
  timezone?: string;
  /** 快照生成时刻（毫秒时间戳），有则可作时区字段的补充校验。 */
  generatedAt?: number;
}

/**
 * 快照生成端所在的时区：快照脚本跑在面板服务器上、每天 23:55/00:10 按北京时间冻结，
 * 快照文件里只有 `YYYY-MM-DD` 字符串、没有时区信息。
 * 快照生成端不在本仓库、改不了格式，所以前端默认按北京时间（UTC+8）算昨日日期，
 * 而不是浏览器本地时区——否则用户在 UTC 时区/旅行跨时区时日期恒对不上、永久回落 live。
 * 快照文件一旦带上 timezone 字段，即按该字段算（见 snapshotMatchesYesterday）。
 */
const SNAPSHOT_SERVER_TIMEZONE = "Asia/Shanghai";

/** 昨日用量覆盖率下限。快照和现算使用同一判定。 */
export const SNAPSHOT_COVERAGE_THRESHOLD = 0.95;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 格式关之外再验真实日期：2026-13-45、2026-02-30 这类不存在的日期也判非法。 */
function validDateString(value: string): boolean {
  if (!DATE_RE.test(value)) {
    return false;
  }
  const year = Number(value.slice(0, 4));
  const month = Number(value.slice(5, 7));
  const day = Number(value.slice(8, 10));
  if (month < 1 || month > 12 || day < 1) {
    return false;
  }
  // 当月最后一天：下月 0 号即本月末日，闰年 2 月自动算对。
  return day <= new Date(Date.UTC(year, month, 0)).getUTCDate();
}
function validCoverage(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 && value <= 1;
}

const TIMEZONE_DATE_FORMATTER_CACHE = new Map<string, Intl.DateTimeFormat>();

function timezoneDateFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = TIMEZONE_DATE_FORMATTER_CACHE.get(timeZone);
  if (cached) {
    return cached;
  }
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  TIMEZONE_DATE_FORMATTER_CACHE.set(timeZone, formatter);
  return formatter;
}

/** 指定时区的昨日日期：先取该时区的今天，再减一天（不依赖浏览器本地时区）。 */
export function yesterdayDateStringInTimezone(nowMs: number, timeZone: string): string {
  const parts = timezoneDateFormatter(timeZone).formatToParts(new Date(nowMs));
  const values: Record<string, string> = {};
  for (const part of parts) {
    values[part.type] = part.value;
  }
  const todayUtc = Date.UTC(
    Number(values.year),
    Number(values.month) - 1,
    Number(values.day),
  );
  const yesterday = new Date(todayUtc - 24 * 60 * 60 * 1000);
  return yesterday.toISOString().slice(0, 10);
}

/**
 * 快照日期是否等于昨日：按快照自带的 timezone 字段算（没有则按服务端时区
 * Asia/Shanghai 算，见 SNAPSHOT_SERVER_TIMEZONE）；时区名非法时也回落服务端时区，
 * 不让一张坏字段的快照永久失效。
 */
export function snapshotMatchesYesterday(snapshot: YesterdayTopSnapshot, nowMs: number): boolean {
  const timeZone = snapshot.timezone?.trim() || SNAPSHOT_SERVER_TIMEZONE;
  try {
    return snapshot.date === yesterdayDateStringInTimezone(nowMs, timeZone);
  } catch {
    return snapshot.date === yesterdayDateStringInTimezone(nowMs, SNAPSHOT_SERVER_TIMEZONE);
  }
}

/** 坏节点返回 null。coverage 非法（>1、<0、非数、缺失）也算坏：不静默置 0 继续用它的流量数。 */
function parseSnapshotNode(value: unknown): YesterdayTopSnapshotNode | null {
  if (!isRecord(value)) {
    return null;
  }
  const { uuid, trafficUp, trafficDown, coverage, hasSamples } = value;
  if (typeof uuid !== "string" || uuid.length === 0) {
    return null;
  }
  if (!validBytes(trafficUp) || !validBytes(trafficDown) || !validCoverage(coverage)) {
    return null;
  }
  return {
    uuid,
    trafficUp,
    trafficDown,
    coverage,
    hasSamples: typeof hasSamples === "boolean" ? hasSamples : trafficUp + trafficDown > 0,
  };
}

/**
 * 严格校验快照文件：坏节点只跳过自己，好节点继续参与排名与总量；
 * 整体结构不对（顶层不是对象、日期不对、nodes 不是数组）或没有可用节点时返回 null，调用方回退现算。
 */
export function parseYesterdayTopSnapshot(value: unknown): YesterdayTopSnapshot | null {
  if (!isRecord(value) || typeof value.date !== "string" || !validDateString(value.date)) {
    return null;
  }
  const items: unknown[] = Array.isArray(value.nodes) ? value.nodes : [];
  const nodes = items.map(parseSnapshotNode).filter((node) => node !== null);
  if (nodes.length === 0) {
    return null;
  }
  // 时区/生成时刻是可选字段：老格式的快照没有也不算坏，匹配时按服务端时区算。
  const timezone = typeof value.timezone === "string" ? value.timezone.trim() : "";
  return {
    date: value.date,
    nodes,
    ...(timezone ? { timezone } : {}),
    ...(isFiniteNumber(value.generatedAt) ? { generatedAt: value.generatedAt } : {}),
  };
}
