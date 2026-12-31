import {
  getLoadRecords,
  getTodayTrafficMetrics,
  MetricApiUnavailableError,
  warnDegradedOnce,
} from "@/services/api";
import type { LoadRecord } from "@/types/komari";
import { rethrowIfAborted } from "@/utils/abort";
import { HOUR_MS } from "@/utils/time";
import { MIN_COMPARE_ELAPSED_MS } from "@/features/traffic/model/samePeriodCompare";
import {
  summarizeTodayTrafficMetrics,
  summarizeTodayTrafficRecords,
} from "@/features/traffic/model/trafficStats";
import {
  metricsCoverageIncomplete,
  recordsCoverageIncomplete,
  resolveYesterdayFromSnapshot,
  type WindowTrafficResult,
} from "@/features/traffic/model/yesterdayCoverage";
import { fetchBatchedLoadRecords } from "./loadRecordsBatch";
import { fetchYesterdaySnapshot } from "./yesterdaySnapshotSource";

const METRIC_TIMEOUT_MS = 6_000;
const RECORDS_TIMEOUT_MS = 8_000;
// live 回落的 records 只保留约 1 天：rangeHours 超出保留期时后端早已丢弃早段记录，
// 多要只会静默少算。钳制到 24h 保留期 + 1h 窗口起点基线；
// 不足的部分由 recordsCoverageIncomplete / metricsCoverageIncomplete 标不完整兜底。
// 快照机制（23:55/00:10 与兜底）是既定设计，不动。
const LIVE_FALLBACK_RETENTION_HOURS = 25;

/**
 * live 回落的 records 查询范围（小时）：窗口起点到现在 + 1 小时基线，
 * 再钳制到后端保留期内，不请求已被后端丢弃的数据。
 */
export function liveFallbackRangeHours(startMs: number, now: number = Date.now()): number {
  return Math.min(Math.ceil((now - startMs) / HOUR_MS) + 1, LIVE_FALLBACK_RETENTION_HOURS);
}

/** 实时查询按访客的本地日历取窗口。快照日期要用当前时刻在服务端时区判断。 */
export interface YesterdayRange {
  startMs: number;
  endMs: number;
  nowMs: number;
}

export interface YesterdayTrafficBatchResponse {
  /** 每节点一条；records 回退时单节点失败则缺席（UI 按“查询失败”处理，见 errors）。 */
  byUuid: Record<string, WindowTrafficResult>;
  /**
   * 整批来源：各节点来源一致时取该来源；快照与 live 混用时为 "mixed"，
   * 各节点的真实来源以 byUuid 里每条自己的 source 为准，不要拿整批标签当出处。
   */
  source: "metrics" | "records" | "snapshot" | "mixed";
  /**
   * 查询失败、且没有结果也没有快照兜底的节点 uuid → 失败原因；
   * 调用方据此显示“查询失败”，与“暂无数据”（节点本身无流量）区分。
   */
  errors?: Record<string, string>;
}

async function fetchMetricsWindow(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<Record<string, WindowTrafficResult>> {
  const { series, intervalSeconds } = await getTodayTrafficMetrics(uuids, startMs, endMs, {
    signal,
    timeout: METRIC_TIMEOUT_MS,
  });
  return Object.fromEntries(
    summarizeTodayTrafficMetrics(series, uuids).map((stat) => [
      stat.uuid,
      {
        stat,
        source: "metrics" as const,
        incomplete: metricsCoverageIncomplete(series, stat.uuid, startMs, endMs, intervalSeconds),
      },
    ]),
  );
}

function summarizeRecordsWindow(
  uuid: string,
  records: LoadRecord[],
  startMs: number,
  endMs: number,
): WindowTrafficResult {
  return {
    stat: summarizeTodayTrafficRecords(uuid, records, startMs, endMs),
    source: "records",
    incomplete: recordsCoverageIncomplete(records, startMs, endMs),
  };
}

/**
 * 单节点昨日流量：快照优先——快照日期对得上且该节点在快照里时直接用冻结总量
 * （live 指标只保留约 1 天，到下午会缩水到一半以下，永远回不到阈值）；
 * 快照没有该节点时回落 live（保持现有行为）。
 */
export async function fetchWindowStat(
  uuid: string,
  { startMs, endMs, nowMs }: YesterdayRange,
  signal: AbortSignal,
): Promise<WindowTrafficResult> {
  const resolved = resolveYesterdayFromSnapshot(
    await fetchYesterdaySnapshot(signal),
    [uuid],
    nowMs,
  );
  const snapshotResult = resolved?.byUuid[uuid];
  if (snapshotResult) {
    return snapshotResult;
  }
  return fetchWindowStatLive(uuid, startMs, endMs, signal);
}

// 过去一天流量 metrics 失败时的降级提示：单窗口与批量两处回退分支共用。
function warnPastDayTrafficDegraded(error: unknown): void {
  warnDegradedOnce(
    "past-day-traffic",
    error instanceof MetricApiUnavailableError
      ? "检测到旧版后端，过去一天流量已使用逐节点 records 统计"
      : "过去一天流量 metrics 查询异常，已回退逐节点 records 统计",
  );
}

/**
 * records 接口按“最近 N 小时”取数，不是绝对窗口：范围按窗口起点到现在换算（见 liveFallbackRangeHours），
 * 超出保留期的早段后端早已丢弃，缺口由覆盖判定标成不完整，不静默少算。
 */
async function fetchWindowStatLive(
  uuid: string,
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<WindowTrafficResult> {
  try {
    const result = (await fetchMetricsWindow([uuid], startMs, endMs, signal))[uuid];
    if (!result) {
      throw new Error("missing traffic stat");
    }
    return result;
  } catch (error) {
    rethrowIfAborted(signal, error);
    warnPastDayTrafficDegraded(error);
    const { records } = await getLoadRecords(uuid, liveFallbackRangeHours(startMs), {
      signal,
      timeout: RECORDS_TIMEOUT_MS,
      skipMetricQuery: true,
    });
    return summarizeRecordsWindow(uuid, records, startMs, endMs);
  }
}

/**
 * 批量昨日流量：快照优先——快照里有的节点直接用冻结总量，快照里没有的节点
 * 走现有 live 批量查询合并；快照取不到或日期对不上时整批走 live。
 * live 部分全失败时只要快照给了数据就返回快照部分（有数总比报错强），
 * 失败的节点记进 errors（调用方显示“查询失败”），快照也没有时才抛错。
 * 返回的 source 按节点实际来源标：全快照为 snapshot、全 live 为 live 的来源、
 * 混用为 mixed；每条自己的 source 永远以 byUuid 里那条为准。
 */
export async function fetchYesterdayBatch(
  uuids: string[],
  { startMs, endMs, nowMs }: YesterdayRange,
  signal: AbortSignal,
): Promise<YesterdayTrafficBatchResponse> {
  const resolved = resolveYesterdayFromSnapshot(
    await fetchYesterdaySnapshot(signal),
    uuids,
    nowMs,
  );
  if (!resolved) {
    return fetchYesterdayBatchLive(uuids, startMs, endMs, signal);
  }
  if (resolved.missing.length === 0) {
    return { byUuid: resolved.byUuid, source: "snapshot" };
  }
  try {
    const live = await fetchYesterdayBatchLive(resolved.missing, startMs, endMs, signal);
    const byUuid = { ...resolved.byUuid, ...live.byUuid };
    return { byUuid, source: batchSource(byUuid), errors: live.errors };
  } catch (error) {
    rethrowIfAborted(signal, error);
    if (Object.keys(resolved.byUuid).length > 0) {
      // live 全失败：快照部分照常返回，失败的节点留错误标记，不要静默丢弃。
      const errors: Record<string, string> = {};
      for (const uuid of resolved.missing) {
        errors[uuid] = errorMessage(error);
      }
      return { byUuid: resolved.byUuid, source: "snapshot", errors };
    }
    throw error;
  }
}

/** 整批来源：各节点来源一致取该来源，否则 mixed。 */
function batchSource(
  byUuid: Record<string, WindowTrafficResult>,
): YesterdayTrafficBatchResponse["source"] {
  const sources = new Set(Object.values(byUuid).map((result) => result.source));
  if (sources.size === 1) {
    return [...sources][0];
  }
  return "mixed";
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : "查询失败";
}

/** 逐节点 records 回退：单节点失败记进 errors，调用方按“查询失败”展示，全部失败才抛错。 */
async function fetchRecordsBatch(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<YesterdayTrafficBatchResponse> {
  const settled = await fetchBatchedLoadRecords(uuids, liveFallbackRangeHours(startMs), {
    signal,
    timeout: RECORDS_TIMEOUT_MS,
    onBatchSettled: () => signal.throwIfAborted(),
  });
  const byUuid: Record<string, WindowTrafficResult> = {};
  const errors: Record<string, string> = {};
  for (const { uuid, result } of settled) {
    if (result.status === "fulfilled") {
      byUuid[uuid] = summarizeRecordsWindow(uuid, result.value.records, startMs, endMs);
    } else {
      errors[uuid] = errorMessage(result.reason);
    }
  }
  const failures = settled.filter(({ result }) => result.status === "rejected");
  if (failures.length > 0 && failures.length === uuids.length) {
    const [{ result }] = failures;
    throw result.status === "rejected" && result.reason instanceof Error
      ? result.reason
      : new Error("yesterday traffic fallback failed for all nodes");
  }
  return { byUuid, source: "records", ...(failures.length > 0 ? { errors } : {}) };
}

async function fetchYesterdayBatchLive(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<YesterdayTrafficBatchResponse> {
  try {
    return { byUuid: await fetchMetricsWindow(uuids, startMs, endMs, signal), source: "metrics" };
  } catch (error) {
    rethrowIfAborted(signal, error);
    warnPastDayTrafficDegraded(error);
    return fetchRecordsBatch(uuids, startMs, endMs, signal);
  }
}

// 某天的同时段查询成功返回、但没有一个节点覆盖达标：说明后端没保留昨日这段逐点数据
// （Komari 默认只留约 1 天），当天不再重复请求，直接按进度折算。按昨日 0 点记，跨天自动失效。
export const samePeriodUnavailableDays = new Set<number>();

// 刚过 0 点的窗口本来就不给对比，且只有几个桶、缺一个就判覆盖不足：
// 这时查询会把当天误记成“不可用”，所以窗口够长才查。
export function isSamePeriodWindowUsable(startMs: number, endMs: number): boolean {
  return endMs - startMs >= MIN_COMPARE_ELAPSED_MS;
}

export interface YesterdaySamePeriodResponse {
  byUuid: Record<string, WindowTrafficResult>;
  startMs: number;
  endMs: number;
}

/**
 * 批量拉昨日同时段（只走 metrics，不回退 records：records 按“最近 N 小时”取数，
 * 保留期内本来就够不到昨日 00:00）。查询失败返回空结果，调用方按进度折算，不报错打扰用户。
 */
export async function fetchYesterdaySamePeriodBatch(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<YesterdaySamePeriodResponse> {
  const empty = { byUuid: {}, startMs, endMs };
  if (uuids.length === 0 || !isSamePeriodWindowUsable(startMs, endMs)) {
    return empty;
  }
  try {
    const byUuid = await fetchMetricsWindow(uuids, startMs, endMs, signal);
    const anyComplete = Object.values(byUuid).some(
      ({ stat, incomplete }) => !incomplete && stat.hasSamples,
    );
    if (!anyComplete) {
      samePeriodUnavailableDays.add(startMs);
    }
    return { byUuid, startMs, endMs };
  } catch (error) {
    rethrowIfAborted(signal, error);
    return empty;
  }
}
