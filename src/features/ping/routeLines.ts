import { sortedRecordEntries } from "./pingTasks";

export type CarrierKey = "ct" | "cu" | "cm";

export type RouteTier = "premium" | "optimized" | "standard";

/**
 * uuid → [电信回程, 联通回程, 移动回程, 电信去程, 联通去程, 移动去程];空串 = 不覆盖(继续自动识别)。
 * 前三项与旧版(只有回程的 string[3])完全一致,旧数据无需迁移即按回程生效;去程全空时只存前三项。
 */
export type MultiPingNodeRoutes = Record<string, string[]>;

/** 去程在数组里的偏移。 */
export const OUTBOUND_SLOT_OFFSET = 3;

export const CARRIERS: ReadonlyArray<{ key: CarrierKey; name: string }> = [
  { key: "ct", name: "电信" },
  { key: "cu", name: "联通" },
  { key: "cm", name: "移动" },
];

export const ROUTE_TIER_LABELS: Record<RouteTier, string> = {
  premium: "精品",
  optimized: "优化",
  standard: "普通",
};

/** 设置里填这些值表示"该运营商不显示",连自动识别也关掉。 */
const HIDE_VALUES = new Set(["-", "—", "无", "none", "隐藏"]);

export const MAX_ROUTE_LABEL_LENGTH = 24;

export interface RouteDef {
  label: string;
  carrier: CarrierKey;
  tier: RouteTier;
  /** 作用于小写文本;边界在 buildPattern 里统一加,避免 "cmi" 命中 "cmin2"、"163" 命中 "1630"。 */
  source: string;
}

const AS = "(?:as[\\s_-]*)?";

// 同一运营商内按优先级排列:同时命中多条时取靠前(等级更高)的那条。
const ROUTE_DEFS: readonly RouteDef[] = [
  { label: "CN2 GIA", carrier: "ct", tier: "premium", source: "cn2[\\s_-]*gia" },
  { label: "AS4809", carrier: "ct", tier: "premium", source: `${AS}4809` },
  { label: "CN2 GT", carrier: "ct", tier: "optimized", source: "cn2[\\s_-]*gt" },
  { label: "CN2", carrier: "ct", tier: "optimized", source: "cn2" },
  { label: "163", carrier: "ct", tier: "standard", source: "163(?:pp)?" },
  { label: "AS4134", carrier: "ct", tier: "standard", source: `${AS}4134` },
  { label: "9929", carrier: "cu", tier: "premium", source: `${AS}9929` },
  { label: "CUII", carrier: "cu", tier: "premium", source: "cuii" },
  { label: "10099", carrier: "cu", tier: "premium", source: `${AS}10099` },
  { label: "4837", carrier: "cu", tier: "optimized", source: `${AS}4837` },
  { label: "CMIN2", carrier: "cm", tier: "premium", source: `cmin2|${AS}58807` },
  { label: "CMI", carrier: "cm", tier: "optimized", source: `cmi|${AS}58453` },
  { label: "CMNET", carrier: "cm", tier: "standard", source: `cmnet|${AS}9808` },
];

function buildPattern(source: string, flags = "") {
  return new RegExp(`(?<![a-z0-9.])(?:${source})(?![a-z0-9])`, flags);
}

export const ROUTE_PATTERNS = ROUTE_DEFS.map((def) => ({ def, pattern: buildPattern(def.source) }));

const ANY_ROUTE_SOURCE = ROUTE_DEFS.map((def) => def.source).join("|");

const ANY_ROUTE_TEST = buildPattern(ANY_ROUTE_SOURCE);

const ANY_ROUTE_GLOBAL = buildPattern(ANY_ROUTE_SOURCE, "g");

// 路线标签里常见的修饰词:剥掉这些后为空,就认定整条标签只是在说路线。
const ROUTE_FILLER_PATTERN =
  /中国|电信|联通|移动|三网|回程|去程|双程|双向|单向|全程|线路|精品|优化|直连|网络|网|ct|cu|cm|cmcc|[\s,，.。/|·+&_:：、()（）-]/g;

/** 转接括号:括号里必须是 "经××转接",×× 为运营商名或该运营商的一条线路。
 * “转接”后允许有其他文字再闭合，如 "163（经移动转接，延迟高）"；后缀不进 transit、
 * 也不留在主线 label 里。 */
const TRANSIT_PATTERN = /[（(]\s*经\s*(.+?)\s*转接[^）)]*[）)]/;

export function carrierName(carrier: CarrierKey) {
  return CARRIERS.find((item) => item.key === carrier)?.name ?? carrier;
}

function carrierKeyByName(name: string): CarrierKey | null {
  return CARRIERS.find((item) => item.name === name)?.key ?? null;
}

/**
 * 按已知线路找归属:先精确匹配线路名(大小写、空白不敏感),再按识别模式匹配。
 * "AS9929" 没有独立定义,会按模式命中 9929(联通)。
 */
export function findRouteLine(label: string): RouteDef | undefined {
  const normalized = label.trim().toLowerCase().replace(/\s+/g, " ");
  if (!normalized) {
    return undefined;
  }
  const exact = ROUTE_DEFS.find((def) => def.label.toLowerCase() === normalized);
  if (exact) {
    return exact;
  }
  return ROUTE_PATTERNS.find(({ pattern }) => pattern.test(normalized))?.def;
}

/** 拆设置值:"163（经移动转接）" → { main: "163", transit: "cm" };转接写的是线路名(如 9929)时归一化成运营商。 */
export function parseRouteValue(value: string): { main: string; transit: CarrierKey | null } {
  const match = TRANSIT_PATTERN.exec(value);
  if (!match) {
    return { main: value.trim(), transit: null };
  }
  const transitRaw = match[1].trim();
  const transit = carrierKeyByName(transitRaw) ?? findRouteLine(transitRaw)?.carrier ?? null;
  return { main: value.replace(TRANSIT_PATTERN, "").trim(), transit };
}

/** 合成设置值:主线 + 转接括号;无转接时就是主线本身。 */
export function formatRouteValue(main: string, transit: CarrierKey | null): string {
  return transit ? `${main}（经${carrierName(transit)}转接）` : main;
}

/** 转接候选:除主线归属外的运营商;主线归属未知时三家都可转。 */
export function availableTransitCarriers(owner: CarrierKey | null): CarrierKey[] {
  return CARRIERS.filter((item) => item.key !== owner).map((item) => item.key);
}

/**
 * 线路等级的唯一判定:卡片、悬停提示、路线弹窗、详情页、去程/回程、设置下拉都只认这里的结果。
 * - 先找本运营商的已知线路(同一标签里写了多条时自家优先),命中则用该线路等级;
 * - 只命中别家线路(联通栏写 CMIN2)→ 普通,via = 线路归属方;
 * - 都不认识(“自建专线”)→ 普通,不算跨网;
 * - 有经别家转接 → 普通,via 取转接方(线路本身已跨网时以归属方为准)。
 */
export function judgeRouteLeg(
  carrier: CarrierKey,
  label: string,
  transit: CarrierKey | null = null,
): { tier: RouteTier; via: CarrierKey | null } {
  const text = label.toLowerCase();
  const own = ROUTE_PATTERNS.find(({ def, pattern }) => def.carrier === carrier && pattern.test(text));
  const other = own ? undefined : ROUTE_PATTERNS.find(({ pattern }) => pattern.test(text));
  const ownerVia = other && other.def.carrier !== carrier ? other.def.carrier : null;
  const transitVia = transit && transit !== carrier ? transit : null;
  const via = ownerVia ?? transitVia;
  if (via) {
    return { tier: "standard", via };
  }
  return { tier: own?.def.tier ?? "standard", via: null };
}

/** 标签是否"只在说路线"(剥掉路线关键词与修饰词后为空),这类标签不再作为普通标签显示。 */
export function isCarrierRouteTag(label: string): boolean {
  const text = label.trim().toLowerCase();
  if (!text) {
    return false;
  }
  if (!ANY_ROUTE_TEST.test(text)) {
    return false;
  }
  const rest = text.replace(ANY_ROUTE_GLOBAL, "").replace(ROUTE_FILLER_PATTERN, "");
  return rest.length === 0;
}

export function isHiddenRouteValue(value: string) {
  return HIDE_VALUES.has(value.trim().toLowerCase());
}

/** 主题设置归一化:去空白、截断、补齐三项,三项全空的服务器不入库,键排序保证签名稳定。 */
export function normalizeMultiPingNodeRoutes(value: unknown): MultiPingNodeRoutes {
  const normalized: MultiPingNodeRoutes = {};
  const entries = sortedRecordEntries(value);
  for (const [rawUuid, rawRoutes] of entries) {
    const uuid = rawUuid.trim();
    if (!uuid || !Array.isArray(rawRoutes)) {
      continue;
    }
    const slots = Array.from({ length: OUTBOUND_SLOT_OFFSET * 2 }, (_, slot) => {
      const raw = rawRoutes[slot];
      return typeof raw === "string" ? raw.trim().slice(0, MAX_ROUTE_LABEL_LENGTH) : "";
    });
    if (slots.every((route) => route === "")) {
      continue;
    }
    // 去程全空时只存前三项,与旧版数据(只有回程)保持一致,签名也不变。
    normalized[uuid] = slots.slice(OUTBOUND_SLOT_OFFSET).every((route) => route === "")
      ? slots.slice(0, OUTBOUND_SLOT_OFFSET)
      : slots;
  }
  return normalized;
}

/**
 * 设置面板三栏共用的全量线路表:按电信 / 联通 / 移动分组,分组顺序与栏位顺序一致。
 * 电信 6 条 + 联通 4 条 + 移动 3 条 = 13 条线路,另加自动识别与其他两类选项。
 */
export const ROUTE_LINE_GROUPS: ReadonlyArray<{
  carrier: CarrierKey;
  name: string;
  lines: readonly string[];
}> = [
  { carrier: "ct", name: "电信线路", lines: ["CN2 GIA", "CN2 GT", "CN2", "AS4809", "163", "AS4134"] },
  { carrier: "cu", name: "联通线路", lines: ["9929", "CUII", "4837", "AS9929"] },
  { carrier: "cm", name: "移动线路", lines: ["CMIN2", "CMI", "CMNET"] },
];
