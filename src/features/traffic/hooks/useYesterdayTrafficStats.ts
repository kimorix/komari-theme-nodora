import { useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useMinuteClock } from "@/hooks/useClock";
import { fetchBatchedLoadRecords } from "./loadRecordsBatch";
import { fetchWithTimeout, rethrowIfAborted, waitForSharedRequest } from "@/utils/abort";
import {
  getLoadRecords,
  getTodayTrafficMetrics,
  MetricApiUnavailableError,
  warnDegradedOnce,
} from "@/services/api";
import { HOUR_MS } from "@/utils/time";
import {
  parseYesterdayTopSnapshot,
  snapshotMatchesYesterday,
  type YesterdayTopSnapshot,
} from "@/features/traffic/model/yesterdayTopSnapshot";
import {
  TRAFFIC_DOWN_METRIC,
  TRAFFIC_UP_METRIC,
  localDayStartMs,
  recordTimeMs,
  summarizeTodayTrafficMetrics,
  summarizeTodayTrafficRecords,
  type TodayTrafficStat,
  type TrafficMetricSeries,
} from "@/features/traffic/model/trafficStats";
import type { LoadRecord } from "@/types/komari";
import { MIN_COMPARE_ELAPSED_MS, yesterdaySamePeriodWindow } from "@/features/traffic/model/samePeriodCompare";

const METRIC_TIMEOUT_MS = 6_000;
const RECORDS_TIMEOUT_MS = 8_000;
// 昨日流量覆盖判定（用户定）：实际采样桶数 / 应有桶数低于 95% 即视为不完整，
// 大于等于 95% 正常显示数字与对比。Ping 图等其他地方的 98% 口径不动。
const COVERAGE_THRESHOLD = 0.95;
// 采样间隔缺省值（秒）：快照无逐点间隔、metrics 无 intervalSeconds 时都按 5 分钟一桶估算。
const DEFAULT_INTERVAL_SECONDS = 300;
// 昨日窗口已经结束，数值基本不再变化：批量结果缓存更久，只做低频复查（应对午夜后后端补写）。
const YESTERDAY_BATCH_STALE_MS = 5 * 60_000;
const YESTERDAY_BATCH_REFRESH_MS = 15 * 60_000;
const YESTERDAY_BATCH_KEY = "yesterday-batch";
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

// 批量昨日查询共用缓存策略：两路 useQuery 同 stale/复查节奏，失败只重试 1 次。
const YESTERDAY_BATCH_QUERY_OPTIONS = {
  staleTime: YESTERDAY_BATCH_STALE_MS,
  refetchInterval: YESTERDAY_BATCH_REFRESH_MS,
  retry: 1,
} as const;
// 流量查询键首段：今日/昨日查询共用 "traffic-stats" 命名空间。
const TRAFFIC_STATS_KEY_SEGMENT = "traffic-stats" as const;

export interface WindowTrafficResult {
  stat: TodayTrafficStat;
  source: "metrics" | "records" | "snapshot";
  /** 窗口数据是否完整覆盖；false 时 UI 必须标注“数据不完整”，不得按一整天展示。 */
  incomplete: boolean;
}

export interface YesterdayTrafficView {
  stat: TodayTrafficStat | null;
  source: "metrics" | "records" | "snapshot" | undefined;
  isPending: boolean;
  isError: boolean;
  isFetching: boolean;
  dataUpdatedAt: number;
  incomplete: boolean;
  refetch: () => Promise<unknown>;
}

interface YesterdayTrafficBatchResponse {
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

// 昨天窗口 = 昨天本地 0 点 → 今天本地 0 点。昨日 0 点按本地日历算，
// 不用 todayStart - 24h：夏令时切换日的本地日是 23/25 小时，定死 24h 会错位。
export function yesterdayWindow(todayStartMs: number) {
  const prevDay = new Date(todayStartMs - 1);
  prevDay.setHours(0, 0, 0, 0);
  return { startMs: prevDay.getTime(), endMs: todayStartMs };
}

const SNAPSHOT_URL = "/yesterday-top.json";
// 与 useBusiestLocations 同口径的 5 秒超时：挂起时超时 reject，fetchYesterdaySnapshot
// 的 catch 接住后返回 null，调用方回退 live，不再无限 pending。
const SNAPSHOT_TIMEOUT_MS = 5_000;
// 快照文件一天只写两次（23:55/00:10），短时间内重复拉取纯属浪费：同一 URL
// 同时只发一次（多个调用方共享同一份在途请求），成功结果缓存 60 秒。
// 失败/取不到不缓存（下次调用可重试）；这与调用方共用 queryKey 是不同层面的去重，
// 共用 queryKey 的各处调用也会因此受益。
const SNAPSHOT_CACHE_TTL_MS = 60_000;
let snapshotCache: { snapshot: YesterdayTopSnapshot; fetchedAt: number } | null = null;
let snapshotInflight: Promise<YesterdayTopSnapshot | null> | null = null;

/** 测试用：清掉快照的进程内缓存与在途请求（生产代码不调用）。 */
export function resetYesterdaySnapshotCache(): void {
  snapshotCache = null;
  snapshotInflight = null;
}

/**
 * 快照里一个节点的冻结总量转成窗口结果：快照没有峰值与逐点采样，
 * 峰值与采样数置 null（未知），不得用 0 冒充“无峰值”、不得用 coverage×应有
 * 桶数换算冒充真实采样数；不完整按快照 coverage 与昨日流量 95% 阈值判定
 * （快照覆盖率 96–98% 时按 95% 口径算完整）。
 */
export function snapshotWindowResult(
  uuid: string,
  node: YesterdayTopSnapshot["nodes"][number],
): WindowTrafficResult {
  return {
    stat: {
      uuid,
      trafficUp: node.trafficUp,
      trafficDown: node.trafficDown,
      peakUp: null,
      peakUpAt: null,
      peakDown: null,
      peakDownAt: null,
      sampleCount: null,
      hasSamples: node.hasSamples,
    },
    source: "snapshot",
    incomplete: node.coverage < COVERAGE_THRESHOLD,
  };
}

/**
 * 快照能用的条件：快照存在且日期等于服务端时区的昨日（见 snapshotMatchesYesterday：
 * 快照按北京时间冻结，浏览器本地时区与服务端不一致时也不能错过）。满足时返回快照覆盖的节点
 * 结果 + 快照里没有的节点（调用方对这些节点回落 live）；不满足返回 null，
 * 调用方整批回落 live。
 */
export function resolveYesterdayFromSnapshot(
  snapshot: YesterdayTopSnapshot | null,
  uuids: readonly string[],
  endMs: number,
): { byUuid: Record<string, WindowTrafficResult>; missing: string[] } | null {
  if (!snapshot || !snapshotMatchesYesterday(snapshot, endMs)) {
    return null;
  }
  const byUuid: Record<string, WindowTrafficResult> = {};
  const missing: string[] = [];
  for (const uuid of uuids) {
    const node = snapshot.nodes.find((item) => item.uuid === uuid);
    if (node) {
      byUuid[uuid] = snapshotWindowResult(uuid, node);
    }
    else {
      missing.push(uuid);
    }
  }
  return { byUuid, missing };
}

async function readSnapshot(response: Response): Promise<YesterdayTopSnapshot | null> {
  return response.ok ? parseYesterdayTopSnapshot(await response.json()) : null;
}

// 共享请求只用自己的 5 秒超时：绑定首个调用方的 signal 时，它一卸载其他调用方会拿到 null，
// 误回落到不完整的 live 数据并缓存下来。
function requestYesterdaySnapshot(): Promise<YesterdayTopSnapshot | null> {
  snapshotInflight ??= fetchWithTimeout(SNAPSHOT_URL, undefined, SNAPSHOT_TIMEOUT_MS, readSnapshot)
    .then((snapshot) => {
      if (snapshot) {
        snapshotCache = { snapshot, fetchedAt: Date.now() };
      }
      return snapshot;
    })
    .catch(() => null)
    .finally(() => {
      snapshotInflight = null;
    });
  return snapshotInflight;
}

/**
 * 拉昨日的快照文件：取不到、HTTP 失败、格式不对都返回 null，调用方回落 live。
 * 导出供昨日最多轮播 hook（useYesterdayTopSnapshot）共用同一份拉取逻辑，
 * 不再各自独立 fetch；在途去重 + 60 秒成功缓存包在它外面。
 */
export async function fetchYesterdaySnapshot(signal: AbortSignal): Promise<YesterdayTopSnapshot | null> {
  if (snapshotCache && Date.now() - snapshotCache.fetchedAt < SNAPSHOT_CACHE_TTL_MS) {
    return snapshotCache.snapshot;
  }
  return waitForSharedRequest(requestYesterdaySnapshot(), signal);
}

/**
 * 昨日流量覆盖率：up/down 各自按流量 series 自身的桶宽算期望桶数、按桶对齐去重，
 * 覆盖率取两系中较低者。单向全缺时另一向再满也不能把整体顶到 95% 以上
 * （之前两向时间戳并进同一个 Set，下行全缺仍可判完整）。
 * 旧算法用 api 返回的各 series interval 最大值做分母（traffic 2h 大桶与 rate 5min
 * 小桶混用时失真），又把 up/down 时间戳并集后除以该分母——桶边界错位时并集
 * 虚增覆盖率。窗口用实际毫秒数（endMs - startMs），夏令时日按 23/25h，不定死 24h。
 * 任一方向完全没有 series 也按 0 计（不是跳过）：只有单向数据时整体判不完整。
 */
export function metricsCoverageIncomplete(
  series: TrafficMetricSeries[],
  uuid: string,
  startMs: number,
  endMs: number,
  intervalSeconds?: number,
): boolean {
  const windowMs = endMs - startMs;
  if (windowMs <= 0) {
    return true;
  }
  const coverages: number[] = [];
  for (const metricKey of [TRAFFIC_UP_METRIC, TRAFFIC_DOWN_METRIC]) {
    const items = series.filter(
      (item) => item.client === uuid && item.metricKey === metricKey,
    );
    // 该方向完全没有 series：覆盖率为 0（单向全缺判不完整，不跳过）。
    if (items.length === 0) {
      coverages.push(0);
      continue;
    }
    // 优先用流量 series 自身的 interval；缺失时才回落到调用方传的 interval（各 series 最大值）。
    const ownInterval = items
      .map((item) => item.intervalSeconds)
      .find((value) => typeof value === "number" && value > 0);
    const interval = ownInterval ?? intervalSeconds ?? DEFAULT_INTERVAL_SECONDS;
    if (interval <= 0) {
      coverages.push(0);
      continue;
    }
    const intervalMs = interval * 1000;
    const expected = Math.max(1, Math.round(windowMs / intervalMs));
    const buckets = new Set<number>();
    for (const item of items) {
      for (const point of item.points) {
        if (point.count <= 0 || point.value == null || !Number.isFinite(point.value)) {
          continue;
        }
        const timeMs = Date.parse(point.time);
        if (!Number.isFinite(timeMs)) {
          continue;
        }
        const bucket = Math.floor((timeMs - startMs) / intervalMs);
        if (bucket >= 0 && bucket < expected) {
          buckets.add(bucket);
        }
      }
    }
    coverages.push(buckets.size / expected);
  }
  return Math.min(...coverages) < COVERAGE_THRESHOLD;
}

/** 5 分钟采样桶：records 是一天约 288 个桶的累计 counter 序列。 */
const RECORDS_BUCKET_MS = 300 * 1000;

/**
 * records 口径的覆盖判定：头部、尾部、中段都查，空记录判不完整。
 * - records 为空：数据缺失，不是“完整零流量”；
 * - 最早一条晚于起点 + 1h：头部缺失（例如被 maxCount 截断）；
 * - 最晚一条早于终点 - 1h：尾部缺失；
 * - 任意相邻两条间隔超过 1h：中段断点；
 * - 去重后的 5 分钟桶数 / 应有桶数低于 95%：整体覆盖不足。
 */
export function recordsCoverageIncomplete(records: LoadRecord[], startMs: number, endMs: number): boolean {
  if (records.length === 0) {
    return true;
  }
  const times: number[] = [];
  for (const record of records) {
    const timeMs = recordTimeMs(record);
    if (Number.isFinite(timeMs)) {
      times.push(timeMs);
    }
  }
  if (times.length === 0) {
    return true;
  }
  times.sort((a, b) => a - b);
  if (times[0] > startMs + HOUR_MS) {
    return true;
  }
  if (times[times.length - 1] < endMs - HOUR_MS) {
    return true;
  }
  for (let index = 1; index < times.length; index += 1) {
    if (times[index] - times[index - 1] > HOUR_MS) {
      return true;
    }
  }
  const buckets = new Set(times.map((timeMs) => Math.floor(timeMs / RECORDS_BUCKET_MS)));
  const expected = Math.max(1, Math.round((endMs - startMs) / RECORDS_BUCKET_MS));
  return buckets.size / expected < COVERAGE_THRESHOLD;
}

/**
 * 单节点昨日流量：快照优先——快照日期对得上且该节点在快照里时直接用冻结总量
 * （live 指标只保留约 1 天，到下午会缩水到一半以下，永远回不到阈值）；
 * 快照没有该节点时回落 live（保持现有行为）。
 */
async function fetchWindowStat(
  uuid: string,
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<WindowTrafficResult> {
  const resolved = resolveYesterdayFromSnapshot(
    await fetchYesterdaySnapshot(signal),
    [uuid],
    endMs,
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

async function fetchWindowStatLive(
  uuid: string,
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<WindowTrafficResult> {
  try {
    const data = await getTodayTrafficMetrics([uuid], startMs, endMs, {
      signal,
      timeout: METRIC_TIMEOUT_MS,
    });
    const stat = summarizeTodayTrafficMetrics(data.series, [uuid])[0];
    if (!stat) {
      throw new Error("missing traffic stat");
    }
    return {
      stat,
      source: "metrics",
      incomplete: metricsCoverageIncomplete(data.series, uuid, startMs, endMs, data.intervalSeconds),
    };
  } catch (error) {
    rethrowIfAborted(signal, error);
    warnPastDayTrafficDegraded(error);
    // records 接口按“最近 N 小时”取数（见 api.ts 的 createRequestRange），不是绝对窗口：
    // 这里按窗口起点到现在的距离 + 1 小时基线换算，覆盖午夜前至少一个采样点做基线
    // （getTodayTrafficRecordRangeHours 注释的原则），再由 summarize 按窗口过滤。
    // 直接复用该 helper 的窗口长度算法只会取 25 小时，盖不住昨天 0 点之前的数据。
    // 范围钳制到后端保留期（liveFallbackRangeHours）：超出的早段后端早已丢弃，
    // 剩下的缺口由 recordsCoverageIncomplete 标不完整，不静默少算。
    const rangeHours = liveFallbackRangeHours(startMs);
    const data = await getLoadRecords(uuid, rangeHours, {
      signal,
      timeout: RECORDS_TIMEOUT_MS,
      skipMetricQuery: true,
    });
    return {
      stat: summarizeTodayTrafficRecords(uuid, data.records, startMs, endMs),
      source: "records",
      incomplete: recordsCoverageIncomplete(data.records, startMs, endMs),
    };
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
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<YesterdayTrafficBatchResponse> {
  const resolved = resolveYesterdayFromSnapshot(
    await fetchYesterdaySnapshot(signal),
    uuids,
    endMs,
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

async function fetchYesterdayBatchLive(
  uuids: string[],
  startMs: number,
  endMs: number,
  signal: AbortSignal,
): Promise<YesterdayTrafficBatchResponse> {
  try {
    const data = await getTodayTrafficMetrics(uuids, startMs, endMs, {
      signal,
      timeout: METRIC_TIMEOUT_MS,
    });
    const stats = summarizeTodayTrafficMetrics(data.series, uuids);
    const byUuid: Record<string, WindowTrafficResult> = {};
    for (const stat of stats) {
      byUuid[stat.uuid] = {
        stat,
        source: "metrics",
        incomplete: metricsCoverageIncomplete(
          data.series,
          stat.uuid,
          startMs,
          endMs,
          data.intervalSeconds,
        ),
      };
    }
    return { byUuid, source: "metrics" };
  } catch (error) {
    rethrowIfAborted(signal, error);
    warnPastDayTrafficDegraded(error);
    // 与 fetchWindowStat 的 records 窗口换算一致（records 按“最近 N 小时”取数），
    // 范围同样钳制到后端保留期（liveFallbackRangeHours）。
    const rangeHours = liveFallbackRangeHours(startMs);
    const byUuid: Record<string, WindowTrafficResult> = {};
    const errors: Record<string, string> = {};
    let failures = 0;
    let firstFailure: unknown = null;
    const batched = await fetchBatchedLoadRecords(uuids, rangeHours, {
      signal,
      timeout: RECORDS_TIMEOUT_MS,
      onBatchSettled: () => {
        rethrowIfAborted(signal, error);
      },
    });
    batched.forEach(({ uuid, result }) => {
      if (result.status === "rejected") {
        // 失败节点留错误标记占位，不要直接丢弃：调用方按“查询失败”展示，
        // 与“节点无流量”区分；整批仍按部分成功返回。
        failures += 1;
        firstFailure ??= result.reason;
        errors[uuid] = errorMessage(result.reason);
        return;
      }
      byUuid[uuid] = {
        stat: summarizeTodayTrafficRecords(uuid, result.value.records, startMs, endMs),
        source: "records",
        incomplete: recordsCoverageIncomplete(result.value.records, startMs, endMs),
      };
    });
    if (failures > 0 && failures === uuids.length) {
      throw firstFailure instanceof Error
        ? firstFailure
        : new Error("yesterday traffic fallback failed for all nodes");
    }
    return { byUuid, source: "records", ...(failures > 0 ? { errors } : {}) };
  }
}

/**
 * 多节点昨日流量：一次 metrics 批量查询（与今日同口径），旧后端回退逐节点 records（并发 8）。
 * 按“昨日 0 点 + 节点集合”缓存；单节点 useNodeYesterdayTraffic 会先从这里取已有结果。
 */
export function useYesterdayTrafficStats(uuids: readonly string[], enabled = true) {
  const now = useMinuteClock();
  const { startMs, endMs } = yesterdayWindow(localDayStartMs(now));
  const stableUuids = [...new Set(uuids)].sort();
  const signature = stableUuids.join(",");
  return useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, YESTERDAY_BATCH_KEY, startMs, signature],
    queryFn: ({ signal }) => fetchYesterdayBatch(stableUuids, startMs, endMs, signal),
    enabled: enabled && stableUuids.length > 0,
    ...YESTERDAY_BATCH_QUERY_OPTIONS,
  });
}

/** 从任一已缓存的批量昨日查询里找该节点的结果，供单节点查询做 initialData。 */
function findCachedYesterdayTraffic(
  queryClient: QueryClient,
  uuid: string,
  startMs: number,
): { result: WindowTrafficResult; updatedAt: number } | undefined {
  const entries = queryClient.getQueriesData<YesterdayTrafficBatchResponse>({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, YESTERDAY_BATCH_KEY, startMs],
  });
  for (const [key, data] of entries) {
    const result = data?.byUuid[uuid];
    if (!result) {
      continue;
    }
    return { result, updatedAt: queryClient.getQueryState(key)?.dataUpdatedAt ?? 0 };
  }
  return undefined;
}

/** 弹层打开时才查昨天；窗口按本地 0 点算，与今日同一算法。 */
export function useNodeYesterdayTraffic(uuid: string, enabled: boolean): YesterdayTrafficView {
  const now = useMinuteClock();
  const queryClient = useQueryClient();
  const todayStart = localDayStartMs(now);
  const { startMs, endMs } = yesterdayWindow(todayStart);
  const query = useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, "yesterday", startMs, uuid],
    queryFn: async ({ signal }) => fetchWindowStat(uuid, startMs, endMs, signal),
    // 流量页/列表已批量查过昨日时直接复用，弹层与详情页不再单独发请求（仍按 staleTime 复查）。
    initialData: () => findCachedYesterdayTraffic(queryClient, uuid, startMs)?.result,
    initialDataUpdatedAt: () => findCachedYesterdayTraffic(queryClient, uuid, startMs)?.updatedAt,
    enabled: enabled && uuid.length > 0,
    // 昨日窗口已结束：低频复查即可，聚焦时也只在过期后才重查。
    ...YESTERDAY_BATCH_QUERY_OPTIONS,
  });
  return {
    stat: query.data?.stat ?? null,
    source: query.data?.source,
    isPending: query.isPending,
    isError: query.isError,
    isFetching: query.isFetching,
    dataUpdatedAt: query.dataUpdatedAt,
    incomplete: query.data?.incomplete ?? false,
    refetch: query.refetch,
  };
}

// ── 昨日同时段（流量详情页“较昨日”口径）──
// 窗口终点按 5 分钟对齐（与采样桶同粒度），同一个 5 分钟内复用结果，不每分钟重查。
const SAME_PERIOD_STEP_MS = 5 * 60_000;
const SAME_PERIOD_KEY = "yesterday-same-period";
// 某天的同时段查询成功返回、但没有一个节点覆盖达标：说明后端没保留昨日这段逐点数据
// （Komari 默认只留约 1 天），当天不再重复请求，直接按进度折算。按昨日 0 点记，跨天自动失效。
const samePeriodUnavailableDays = new Set<number>();

// 刚过 0 点的窗口本来就不给对比，且只有几个桶、缺一个就判覆盖不足：
// 这时查询会把当天误记成“不可用”，所以窗口够长才查。
function isSamePeriodWindowUsable(startMs: number, endMs: number): boolean {
  return endMs - startMs >= MIN_COMPARE_ELAPSED_MS;
}

export interface YesterdaySamePeriodResponse {
  byUuid: Record<string, WindowTrafficResult>;
  startMs: number;
  endMs: number;
}

/** 测试用：清掉“当天同时段不可用”的记忆（生产代码不调用）。 */
export function resetSamePeriodAvailability(): void {
  samePeriodUnavailableDays.clear();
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
    const data = await getTodayTrafficMetrics(uuids, startMs, endMs, {
      signal,
      timeout: METRIC_TIMEOUT_MS,
    });
    const byUuid: Record<string, WindowTrafficResult> = {};
    let anyComplete = false;
    for (const stat of summarizeTodayTrafficMetrics(data.series, uuids)) {
      const incomplete = metricsCoverageIncomplete(data.series, stat.uuid, startMs, endMs, data.intervalSeconds);
      if (!incomplete && stat.hasSamples) {
        anyComplete = true;
      }
      byUuid[stat.uuid] = { stat, source: "metrics", incomplete };
    }
    if (!anyComplete) {
      samePeriodUnavailableDays.add(startMs);
    }
    return { byUuid, startMs, endMs };
  } catch (error) {
    rethrowIfAborted(signal, error);
    return empty;
  }
}

/** 昨日 00:00 → 昨日同一钟点（按 5 分钟对齐）的批量流量；拿不到时 data.byUuid 为空。 */
export function useYesterdaySamePeriodStats(uuids: readonly string[], nowMs: number, enabled = true) {
  const aligned = Math.floor(nowMs / SAME_PERIOD_STEP_MS) * SAME_PERIOD_STEP_MS;
  const { startMs, endMs } = yesterdaySamePeriodWindow(aligned);
  const stableUuids = [...new Set(uuids)].sort();
  const signature = stableUuids.join(",");
  return useQuery({
    queryKey: [TRAFFIC_STATS_KEY_SEGMENT, SAME_PERIOD_KEY, startMs, endMs, signature],
    queryFn: ({ signal }) => fetchYesterdaySamePeriodBatch(stableUuids, startMs, endMs, signal),
    enabled:
      enabled &&
      stableUuids.length > 0 &&
      isSamePeriodWindowUsable(startMs, endMs) &&
      !samePeriodUnavailableDays.has(startMs),
    staleTime: SAME_PERIOD_STEP_MS,
    retry: 0,
    // 换到下一个 5 分钟窗口时先沿用上一份，避免口径在“实测/折算”之间闪一下。
    placeholderData: (previous) => (previous?.startMs === startMs ? previous : undefined),
  });
}
