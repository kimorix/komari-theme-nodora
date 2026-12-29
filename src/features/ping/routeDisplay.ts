import type { CarrierRoute, RouteDirection, RouteLeg } from "./carrierRoutes";
import {
  type CarrierKey,
  ROUTE_TIER_LABELS,
  type RouteTier,
  carrierName,
  judgeRouteLeg,
} from "./routeLines";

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
