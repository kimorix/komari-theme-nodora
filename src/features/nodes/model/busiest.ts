import { z } from "zod";

/**
 * 实时最忙:按上下行之和降序取在线节点 Top N。
 * 只统计 online === true 的节点(online 为 null 表示状态未知,不算在线);
 * 之和相同时按 uuid 排序,保证同一批数据的名次稳定。
 */

/** 最忙榜默认取前 3 名（selectBusiestNodes 与 applyBusiestHysteresis 的默认 limit）。 */
const DEFAULT_BUSIEST_LIMIT = 3;

/** 最忙榜节点的身份 + 实时上下行速率;候选与入榜条目共用。 */
interface BusiestNodeRates {
  uuid: string;
  netUp: number;
  netDown: number;
}

interface BusiestCandidate extends BusiestNodeRates {
  online: boolean | null;
}

interface BusiestEntry extends BusiestNodeRates {
  total: number;
  rank: number;
}

export function selectBusiestNodes(
  nodes: ReadonlyArray<BusiestCandidate>,
  limit = DEFAULT_BUSIEST_LIMIT,
): BusiestEntry[] {
  return nodes
    .filter((node) => node.online === true)
    .map((node) => ({
      uuid: node.uuid,
      netUp: node.netUp,
      netDown: node.netDown,
      total: node.netUp + node.netDown,
    }))
    .sort((a, b) => b.total - a.total || a.uuid.localeCompare(b.uuid))
    .slice(0, limit)
    .map((node, index) => ({ ...node, rank: index + 1 }));
}

/**
 * 榜单防抖:名次按秒重算会闪,显示层只认"稳定下来"的榜。
 * - 均值由调用方先算好(每节点最近 BUSIEST_SAMPLE_WINDOW 个采样取均值)再传进来;
 * - 滞回门:进榜须比被挤者高 BUSIEST_HYSTERESIS_RATIO,出榜同理,小抖动换不了榜,
 *   真正的大变化立刻进候选(再经下面 3 拍确认才显示);
 * - 候选榜和当前显示一致就不更新(返回原 state,调用方 setState 直接 bail out);
 * - 候选榜变了也不立刻换:同一候选连续稳定 BUSIEST_CONFIRM_TICKS 拍才换榜,
 *   3 秒都不到的 burst 永远换不了榜;
 * - 例外:离线立即下榜,不等确认;首次上榜直接显示,不等确认。
 */
export const BUSIEST_SAMPLE_WINDOW = 3;
const BUSIEST_CONFIRM_TICKS = 3;
const BUSIEST_HYSTERESIS_RATIO = 0.2;

export interface StableBusiestState {
  displayed: string[];
  pending: { uuids: string[]; ticks: number } | null;
}

interface BusiestRankedNode {
  uuid: string;
  mean: number;
}

export function sameUuidOrder(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  return a.length === b.length && a.every((uuid, index) => uuid === b[index]);
}

/**
 * 滞回门:以当前显示榜为基准,按均值排出来的 plain 榜不能直接上。
 * 被挤者(显示中但不在 plain 里)与进入者(plain 里但未显示)按均值配对:
 * 最弱的被挤者对最强的进入者,进入者均值须超过被挤者均值 (1 + ratio) 才换榜,
 * 否则被挤者留下、进入者拦住;显示未满时多出来的进入者直接放行。
 * 结果按均值重排,名次仍是当前均值顺序,只是集合稳住了。
 */
export function applyBusiestHysteresis(
  displayed: ReadonlyArray<string>,
  ranked: ReadonlyArray<BusiestRankedNode>,
  limit = DEFAULT_BUSIEST_LIMIT,
  ratio: number = BUSIEST_HYSTERESIS_RATIO,
): string[] {
  const plain = ranked.slice(0, limit);
  if (displayed.length === 0) {
    return plain.map((node) => node.uuid);
  }
  const meanByUuid = new Map(ranked.map((node) => [node.uuid, node.mean]));
  const shown = displayed.filter((uuid) => meanByUuid.has(uuid));
  const plainUuids = new Set(plain.map((node) => node.uuid));
  // 被挤者按均值升序(最弱的先被挤),进入者已是均值降序(最强的先挤)。
  const leavers = shown
    .filter((uuid) => !plainUuids.has(uuid))
    .sort((a, b) => (meanByUuid.get(a) ?? 0) - (meanByUuid.get(b) ?? 0));
  const entrants = plain.filter((node) => !shown.includes(node.uuid));
  const blockedEntrants = new Set<string>();
  const keptLeavers = new Set<string>();
  for (let i = 0; i < Math.min(leavers.length, entrants.length); i++) {
    const leaverMean = meanByUuid.get(leavers[i]) ?? 0;
    if (entrants[i].mean > leaverMean * (1 + ratio)) {
      // 换榜:放行,plain 里已有进入者,被挤者自然掉出。
      continue;
    }
    blockedEntrants.add(entrants[i].uuid);
    keptLeavers.add(leavers[i]);
  }
  const result = plain
    .filter((node) => !blockedEntrants.has(node.uuid))
    .map((node) => node.uuid);
  for (const uuid of keptLeavers) {
    result.push(uuid);
  }
  result.sort((a, b) => (meanByUuid.get(b) ?? 0) - (meanByUuid.get(a) ?? 0));
  return result.slice(0, limit);
}

export function updateStableBusiest(
  state: StableBusiestState,
  ranked: ReadonlyArray<BusiestRankedNode>,
  onlineUuids: ReadonlySet<string>,
  confirmTicks: number = BUSIEST_CONFIRM_TICKS,
): StableBusiestState {
  // 离线立即下榜:先把已下线节点从当前显示里拿掉,挂起的候选也作废。
  const displayed = state.displayed.filter((uuid) => onlineUuids.has(uuid));
  const droppedOffline = displayed.length !== state.displayed.length;
  // 候选先过滞回门(只认当前在线的;等确认的 3 秒里下线的节点不能再上榜)。
  const liveCandidate = applyBusiestHysteresis(displayed, ranked);
  // 首次上榜直接显示,不等确认(否则弹窗打开后前 3 秒是空的)。
  if (displayed.length === 0) {
    if (liveCandidate.length === 0) {
      return droppedOffline || state.pending !== null ? { displayed, pending: null } : state;
    }
    return { displayed: [...liveCandidate], pending: null };
  }
  // 对比:和当前显示一致就不更新,挂起的候选也清掉。
  if (sameUuidOrder(liveCandidate, displayed)) {
    if (!droppedOffline && state.pending === null) {
      return state;
    }
    return { displayed, pending: null };
  }
  const pending = droppedOffline ? null : state.pending;
  // 防抖:同一候选连续稳定 confirmTicks 拍才换榜。
  if (pending !== null && sameUuidOrder(liveCandidate, pending.uuids)) {
    const ticks = pending.ticks + 1;
    if (ticks >= confirmTicks) {
      return { displayed: [...liveCandidate], pending: null };
    }
    return { displayed, pending: { uuids: pending.uuids, ticks } };
  }
  return { displayed, pending: { uuids: [...liveCandidate], ticks: 1 } };
}

/**
 * 地点按 uuid 缓存:节点掉出前 3 再回来时,上次的地址立刻显示,不用等请求。
 * /busiest 响应没有每节点时间戳,前端只认收到后 150 秒内的数据
 * (每 60 秒刷新一次,容两次失败加余量),超了视为过期、不再展示。
 * 缓存只作为“请求失败时”的兜底,过期数据不继续展示。
 */
export interface BusiestLocationCacheEntry {
  labels: string[];
  fetchedAt: number;
}

/** 地点数据的前端新鲜度窗口:收到 /busiest 响应后 150 秒内有效,超了视为过期。 */
const BUSIEST_LOCATION_FRESH_MS = 150_000;

export interface BusiestLocationEntry {
  labels: string[];
  fetchedAt: number;
  /** 本轮刚拿到的数据；false = 缓存顶上的旧数据（展示时要标新鲜度）。 */
  fresh: boolean;
}

const BusiestPayloadSchema = z.looseObject({
  nodes: z.record(z.string(), z.array(z.string())).default({}),
  // 旧版汇总服务没有这个字段
  failed: z.array(z.string()).default([]),
});

export interface BusiestPayload {
  /** uuid → 地点标签（最多 2 个），没有标签的节点不出现。 */
  nodes: Record<string, string[]>;
  /** 服务端查询失败的节点；不在这里又没有标签的，是查到了但近 5 分钟无数据。 */
  failed: string[];
}

/** 校验并清洗 /busiest 响应；结构不对返回 null。 */
export function parseBusiestPayload(payload: unknown): BusiestPayload | null {
  const parsed = BusiestPayloadSchema.safeParse(payload);
  if (!parsed.success) {
    return null;
  }
  const nodes: Record<string, string[]> = {};
  for (const [uuid, labels] of Object.entries(parsed.data.nodes)) {
    const cleaned = labels.map((label) => label.trim()).filter(Boolean).slice(0, 2);
    if (cleaned.length > 0) {
      nodes[uuid] = cleaned;
    }
  }
  return { nodes, failed: parsed.data.failed };
}

/** 旧数据的新鲜度文案，如“刚刚”“3 分钟前”。 */
export function formatBusiestLocationAge(fetchedAt: number, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.floor((now - fetchedAt) / 1000));
  if (seconds < 60) {
    return "刚刚";
  }
  return `${Math.floor(seconds / 60)} 分钟前`;
}

/**
 * 带新鲜度的合并：新数据优先；没有新数据时用 150 秒内的缓存顶上，
 * 但标 fresh:false、带上 fetchedAt，调用方展示旧数据时必须注明它是哪时的
 * （失败与“无数据”不可混淆）；超过 150 秒的缓存不再顶上。
 * 新数据也要看收到时间：占位数据（上一轮的旧响应）配的是旧 fetchedAt，超 150 秒
 * 同样过期，不让旧标签借着“新响应”的名义继续展示。
 */
export function mergeBusiestLocationsWithMeta(
  fresh: Readonly<Record<string, string[]>>,
  cache: ReadonlyMap<string, BusiestLocationCacheEntry>,
  uuids: ReadonlyArray<string>,
  now: number = Date.now(),
): Record<string, BusiestLocationEntry> {
  const out: Record<string, BusiestLocationEntry> = {};
  for (const uuid of uuids) {
    const cached = cache.get(uuid);
    const labels = fresh[uuid];
    if (labels && labels.length > 0) {
      // 有新响应：以缓存里的收到时间为准（hook 在请求成功时写 fetchedAt）；
      // 占位数据配的是旧 fetchedAt，超 150 秒同样过期；没有缓存条目时视为刚收到。
      if (!cached || now - cached.fetchedAt <= BUSIEST_LOCATION_FRESH_MS) {
        out[uuid] = {
          labels,
          fetchedAt: cached?.fetchedAt ?? now,
          fresh: true,
        };
        continue;
      }
      // 新响应已过期：不再展示，往下也不会用同样过期的缓存顶上。
      continue;
    }
    if (cached && now - cached.fetchedAt <= BUSIEST_LOCATION_FRESH_MS) {
      out[uuid] = { labels: cached.labels, fetchedAt: cached.fetchedAt, fresh: false };
    }
  }
  return out;
}

export function sameBusiestLocationMap(
  a: Readonly<Record<string, string[]>>,
  b: Readonly<Record<string, string[]>>,
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every(
    (uuid) =>
      uuid in b &&
      a[uuid].length === b[uuid].length &&
      a[uuid].every((label, index) => label === b[uuid][index]),
  );
}

export function sameBusiestLocationEntryMap(
  a: Readonly<Record<string, BusiestLocationEntry>>,
  b: Readonly<Record<string, BusiestLocationEntry>>,
): boolean {
  const keysA = Object.keys(a);
  const keysB = Object.keys(b);
  if (keysA.length !== keysB.length) {
    return false;
  }
  return keysA.every(
    (uuid) =>
      uuid in b &&
      a[uuid].fetchedAt === b[uuid].fetchedAt &&
      a[uuid].fresh === b[uuid].fresh &&
      a[uuid].labels.length === b[uuid].labels.length &&
      a[uuid].labels.every((label, index) => label === b[uuid].labels[index]),
  );
}

/**
 * 汇总服务地址按协议分流:面板走 HTTPS 时,浏览器不允许 HTTPS 页面请求 HTTP
 * 接口(mixed content),地点请求必须走同源路径,由面板前的反代转到汇总服务;
 * 面板仍是 HTTP 时(直接用 IP 打开)继续走原来的 :29349 直连。域名一律不写死,
 * 用 window.location 的协议与主机名。
 * IPv6 字面量主机名必须加方括号,否则拼出来的是非法 URL
 * (http://[2001:db8::1]:29349/busiest),经 IPv6 打开面板时请求恒失败。
 */
export function resolveBusiestEndpoint(protocol: string, hostname: string): string {
  if (protocol === "https:") {
    return "/busiest";
  }
  const host =
    hostname.includes(":") && !hostname.startsWith("[") ? `[${hostname}]` : hostname;
  return `${protocol}//${host}:29349/busiest`;
}
