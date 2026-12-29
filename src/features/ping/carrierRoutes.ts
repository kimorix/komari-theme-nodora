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

import {
  CARRIERS,
  type CarrierKey,
  MAX_ROUTE_LABEL_LENGTH,
  OUTBOUND_SLOT_OFFSET,
  ROUTE_PATTERNS,
  type RouteDef,
  type RouteTier,
  isHiddenRouteValue,
  judgeRouteLeg,
  parseRouteValue,
} from "./routeLines";

export type RouteDirection = "back" | "out";

export interface RouteLeg {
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
