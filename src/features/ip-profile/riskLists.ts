import { withTimeoutSignal } from "@/utils/abort";
import { IP_PROFILE_TTL_MS, readCached, writeCached } from "./ipProfileCache";
import type { SegmentRiskFlags } from "./ipProfileSegment";
import { decodeRiskList, encodeRiskList } from "./riskListCodec";
import {
  ipv4ToInt,
  parseRiskList,
  riskListContainsValue,
  type RiskListData,
} from "./riskListParser";

// C 段画像的风险维度：Tor 出口 / 恶意 / 攻击来源 / 举报，全部是免费整表，
// 浏览器直接从 GitHub raw 拉取（免 key、Access-Control-Allow-Origin: *），不用后端。
// 任一表拉取失败时该维度按“未知”处理（不显示字母、不计入计数），其余维度照常工作。
export type RiskKind = "tor" | "malicious" | "attacker" | "reported";

interface RiskListSource {
  url: string;
  /** 界面上的数据来源说明 */
  label: string;
}

export const RISK_LIST_SOURCES: Record<RiskKind, RiskListSource> = {
  tor: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/tor_exits.ipset",
    label: "Tor 出口列表",
  },
  malicious: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/firehol_level1.netset",
    label: "FireHOL Level 1 恶意名单",
  },
  attacker: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/blocklist_de.ipset",
    label: "Blocklist.de 攻击名单",
  },
  reported: {
    url: "https://raw.githubusercontent.com/firehol/blocklist-ipsets/master/abuseipdb_30d.ipset",
    label: "AbuseIPDB 30 天举报名单",
  },
};

export interface RiskLists {
  tor: RiskListData | null;
  malicious: RiskListData | null;
  attacker: RiskListData | null;
  reported: RiskListData | null;
}

/**
 * 读表入参：loadRiskLists 返回的完整 RiskLists（字段可为 null）与按维度缓存的
 * memoryLists（Partial，字段可缺失）都接受；两处调用方只按“有表 / 无表”判真假。
 */
type RiskListsInput = Partial<Record<RiskKind, RiskListData | null>>;

export const RISK_KINDS: RiskKind[] = ["tor", "malicious", "attacker", "reported"];
const RISK_LIST_TIMEOUT_MS = 9_000;
const RISK_LIST_CACHE_PREFIX = "komaritheme:risk-list:v1:";
/** 紧凑缓存（v2）：解析后的结构以二进制 base64 存，命中时直接解码成 Set/CIDR，不再逐行解析原文。 */
const RISK_LIST_COMPACT_CACHE_PREFIX = "komaritheme:risk-list:v2:";

function cacheKey(kind: RiskKind) {
  return `${RISK_LIST_CACHE_PREFIX}${kind}`;
}

export function riskListCompactCacheKey(kind: RiskKind) {
  return `${RISK_LIST_COMPACT_CACHE_PREFIX}${kind}`;
}

/**
 * 拉一张风险表全文。signal 由外层总超时（含解析）控制，这里不再套一层 fetchWithTimeout；
 * abort 后连 body 读取一起取消。
 */
async function fetchRiskListText(kind: RiskKind, signal?: AbortSignal): Promise<string | null> {
  try {
    const response = await fetch(RISK_LIST_SOURCES[kind].url, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      headers: { Accept: "text/plain" },
      signal,
    });
    if (!response.ok) {
      return null;
    }
    return await response.text();
  } catch {
    return null;
  }
}

function removeCached(key: string) {
  try {
    window.localStorage.removeItem(key);
  } catch {
    // 存储不可用：留着也只是下次再解码失败一次
  }
}

/** 旧版 v1 键里的 JSON 紧凑串不是名单原文：逐行解析只会得到空表并写回 v2，必须跳过。 */
const LEGACY_JSON_MARK = '{"v":1';

/** 旧版 v1 原文缓存：解析一次后升级成紧凑格式。 */
function readLegacyRiskList(kind: RiskKind): RiskListData | null {
  const text = readCached<unknown>(cacheKey(kind));
  if (typeof text !== "string" || text.startsWith(LEGACY_JSON_MARK)) {
    return null;
  }
  const data = parseRiskList(text);
  writeCached(riskListCompactCacheKey(kind), encodeRiskList(data));
  return data;
}

/** localStorage 24 小时缓存；损坏则删掉，由调用方重新拉取。 */
function readStoredRiskList(kind: RiskKind): RiskListData | null {
  const key = riskListCompactCacheKey(kind);
  const compact = readCached<unknown>(key);
  if (compact != null) {
    const decoded = decodeRiskList(compact);
    if (decoded) {
      return decoded;
    }
    removeCached(key);
  }
  return readLegacyRiskList(kind);
}

/**
 * 9 秒总超时覆盖整个加载过程（fetch + body 传输 + 解析）：超时后 abort，
 * 进行中的 response.text() 会随之拒绝，不会让慢体传输无限拖下去。
 * 中途 abort（卸载/换段）不写缓存，调用方重试时重新拉。
 */
async function downloadRiskList(kind: RiskKind, signal?: AbortSignal): Promise<RiskListData | null> {
  try {
    return await withTimeoutSignal(
      async (totalSignal) => {
        const text = await fetchRiskListText(kind, totalSignal);
        if (text == null || totalSignal.aborted) {
          return null;
        }
        const data = parseRiskList(text);
        writeCached(riskListCompactCacheKey(kind), encodeRiskList(data));
        return data;
      },
      RISK_LIST_TIMEOUT_MS,
      signal,
    );
  } catch {
    // 超时或被取消：该维度按“未知”处理
    return null;
  }
}

async function loadOneRiskList(kind: RiskKind, signal?: AbortSignal): Promise<RiskListData | null> {
  return readStoredRiskList(kind) ?? (await downloadRiskList(kind, signal));
}

// 内存里也留一份：同一页内多次打开画像不再重复读缓存、拉网络。
// 按维度分别记：成功的维度进内存缓存 24 小时，失败的维度不进，
// 下次打开只重拉失败的维度，不用等 24 小时或刷新页面。
let memoryLists: Partial<Record<RiskKind, RiskListData>> = {};
let memoryFetchedAt: Partial<Record<RiskKind, number>> = {};
const inflight = new Map<RiskKind, Promise<RiskListData | null>>();

type RiskListProgress = (kind: RiskKind, data: RiskListData | null) => void;

/** 同一维度的并发加载合并成一次；发起方取消后立即让位，不让后来者等到一个已取消的结果。 */
function startLoading(kind: RiskKind, signal?: AbortSignal): Promise<RiskListData | null> {
  const task = loadOneRiskList(kind, signal).then((data) => {
    if (data != null && !signal?.aborted) {
      memoryLists[kind] = data;
      memoryFetchedAt[kind] = Date.now();
    }
    return data;
  });
  const release = () => {
    if (inflight.get(kind) === task) {
      inflight.delete(kind);
    }
  };
  inflight.set(kind, task);
  signal?.addEventListener("abort", release, { once: true });
  void task.then(release, release);
  return task;
}

function readMemoryList(kind: RiskKind): RiskListData | null {
  const isFresh = Date.now() - (memoryFetchedAt[kind] ?? 0) < IP_PROFILE_TTL_MS;
  return isFresh ? (memoryLists[kind] ?? null) : null;
}

/**
 * 四张表各自独立加载、每完成一张就调一次 onProgress（逐维度渐进呈现，不等最慢的表）。
 * 同一页内成功的维度 24 小时只拉一次，失败的维度不进内存缓存，下次调用只重拉失败的维度。
 * 卸载/换段 abort 后，在途的下载与解析取消，不写入共享内存缓存与 localStorage。
 */
export async function loadRiskLists(
  signal?: AbortSignal,
  onProgress?: RiskListProgress,
): Promise<RiskLists> {
  const entries = await Promise.all(
    RISK_KINDS.map(async (kind) => {
      const data =
        readMemoryList(kind) ?? (await (inflight.get(kind) ?? startLoading(kind, signal)));
      if (!signal?.aborted) {
        onProgress?.(kind, data);
      }
      return [kind, data] as const;
    }),
  );
  return Object.fromEntries(entries) as unknown as RiskLists;
}

/** 四个维度各拉到没有：true 表示该维度的表已就绪，false 表示未知（不显示字母、不计入计数）。 */
export function riskListsAvailable(lists: RiskLists | null): Record<RiskKind, boolean> {
  return {
    tor: lists?.tor != null,
    malicious: lists?.malicious != null,
    attacker: lists?.attacker != null,
    reported: lists?.reported != null,
  };
}

/**
 * 批量查一段：一次返回每个 IP 四个维度的命中情况；lists 不传时读内存缓存。
 * 每个 IP 只解析一次整数（ipv4ToInt），四张表共用该值，不再每表重复解析 4 次。
 */
export function lookupSegmentRisks(
  ips: readonly string[],
  lists: RiskListsInput | null = memoryLists,
): SegmentRiskFlags[] {
  return ips.map((ip) => {
    const value = ipv4ToInt(ip);
    const isListed = (kind: RiskKind) => {
      const list = lists?.[kind];
      return value != null && list != null && riskListContainsValue(list, value);
    };
    return {
      tor: isListed("tor"),
      malicious: isListed("malicious"),
      attacker: isListed("attacker"),
      reported: isListed("reported"),
    };
  });
}

/** 仅供测试：清掉内存缓存与进行中的请求，让下一次 loadRiskLists 重新拉取。 */
export function resetRiskListsCache() {
  memoryLists = {};
  memoryFetchedAt = {};
  inflight.clear();
}
