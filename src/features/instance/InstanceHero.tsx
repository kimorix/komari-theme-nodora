import * as React from "react";
import type { ReactNode } from "react";
import { CalendarClock, Clock3, Cpu } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { OsLogo } from "@/components/ui/OsLogo";
import { IpProfileEntry } from "@/features/ip-profile/IpProfileEntry";
import { HeroRouteStrip } from "@/features/nodes/badges/CarrierRouteBadge";
import { ONLINE_STATUS_LABELS } from "@/features/nodes/model/onlineStatus";
import type { CarrierRoute } from "@/features/ping/carrierRoutes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useMinuteClock } from "@/hooks/useClock";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import type { NodeInfo } from "@/types/komari";
import { joinDisplayParts } from "@/utils/format";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { buildInstanceHero, type InstanceHeroModel } from "./instanceHeroModel";
import { InstanceSwitcher } from "./InstanceSwitcher";

/** 三网线路：电信｜联通｜移动一行横排，去回同线只显示一次并标「双向」；没有路线时不渲染。 */
function InstanceHeroRoutes({ routes }: { routes: CarrierRoute[] }) {
  if (routes.length === 0) {
    return null;
  }
  const heading = routes.some((route) => route.out) ? "三网线路" : "回程路线";
  return (
    <div className="instance-hero-routes" aria-label={heading}>
      <HeroRouteStrip routes={routes} />
    </div>
  );
}

function HeroChips({ hero, meta, ipProfile }: {
  hero: InstanceHeroModel;
  meta: NodeInfo;
  ipProfile: ReactNode;
}) {
  return (
    <div className="instance-hero-chips">
      {hero.os && (
        <span className="instance-chip">
          <OsLogo value={meta.os} size={13} decorative />
          {hero.os}
        </span>
      )}
      {hero.spec && (
        <span className="instance-chip">
          <Cpu size={12} strokeWidth={2} aria-hidden />
          {hero.spec}
        </span>
      )}
      {meta.virtualization && <span className="instance-chip">{meta.virtualization}</span>}
      {hero.group && <span className="instance-chip">{hero.group}</span>}
      {hero.tags.map((tag) => (
        <span key={tag.label} className="instance-chip is-tag" data-tag={tag.color}>
          {tag.label}
        </span>
      ))}
      {hero.expire.label && (
        <span className="instance-chip is-expire" data-tone={hero.expire.tone}>
          <CalendarClock size={12} strokeWidth={2} aria-hidden />
          {hero.expire.label}
        </span>
      )}
      {ipProfile}
    </div>
  );
}

interface HeroLayoutProps {
  hero: InstanceHeroModel;
  meta: NodeInfo;
  ipProfile: ReactNode;
}

function DesktopHero({ hero, meta, ipProfile }: HeroLayoutProps) {
  const [switcherOpen, setSwitcherOpen] = React.useState(false);
  return (
    <>
      <div className="instance-hero-main">
        <div className="instance-hero-flag" title={hero.regionCode ?? undefined}>
          <Flag region={meta.region} size={22} />
        </div>
        <div className="instance-hero-copy">
          <div className="instance-hero-title-row">
            <h2 className="instance-hero-name">{hero.name}</h2>
            <span className="instance-status-pill" data-status={hero.status}>
              <span className="instance-status-dot" aria-hidden />
              {ONLINE_STATUS_LABELS[hero.status]}
            </span>
            <InstanceSwitcher
              currentUuid={meta.uuid}
              open={switcherOpen}
              onOpenChange={setSwitcherOpen}
            />
          </div>
          {hero.remark && <p className="instance-hero-remark">{hero.remark}</p>}
          <HeroChips hero={hero} meta={meta} ipProfile={ipProfile} />
          <InstanceHeroRoutes routes={hero.routes} />
        </div>
      </div>
      <dl className="instance-hero-aside">
        {hero.uptime && (
          <div>
            <dt>运行时长</dt>
            <dd>{hero.uptime}</dd>
          </div>
        )}
        <div>
          <dt>{hero.updated.caption}</dt>
          <dd className="tabular">
            <Clock3 size={12} strokeWidth={2} aria-hidden />
            {hero.updated.time}
          </dd>
        </div>
      </dl>
      {hero.status === "offline" && (
        <p className="instance-hero-offline" role="status">
          节点当前离线，以下展示最近一次上报的缓存数据。
        </p>
      )}
    </>
  );
}

/** 手机端：名称、状态与到期已在顶部面板，这里只放那边没有的信息。 */
function MobileHero({ hero, ipProfile }: HeroLayoutProps) {
  return (
    <div className="instance-hero-m">
      <p className="instance-hero-m-meta">{joinDisplayParts([hero.os, hero.detailedSpec])}</p>
      {hero.remark && <p className="instance-hero-remark">{hero.remark}</p>}
      <InstanceHeroRoutes routes={hero.routes} />
      <div className="instance-hero-m-actions">
        <span className="instance-hero-m-updated tabular">
          {hero.updated.caption} {hero.updated.time}
        </span>
        {ipProfile}
      </div>
    </div>
  );
}

/** 详情页主信息卡；桌面 / 手机两套结构只挂载当前视口的一套。 */
export function InstanceHero({ uuid }: { uuid: string }) {
  const now = useMinuteClock();
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const themeSettings = useThemeSettings();
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  if (!meta) {
    return null;
  }

  const hero = buildInstanceHero(meta, metrics, themeSettings, now);
  const Layout = isMobile ? MobileHero : DesktopHero;
  const ipProfile =
    themeSettings.isReady && themeSettings.showIpProfile ? (
      <IpProfileEntry ipv4={meta.ipv4} ipv6={meta.ipv6} remark={meta.public_remark} />
    ) : null;

  return (
    <section className="instance-hero" aria-label={`${hero.name} 概览`}>
      <Layout hero={hero} meta={meta} ipProfile={ipProfile} />
    </section>
  );
}
