import * as React from "react";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import {
  cardCarrierRoutes,
  formatCarrierRoutesTitle,
  formatRouteLegLine,
  hasDistinctOutbound,
  heroRouteSegments,
  routeLegLines,
  routeLegChipText,
} from "@/features/ping/routeDisplay";
import type { CarrierRoute } from "@/features/ping/carrierRoutes";

// 三网路线:卡片只看回程。每段 = 方向字｜回程主线,｜恒有(联｜9929、移｜CMNET)。
// 线路归属别家时是跨网:只写“经X”(联｜经移动)、按普通档灰色显示,具体线路名进悬停提示与详情页;
// 等级一律来自 judgeRouteLeg,卡片不再自己判断。
// 配了去程且主线与回程不同时,胶囊右上角一个绝对定位的小圆点(去程等级的淡色)提示「去程另有一条」,
// 不占宽度;去回相同或未配去程不标。完整的去程 / 回程 / 转接在悬停提示、路线弹窗和详情页里。
// 段与段之间 6px 间隔,是独立圆角块;每段按回程等级着色(普通蓝 / 优化紫 / 精品金,跨网灰)。
// 大卡、分栏摘要与小卡共用;迷你卡 / 列表不显示。只配了去程的运营商也显示,主线取去程。
// 空间不够时各段自带省略号收缩;极限窄时整枚标签由路线图标弹窗替代(见 RouteIconPopover)。
// 去程-only 的运营商也显示(主线取去程),与详情页一致。
export function CarrierRouteBadge({ routes }: { routes: ReadonlyArray<CarrierRoute> }) {
  const visible = cardCarrierRoutes(routes);
  if (visible.length === 0) {
    return null;
  }
  // 提示里列全部运营商(含只配去程的),卡片上只有回程。
  const title = formatCarrierRoutesTitle(routes);
  return (
    <span
      className="carrier-route-badge"
      title={title}
      aria-label={title.replace(/\n/g, ",")}
      role="img"
    >
      {visible.map((route) => (
        <span
          key={route.carrier}
          className="carrier-route-seg"
          data-tier={route.tier}
          data-cross={route.via ? "true" : undefined}
          data-carrier={route.carrier}
          aria-hidden
        >
          <span className="carrier-route-dir">{route.carrierName.charAt(0)}</span>
          <span className="carrier-route-sep">｜</span>
          <BackLegText route={route} />
          {hasDistinctOutbound(route) && (
            <span className="carrier-route-out-mark" data-tier={route.out?.tier} />
          )}
        </span>
      ))}
    </span>
  );
}

function BackLegText({ route }: { route: CarrierRoute }) {
  return <span className="carrier-route-label">{routeLegChipText(route, route.back ?? route)}</span>;
}

/**
 * 详情页主信息卡的三网路线 C 版「极简横排」:一行横排,电信｜联通｜移动三段细竖线分隔。
 * 去回同一条线路只显示一次 + 「双向」标;不同显示去程/回程两个小字;转接直接写在各 leg 后
 * (「· 经X转接」,过长可省略),不只放悬停提示——手机无悬停,首段/单段的转接否则完全丢失。
 * 精品线路名金色字 + 右上角一颗小金星;普通线路用普通档蓝。只详情页用,路线弹窗仍用 RouteLegList。
 * 手机端是另一套「精简横排」:同样一行三段,去回不同的那段加宽到 1.25 份,
 * 回程放段内次行(「回 163 · 经移动转接」完整一行),去回同线只显示一次 + 双向标;
 * 首段(主行)的转接也显示,过长时省略,次行的转接字不丢。
 * 跨网线路:桌面写「· 跨网 · 经移动」,手机三段挤一行只写「· 经移动」(灰色已表达跨网),
 * 线路名不收缩,让省略号落在说明文字上而不是线路名上。
 */
export function HeroRouteStrip({ routes }: { routes: ReadonlyArray<CarrierRoute> }) {
  const segments = heroRouteSegments(routes);
  const mobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  if (segments.length === 0) {
    return null;
  }
  const title = formatCarrierRoutesTitle(routes);
  const label = title.replace(/\n/g, "，");
  if (mobile) {
    return (
      <span className="hero-route-strip is-mobile" title={title} aria-label={label} role="img">
        {segments.map((segment, index) => {
          const first = segment.legs[0];
          const second = segment.legs.length > 1 ? segment.legs[1] : null;
          return (
            <React.Fragment key={segment.carrier}>
              {index > 0 && <span className="hero-route-div" aria-hidden />}
              <span className="hero-route-seg" data-legs={segment.legs.length} aria-hidden>
                <span className="hero-route-main">
                  <span className="hero-route-carrier">{segment.carrierName}</span>
                  {first && (
                    <span className="hero-route-leg">
                      {segment.legs.length > 1 && (
                        <span className="hero-route-dir">{first.direction === "out" ? "去" : "回"}</span>
                      )}
                      <span className="hero-route-line" data-tier={first.tier} data-cross={first.cross || undefined}>
                        {first.label}
                      </span>
                      {first.ownerViaName && (
                        <span className="hero-route-transit">· 经{first.ownerViaName}</span>
                      )}
                      {first.tier === "premium" && (
                        <span className="hero-route-star" aria-hidden>
                          ★
                        </span>
                      )}
                      {first.transitName && (
                        <span className="hero-route-transit">· 经{first.transitName}转接</span>
                      )}
                    </span>
                  )}
                  {segment.symmetric && <span className="hero-route-both">双向</span>}
                </span>
                {second && (
                  <span className="hero-route-sub">
                    <span className="hero-route-dir">{second.direction === "out" ? "去" : "回"}</span>
                    <span className="hero-route-line" data-tier={second.tier} data-cross={second.cross || undefined}>
                      {second.label}
                    </span>
                    {second.ownerViaName && (
                      <span className="hero-route-transit">· 经{second.ownerViaName}</span>
                    )}
                    {second.transitName && (
                      <span className="hero-route-transit">· 经{second.transitName}转接</span>
                    )}
                    {second.tier === "premium" && (
                      <span className="hero-route-star" aria-hidden>
                        ★
                      </span>
                    )}
                  </span>
                )}
              </span>
            </React.Fragment>
          );
        })}
      </span>
    );
  }
  return (
    <span className="hero-route-strip" title={title} aria-label={label} role="img">
      {segments.map((segment, index) => (
        <span key={segment.carrier} className="hero-route-seg" aria-hidden>
          {index > 0 && <span className="hero-route-div" aria-hidden />}
          <span className="hero-route-carrier">{segment.carrierName}</span>
          <span className="hero-route-legs">
            {segment.legs.map((leg, legIndex) => (
              <span key={leg.direction} className="hero-route-leg">
                {segment.legs.length > 1 && (
                  <span className="hero-route-dir">{leg.direction === "out" ? "去程" : "回程"}</span>
                )}
                <span className="hero-route-line" data-tier={leg.tier} data-cross={leg.cross || undefined}>
                  {leg.label}
                </span>
                {leg.ownerViaName && (
                  <span className="hero-route-transit">· 跨网 · 经{leg.ownerViaName}</span>
                )}
                {leg.tier === "premium" && (
                  <span className="hero-route-star" aria-hidden>
                    ★
                  </span>
                )}
                {leg.transitName && (
                  <span className="hero-route-transit">· 经{leg.transitName}转接</span>
                )}
                {legIndex < segment.legs.length - 1 && (
                  <span className="hero-route-sep" aria-hidden>
                    /
                  </span>
                )}
              </span>
            ))}
            {segment.symmetric && <span className="hero-route-both">双向</span>}
          </span>
        </span>
      ))}
    </span>
  );
}

/**
 * 路线弹窗里一个运营商的完整路线:去程、回程各一行(含转接),每行一枚按自身等级着色的小块。
 * 详情页主信息卡改用 C 版横排 HeroRouteStrip,不再用这里。
 */
export function RouteLegList({ route }: { route: CarrierRoute }) {
  return (
    <span className="route-leg-list">
      {routeLegLines(route).map((line) => (
        <span
          key={line.direction}
          className="route-leg-line"
          data-direction={line.direction}
          title={formatRouteLegLine(line)}
        >
          <span className="route-leg-dir">{line.directionLabel}</span>
          <span
            className="carrier-route-seg route-leg-chip"
            data-tier={line.tier}
            data-cross={line.cross || undefined}
          >
            {line.label}
          </span>
          {line.ownerViaName && <span className="route-leg-transit">跨网 · 经{line.ownerViaName}</span>}
          {line.transitName && <span className="route-leg-transit">经{line.transitName}转接</span>}
        </span>
      ))}
    </span>
  );
}
