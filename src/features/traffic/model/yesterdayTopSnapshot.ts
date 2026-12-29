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

/** 昨日流量不完整阈值（用户定）：coverage 小于 95% 即不完整，大于等于 95% 算完整。
 * 与 useYesterdayTrafficStats 的现算口径（COVERAGE_THRESHOLD = 0.95）同一口径，
 * 详情页/列表/弹窗/昨日最多轮播都用它判定，同一份快照不再出现两种结论。 */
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

function formatDateKey(year: number, month: number, day: number): string {
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

// 服务端快照脚本跑在北京时间（SG 时区，UTC+8），快照 date 字段是北京时间的日期：
// 昨日日期必须按 Asia/Shanghai 算，不能读访客本地时区，否则非 UTC+8 访客在午夜
// 前后窗口内会对不上快照日期、白白回退现算。
const SNAPSHOT_TIME_ZONE = "Asia/Shanghai";

/** 服务端时区（北京时间）的昨日日期：只由 nowMs 确定，与运行时本地时区无关。 */
export function yesterdayDateString(nowMs: number): string {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: SNAPSHOT_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const parts = fmt.formatToParts(new Date(nowMs));
  const part = (type: string) => Number(parts.find((item) => item.type === type)?.value);
  // 在 UTC 正午锚定后减一天：避开夏令时切换日的 23/25 小时问题
  // （Asia/Shanghai 本身无夏令时，正午锚定只是让减一天的语义与时区无关）。
  const anchor = new Date(Date.UTC(part("year"), part("month") - 1, part("day"), 12));
  anchor.setUTCDate(anchor.getUTCDate() - 1);
  return formatDateKey(anchor.getUTCFullYear(), anchor.getUTCMonth() + 1, anchor.getUTCDate());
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
export function snapshotMatchesYesterday(snapshot: YesterdayTopSnapshot, endMs: number): boolean {
  const timeZone = snapshot.timezone?.trim() || SNAPSHOT_SERVER_TIMEZONE;
  try {
    return snapshot.date === yesterdayDateStringInTimezone(endMs, timeZone);
  } catch {
    return snapshot.date === yesterdayDateStringInTimezone(endMs, SNAPSHOT_SERVER_TIMEZONE);
  }
}

/** 严格校验快照文件：坏节点只跳过该节点，保留其他好节点继续参与排名与总量
 * （与昨日流量统计的坏节点跳过逻辑一致）；只有文件整体结构非法（顶层不是对象、
 * 日期不对、nodes 不是数组）或没有任何可用节点时才返回 null，调用方回退现算。
 * coverage 非法（>1、<0、非数、缺失）时该节点直接跳过，不用其流量数——
 * 脏 coverage 不再静默置 0 标不完整继续用。 */
export function parseYesterdayTopSnapshot(value: unknown): YesterdayTopSnapshot | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return null;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.date !== "string" || !validDateString(record.date)) {
    return null;
  }
  if (!Array.isArray(record.nodes)) {
    return null;
  }
  const nodes: YesterdayTopSnapshotNode[] = [];
  for (const item of record.nodes) {
    if (typeof item !== "object" || item === null || Array.isArray(item)) {
      continue;
    }
    const node = item as Record<string, unknown>;
    if (typeof node.uuid !== "string" || node.uuid.length === 0) {
      continue;
    }
    if (!validBytes(node.trafficUp) || !validBytes(node.trafficDown)) {
      continue;
    }
    if (!validCoverage(node.coverage)) {
      continue;
    }
    const hasSamples =
      typeof node.hasSamples === "boolean"
        ? node.hasSamples
        : node.trafficUp + node.trafficDown > 0;
    nodes.push({
      uuid: node.uuid,
      trafficUp: node.trafficUp,
      trafficDown: node.trafficDown,
      coverage: node.coverage,
      hasSamples,
    });
  }
  if (nodes.length === 0) {
    return null;
  }
  // 时区/生成时刻是可选字段：老格式的快照没有也不算坏，匹配时按服务端时区算。
  const snapshot: YesterdayTopSnapshot = { date: record.date, nodes };
  if (typeof record.timezone === "string" && record.timezone.trim()) {
    snapshot.timezone = record.timezone.trim();
  }
  if (typeof record.generatedAt === "number" && Number.isFinite(record.generatedAt)) {
    snapshot.generatedAt = record.generatedAt;
  }
  return snapshot;
}
