/**
 * 三网线路:电信 / 联通 / 移动各分去程、回程,显示在节点卡片标签行(V4/V6 旁)。
 *
 * Komari 本身没有路线字段,来源两级:
 * 1. 主题设置 multiPingNodeRoutes(按服务器、按运营商覆盖,优先);
 * 2. 没配的运营商从节点 tags / public_remark 里识别关键词。
 * 识别出的纯路线标签(如 "CN2 GIA"、"电信CN2GIA")不再作为普通标签重复显示。
 * 标签/备注里写 “去程CN2 GIA”“去程:9929”“回程CMIN2”“双程 9929” 可分方向;没写方向的照旧视为回程。
 * 设置值可带转接括号,如 "163（经移动转接）":解析后主线进 label、转接进 transit;
 * 卡片显示主线(有回程用回程,否则用去程,去程不同时胶囊右上角一个小圆点),去程与转接只出现在悬停提示、
 * 路线弹窗和详情页里——多数人只关心回程,卡片上塞两条线反而难读。
 *
 * 等级判定统一走 judgeRouteLeg:只有线路归属就是本运营商、且没有经别家转接时才保留线路自身等级;
 * 跨网(联通走移动 CMIN2、或手填“经移动转接”)一律算普通并标“经X”——别家线路再好,本网用户也是跨网绕过去的。
 */

import { sortedRecordEntries } from "./pingTasks";

export type CarrierKey = "ct" | "cu" | "cm";
type RouteTier = "premium" | "optimized" | "standard";
type RouteDirection = "back" | "out";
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
const MAX_ROUTE_LABEL_LENGTH = 24;

interface RouteDef {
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

const ROUTE_PATTERNS = ROUTE_DEFS.map((def) => ({ def, pattern: buildPattern(def.source) }));
const ANY_ROUTE_SOURCE = ROUTE_DEFS.map((def) => def.source).join("|");
const ANY_ROUTE_TEST = buildPattern(ANY_ROUTE_SOURCE);
const ANY_ROUTE_GLOBAL = buildPattern(ANY_ROUTE_SOURCE, "g");
// 路线标签里常见的修饰词:剥掉这些后为空,就认定整条标签只是在说路线。
const ROUTE_FILLER_PATTERN =
  /中国|电信|联通|移动|三网|回程|去程|双程|双向|单向|全程|线路|精品|优化|直连|网络|网|ct|cu|cm|cmcc|[\s,，.。/|·+&_:：、()（）-]/g;

interface RouteLeg {
  label: string;
  tier: RouteTier;
  source: "settings" | "auto";
  /** 转接运营商(来自 "163（经移动转接）" 这类括号);卡片不显示,悬停提示显示。 */
  transit: CarrierKey | null;
  /** 跨网时经过的别家运营商:线路归属别家时为归属方,否则为转接方;自家线路为 null。 */
  via: CarrierKey | null;
}

export interface CarrierRoute extends RouteLeg {
  carrier: CarrierKey;
  carrierName: string;
  /** 主显示线路:有回程用回程,否则用去程(保持旧调用方 label/tier/transit 可用);label/tier/source/transit 即主线路那条 RouteLeg 的字段。 */
  back: RouteLeg | null;
  out: RouteLeg | null;
}

/** 转接括号:括号里必须是 "经××转接",×× 为运营商名或该运营商的一条线路。
 * “转接”后允许有其他文字再闭合，如 "163（经移动转接，延迟高）"；后缀不进 transit、
 * 也不留在主线 label 里。 */
const TRANSIT_PATTERN = /[（(]\s*经\s*(.+?)\s*转接[^）)]*[）)]/;

function carrierName(carrier: CarrierKey) {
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

/** 从任意文本里按运营商识别路线,每个运营商取优先级最高的一条。 */
export function detectCarrierRoutes(
  texts: ReadonlyArray<string | null | undefined>,
): Partial<Record<CarrierKey, RouteDef>> {
  const found: Partial<Record<CarrierKey, RouteDef>> = {};
  const haystack = texts
    .map((text) => (typeof text === "string" ? text.toLowerCase() : ""))
    .filter(Boolean);
  if (haystack.length === 0) {
    return found;
  }
  for (const { def, pattern } of ROUTE_PATTERNS) {
    if (found[def.carrier]) {
      continue;
    }
    if (haystack.some((text) => pattern.test(text))) {
      found[def.carrier] = def;
    }
  }
  return found;
}

// 方向前缀:“去程CN2 GIA”“去程:9929”“回程 CMIN2”“双程9929”。英文 outbound/return 也认。
const DIRECTION_MARK = /(去程|回程|双程|双向|outbound|inbound|return)\s*[:：]?/gi;

function markDirection(mark: string): RouteDirection | "both" {
  const text = mark.toLowerCase();
  if (text.startsWith("去程") || text.startsWith("outbound")) {
    return "out";
  }
  if (text.startsWith("双")) {
    return "both";
  }
  return "back";
}

/** 把一段文本按方向前缀切开:前缀之后到下一个前缀之间归该方向;没有前缀的部分视为回程。 */
export function splitRouteTextByDirection(text: string): { back: string[]; out: string[] } {
  const back: string[] = [];
  const out: string[] = [];
  let cursor = 0;
  let current: RouteDirection | "both" = "back";
  const push = (chunk: string) => {
    if (!chunk.trim()) {
      return;
    }
    if (current === "back" || current === "both") {
      back.push(chunk);
    }
    if (current === "out" || current === "both") {
      out.push(chunk);
    }
  };
  for (const match of text.matchAll(DIRECTION_MARK)) {
    push(text.slice(cursor, match.index));
    current = markDirection(match[1]);
    cursor = (match.index ?? 0) + match[0].length;
  }
  push(text.slice(cursor));
  return { back, out };
}

/** 分方向识别:返回回程与去程两组,各运营商取优先级最高的一条。 */
function detectDirectionalRoutes(texts: ReadonlyArray<string | null | undefined>): {
  back: Partial<Record<CarrierKey, RouteDef>>;
  out: Partial<Record<CarrierKey, RouteDef>>;
} {
  const back: string[] = [];
  const out: string[] = [];
  for (const text of texts) {
    if (typeof text !== "string" || !text) {
      continue;
    }
    const parts = splitRouteTextByDirection(text);
    back.push(...parts.back);
    out.push(...parts.out);
  }
  return { back: detectCarrierRoutes(back), out: detectCarrierRoutes(out) };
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

/**
 * 解析一台服务器的三网线路,按 电信/联通/移动 顺序返回(两个方向都没有的运营商不出现)。
 * override 为该服务器在主题设置里的六项(前三回程、后三去程);每个运营商每个方向单独生效:
 * 填了用设置,留空回落到自动识别,填 "-" / "无" 则隐藏该方向。
 */
export function resolveCarrierRoutes({
  tags = [],
  remark,
  override,
}: {
  tags?: ReadonlyArray<string>;
  remark?: string | null;
  override?: ReadonlyArray<string> | null;
}): CarrierRoute[] {
  const detected = detectDirectionalRoutes([...tags, remark]);
  const routes: CarrierRoute[] = [];
  // 每个方向单独解析:隐藏值连自动识别也关掉;留空回落自动识别。
  const leg = (key: CarrierKey, custom: string, auto: RouteDef | undefined): RouteLeg | null => {
    if (custom && isHiddenRouteValue(custom)) {
      return null;
    }
    if (custom) {
      const parsed = parseRouteValue(custom);
      const main = parsed.main.slice(0, MAX_ROUTE_LABEL_LENGTH);
      if (main) {
        return {
          label: main,
          ...judgeRouteLeg(key, main, parsed.transit),
          source: "settings",
          transit: parsed.transit,
        };
      }
      // 只有转接括号、没有主线的畸形值:当作未设置,回落自动识别。
    }
    return auto
      ? { label: auto.label, ...judgeRouteLeg(key, auto.label), source: "auto", transit: null }
      : null;
  };
  CARRIERS.forEach(({ key, name }, slot) => {
    const back = leg(key, override?.[slot]?.trim() ?? "", detected.back[key]);
    const out = leg(key, override?.[slot + OUTBOUND_SLOT_OFFSET]?.trim() ?? "", detected.out[key]);
    const primary = back ?? out;
    if (!primary) {
      return;
    }
    routes.push({
      carrier: key,
      carrierName: name,
      label: primary.label,
      tier: primary.tier,
      source: primary.source,
      transit: primary.transit,
      via: primary.via,
      back,
      out,
    });
  });
  return routes;
}

/** 去程与回程是否一致(一致时卡片只显示一枚);只比主线,转接不算。 */
export function isSymmetricRoute(route: Pick<CarrierRoute, "back" | "out">): boolean {
  if (!route.out || !route.back) {
    return true;
  }
  return route.out.label.trim().toLowerCase() === route.back.label.trim().toLowerCase();
}

/**
 * 卡片胶囊上单个方向的文字:自家线路写线路名(联｜9929);线路归属别家时只写“经移动”,
 * 具体线路名放悬停提示与详情页——卡片上写“移动CMIN2”会让人以为本网走的是精品。
 * 只是经别家转接(主线仍是自家线路)时保留线路名,转接说明同样只在提示/详情里。
 */
export function routeLegChipText(
  route: Pick<CarrierRoute, "carrier">,
  leg: Pick<RouteLeg, "label">,
): string {
  const ownerVia = judgeRouteLeg(route.carrier, leg.label).via;
  return ownerVia ? `经${carrierName(ownerVia)}` : leg.label;
}

/**
 * 卡片显示的路线:回程优先(主线取回程),只配了去程的运营商也保留、主线取去程,
 * 与详情页 heroRouteSegments 的行为一致——去程-only 的节点在首页也要有
 * 胶囊与图标弹窗入口,不能只在详情页看得到路线。
 */
export function cardCarrierRoutes(routes: ReadonlyArray<CarrierRoute>): CarrierRoute[] {
  return routes.filter((route) => route.back ?? route.out);
}

/** 单向线路的展示字段:线路名 + 档位 + 跨网名 + 转接名;分行(routeLegLines)与横排(heroRouteSegments)共用同一构造。 */
function routeLegDisplay(route: Pick<CarrierRoute, "carrier">, leg: RouteLeg): RouteLegDisplay {
  const ownerVia = judgeRouteLeg(route.carrier, leg.label).via;
  return {
    label: leg.label,
    tier: leg.tier,
    cross: leg.via !== null,
    ownerViaName: ownerVia ? carrierName(ownerVia) : null,
    transitName: leg.transit ? carrierName(leg.transit) : null,
  };
}

/** 卡片角标:配了去程且主线与回程不同才提示;去回相同、未配去程或没有回程都不标。 */
export function hasDistinctOutbound(route: Pick<CarrierRoute, "back" | "out">): boolean {
  return Boolean(route.out && route.back && !isSymmetricRoute(route));
}

/** 单向线路的展示字段:线路名 + 档位 + 跨网运营商名 + 转接运营商名;分行与横排共用。 */
interface RouteLegDisplay {
  label: string;
  tier: RouteTier;
  /** 是否跨网(线路归属别家或经别家转接):界面用灰色普通档,不给金色/星标。 */
  cross: boolean;
  /** 线路归属的别家运营商名(联通栏的 CMIN2 → "移动");自家或未知线路为 null。界面写“跨网 · 经移动”。 */
  ownerViaName: string | null;
  /** 转接运营商名(如 "移动"),无转接为 null。 */
  transitName: string | null;
}

interface RouteLegLine extends RouteLegDisplay {
  direction: RouteDirection;
  directionLabel: "去程" | "回程";
}

/**
 * 二级视图(路线弹窗、详情页)的分行:配了去程时「去程」「回程」各一行(去程在前),
 * 只有回程时只一行回程,只有去程时只一行去程。去回相同也分两行写全,不省成「双程」。
 */
export function routeLegLines(route: CarrierRoute): RouteLegLine[] {
  const line = (direction: RouteDirection, leg: RouteLeg): RouteLegLine => ({
    direction,
    directionLabel: direction === "out" ? "去程" : "回程",
    ...routeLegDisplay(route, leg),
  });
  const lines: RouteLegLine[] = [];
  if (route.out) {
    lines.push(line("out", route.out));
  }
  if (route.back) {
    lines.push(line("back", route.back));
  }
  return lines;
}

/** 单行文本:「去程 163（经移动转接）」「回程 CMIN2（跨网·经移动）」。 */
export function formatRouteLegLine(line: RouteLegLine): string {
  return `${line.directionLabel} ${line.label}${legSuffix(line)}`;
}

/** 线路名后的括注:经别家转接写“经X转接”,线路本身归属别家写“跨网·经X”。 */
function legSuffix(leg: Pick<RouteLegDisplay, "ownerViaName" | "transitName">): string {
  const notes = [
    leg.ownerViaName ? `跨网·经${leg.ownerViaName}` : "",
    leg.transitName ? `经${leg.transitName}转接` : "",
  ].filter(Boolean);
  return notes.length > 0 ? `（${notes.join("，")}）` : "";
}

/** 横排单项:转接名只放悬停提示,手机端次行用来写「经移动转接」。 */
interface HeroRouteLeg extends RouteLegDisplay {
  direction: RouteDirection;
}

interface HeroRouteSegment {
  carrier: CarrierKey;
  carrierName: string;
  /** 去回相同时只一项并标双向;不同时去程、回程各一项;只有一向时只一项。 */
  legs: HeroRouteLeg[];
  /** 去程、回程都有且是同一条线路时才标「双向」。 */
  symmetric: boolean;
  /** 任一方向是精品时右上角一颗小金星。 */
  hasPremium: boolean;
}

/**
 * 详情页 C 版「极简横排」的分段:每个运营商一段。
 * 去程、回程是同一条线路时合成一项(主线取回程)并标双向;不同时去程、回程各一项;
 * 只有一向时只显示该向。转接不进横排,只放悬停提示。
 */
export function heroRouteSegments(routes: ReadonlyArray<CarrierRoute>): HeroRouteSegment[] {
  return routes.map((route) => {
    const legs: HeroRouteLeg[] = [];
    const push = (direction: RouteDirection, leg: RouteLeg) => {
      legs.push({
        direction,
        ...routeLegDisplay(route, leg),
      });
    };
    // 去回同线只显示一次,主线取回程;否则去程、回程各一项;只有一向时只显示该向。
    const symmetric = Boolean(route.out && route.back && isSymmetricRoute(route));
    if (symmetric && route.back) {
      push("back", route.back);
    } else {
      if (route.out) {
        push("out", route.out);
      }
      if (route.back) {
        push("back", route.back);
      }
    }
    return {
      carrier: route.carrier,
      carrierName: route.carrierName,
      legs,
      symmetric,
      hasPremium: legs.some((leg) => leg.tier === "premium"),
    };
  });
}

/** 悬停提示:每个运营商一行,带方向、转接与等级。 */
export function formatCarrierRoutesTitle(routes: ReadonlyArray<CarrierRoute>): string {
  if (routes.length === 0) {
    return "";
  }
  const legText = (route: CarrierRoute, leg: RouteLeg) =>
    `${leg.label}${legSuffix(routeLegDisplay(route, leg))}(${ROUTE_TIER_LABELS[leg.tier]})`;
  const hasOut = routes.some((route) => route.out);
  return [
    hasOut ? "三网线路" : "回程路线",
    ...routes.map((route) => {
      if (!route.out) {
        return `${route.carrierName} ${legText(route, route.back ?? route)}`;
      }
      if (!route.back) {
        return `${route.carrierName} 去程 ${legText(route, route.out)}`;
      }
      if (isSymmetricRoute(route) && route.out.transit === route.back.transit) {
        return `${route.carrierName} 双程 ${legText(route, route.back)}`;
      }
      return `${route.carrierName} 去程 ${legText(route, route.out)} · 回程 ${legText(route, route.back)}`;
    }),
  ].join("\n");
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
