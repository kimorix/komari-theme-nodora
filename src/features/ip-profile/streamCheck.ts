import { z } from "zod";
import { HOUR_MS } from "@/utils/time";

/**
 * 流媒体解锁：结果必须由节点自己测（浏览器测到的是访客 IP），数据通道是
 * scripts/stream-check.sh 在节点上用 curl 检测 → GitHub Actions 每 6 小时用 scripts/stream-sync.sh
 * 经 Komari 远程执行下发并收回（首选；SSH 收集器 stream-collect.sh 为备选）→ 写进节点
 * public_remark 末尾的标记块（详见 docs/stream-check.md）。public_remark 访客可读、无需新接口，代价是
 * 其他主题会把标记块当原文显示，所以本主题所有展示 public_remark 的地方都先 stripStreamCheck。
 *
 * 标记块：`[nodora-stream:v1]{"v":1,"t":1731100000,"4":{"nf":"y:US",...},"6":{...}}[/nodora-stream]`
 * - t：检测时间（Unix 秒）；"4"/"6"：该地址族的结果，没测的族不写。
 * - 每项 "状态码:地区"，地区可省略：y 解锁 / n 原生解锁 / o 仅自制剧 / x 不可用；缺项 = 未检测。
 */

// 前面的空白（含换行）一起剥掉，避免备注末尾多出空行；非贪婪 + g，重复写入的多块也都剥掉。
// 同步兼容历史两字母前缀（如 `[xx-stream:v1]`）的已有备注，避免节点尚未重新检测前在备注里露成原文。
const STREAM_BLOCK_PATTERN =
  /\s*\[(?:nodora|[a-z]{2})-stream:v1\]([\s\S]*?)\[\/(?:nodora|[a-z]{2})-stream\]/g;
/** 超过这个时长没更新就在头部提示“可能已过期”（Actions 每 6 小时一次，留足连续失败几轮的余量）。 */
const STREAM_STALE_MS = 48 * HOUR_MS;

export type StreamFamily = 4 | 6;
export type StreamServiceId =
  | "nf"
  | "yt"
  | "dp"
  | "pv"
  | "hb"
  | "tt"
  | "gpt"
  | "cl"
  | "gm"
  | "sp";
export type StreamStatus = "unlock" | "native" | "originals" | "blocked" | "unknown";

/** 展示顺序即数组顺序；id 与 scripts/stream-check.sh 输出的键一致。 */
export const STREAM_SERVICES: ReadonlyArray<{ id: StreamServiceId; name: string }> = [
  { id: "nf", name: "Netflix" },
  { id: "yt", name: "YouTube Premium" },
  { id: "dp", name: "Disney+" },
  { id: "pv", name: "Prime Video" },
  { id: "hb", name: "HBO Max" },
  { id: "tt", name: "TikTok" },
  { id: "gpt", name: "ChatGPT" },
  { id: "cl", name: "Claude" },
  { id: "gm", name: "Gemini" },
  { id: "sp", name: "Spotify" },
];

export const STREAM_STATUS_LABELS: Record<StreamStatus, string> = {
  unlock: "解锁",
  native: "原生解锁",
  originals: "仅自制剧",
  blocked: "不可用",
  unknown: "未检测",
};

const STATUS_BY_CODE: Record<string, StreamStatus> = {
  y: "unlock",
  n: "native",
  o: "originals",
  x: "blocked",
};

const SERVICE_IDS = new Set<string>(STREAM_SERVICES.map((service) => service.id));

interface StreamServiceResult {
  status: StreamStatus;
  /** 两位大写地区码；脚本测不出地区时为 null。 */
  region: string | null;
}

export interface StreamCheck {
  /** 检测时间（毫秒）。 */
  checkedAt: number;
  families: Partial<Record<StreamFamily, Partial<Record<StreamServiceId, StreamServiceResult>>>>;
}

const FamilySchema = z.record(z.string(), z.string());
const BlockSchema = z
  .object({
    v: z.literal(1),
    t: z.number().int().positive(),
    "4": FamilySchema.optional(),
    "6": FamilySchema.optional(),
  })
  .loose();

function parseEntry(raw: string): StreamServiceResult {
  const [code = "", regionRaw = ""] = raw.split(":");
  const status = STATUS_BY_CODE[code.trim().toLowerCase()] ?? "unknown";
  const region = regionRaw.trim().toUpperCase();
  return { status, region: /^[A-Z]{2}$/.test(region) ? region : null };
}

function parseFamily(
  raw: Record<string, string> | undefined,
): Partial<Record<StreamServiceId, StreamServiceResult>> | undefined {
  if (!raw) {
    return undefined;
  }
  const out: Partial<Record<StreamServiceId, StreamServiceResult>> = {};
  for (const [id, value] of Object.entries(raw)) {
    // 认不出的服务（脚本比主题新）直接忽略，不让整块失效。
    if (SERVICE_IDS.has(id)) {
      out[id as StreamServiceId] = parseEntry(value);
    }
  }
  return out;
}

/** 从 public_remark 里取最后一个标记块并解析；没有块、JSON 坏了或版本不认识时返回 null。 */
export function parseStreamCheck(remark: string | null | undefined): StreamCheck | null {
  if (!remark) {
    return null;
  }
  const blocks = [...remark.matchAll(STREAM_BLOCK_PATTERN)];
  const body = blocks.at(-1)?.[1];
  if (!body) {
    return null;
  }
  let json: unknown;
  try {
    json = JSON.parse(body);
  } catch {
    return null;
  }
  const parsed = BlockSchema.safeParse(json);
  if (!parsed.success) {
    return null;
  }
  const families: StreamCheck["families"] = {};
  const v4 = parseFamily(parsed.data["4"]);
  const v6 = parseFamily(parsed.data["6"]);
  if (v4) {
    families[4] = v4;
  }
  if (v6) {
    families[6] = v6;
  }
  return { checkedAt: parsed.data.t * 1000, families };
}

/** 去掉标记块后的备注原文：卡片副标题、实例头部、线路关键词识别、身份匹配都用它。 */
export function stripStreamCheck(remark: string | null | undefined): string {
  if (!remark) {
    return "";
  }
  return remark.replace(STREAM_BLOCK_PATTERN, "").trimEnd();
}

/** 有结果的地址族（按 4、6 顺序）。 */
export function streamFamilies(check: StreamCheck | null): StreamFamily[] {
  if (!check) {
    return [];
  }
  return ([4, 6] as const).filter((family) => check.families[family] != null);
}

export interface StreamRow extends StreamServiceResult {
  id: StreamServiceId;
  name: string;
}

/** 固定列出全部服务；该族没测或该服务缺项时为“未检测”。 */
export function streamRows(check: StreamCheck | null, family: StreamFamily): StreamRow[] {
  const results = check?.families[family];
  return STREAM_SERVICES.map((service) => ({
    ...service,
    ...(results?.[service.id] ?? { status: "unknown" as const, region: null }),
  }));
}

/** 头部的“N 小时前”：不到 1 分钟写“刚刚”，不到 1 小时按分钟，不到 2 天按小时，再往后按天。 */
export function formatCheckedAgo(checkedAt: number, now: number): string {
  const diff = Math.max(0, now - checkedAt);
  const minutes = Math.floor(diff / 60_000);
  if (minutes < 1) {
    return "刚刚";
  }
  if (minutes < 60) {
    return `${minutes} 分钟前`;
  }
  const hours = Math.floor(diff / HOUR_MS);
  if (hours < 48) {
    return `${hours} 小时前`;
  }
  return `${Math.floor(hours / 24)} 天前`;
}

export function isStreamCheckStale(checkedAt: number, now: number): boolean {
  return now - checkedAt > STREAM_STALE_MS;
}
