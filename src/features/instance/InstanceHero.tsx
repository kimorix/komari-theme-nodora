import { useState } from "react";
import { CalendarClock, Clock3, Cpu } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { OsLogo, resolveOsInfo } from "@/components/ui/OsLogo";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { useMinuteClock } from "@/hooks/useClock";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import {
  CLOCK_TIME_WITH_SECONDS_FORMATTER,
  formatBytes,
  formatExpireDays,
  formatUptimeDays,
  joinDisplayParts,
  parseTags,
} from "@/utils/format";
import { getDisplayRegionCode } from "@/utils/geo";
import { InstanceSwitcher } from "./InstanceSwitcher";
import { IpProfileEntry } from "@/features/ip-profile/IpProfileSheet";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { HeroRouteStrip } from "@/features/nodes/badges/CarrierRouteBadge";
import {
  isCarrierRouteTag,
  resolveCarrierRoutes,
  type CarrierRoute,
} from "@/features/ping/carrierRoutes";
import { stripStreamCheck } from "@/features/ip-profile/streamCheck";

/**
 * 详情页三网线路 C 版「极简横排」:一行横排,电信｜联通｜移动三段细竖线分隔,去回同线只显示一次 + 「双向」标。
 * 桌面放在主信息卡标签下,手机放在规格行下;没有路线(或开关关闭)时不渲染。
 */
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


/** 详情页主信息卡：旗帜 + 节点名 + 在线呼吸点 + 系统 / 规格 / 标签 / 到期 / 运行时长。 */
export function InstanceHero({ uuid }: { uuid: string }) {
  const now = useMinuteClock();
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const themeSettings = useThemeSettings();
  // 桌面/手机两套 Hero 只挂载当前视口的一套（另一套不挂载、不执行 hooks）；
  // 切换器下拉状态由父级持有、跨视口不丢，画像入口状态本就在 URL 参数里、两套共用。
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  if (!meta) {
    return null;
  }
  const showIpProfile = themeSettings.isReady && themeSettings.showIpProfile;

  const name = meta.name?.trim() || uuid;
  const online = metrics?.online ?? null;
  const status = online === true ? "online" : online === false ? "offline" : "unknown";
  const statusLabel = online === true ? "在线" : online === false ? "离线" : "状态未知";
  const uptime = metrics ? formatUptimeDays(metrics.uptime) : null;
  const uptimeLabel =
    uptime && uptime.unit ? `已运行 ${uptime.value} ${uptime.unit}` : null;
  const os = resolveOsInfo(meta.os);
  const osLabel = joinDisplayParts([os?.name || meta.os || null, meta.arch || null]);
  const spec = joinDisplayParts([
    meta.cpu_cores > 0 ? `${meta.cpu_cores} 核` : null,
    meta.mem_total > 0 ? formatBytes(meta.mem_total) : metrics?.ramTotal ? formatBytes(metrics.ramTotal) : null,
    meta.disk_total > 0 ? formatBytes(meta.disk_total) : metrics?.diskTotal ? formatBytes(metrics.diskTotal) : null,
  ]);
  const allTags = parseTags(meta.tags);
  // 备注末尾可能带流媒体检测标记块（见 utils/streamCheck），显示与关键词识别前先剥掉。
  const remark = stripStreamCheck(meta.public_remark).trim();
  const carrierRoutes =
    themeSettings.isReady && themeSettings.showCarrierRoutes
      ? resolveCarrierRoutes({
          tags: allTags.map((tag) => tag.label),
          remark,
          override: themeSettings.multiPingNodeRoutes[uuid],
        })
      : [];
  // 与首页卡片一致:路线单独成区后,纯路线标签不再作为普通标签重复显示。
  const tags =
    carrierRoutes.length > 0 ? allTags.filter((tag) => !isCarrierRouteTag(tag.label)) : allTags;
  const expire = formatExpireDays(meta.expired_at, now);
  const expireLabel =
    expire.tone === "none"
      ? null
      : expire.tone === "long"
        ? "长期有效"
        : expire.value === "已过期"
          ? "已过期"
          : expire.value === "今日"
            ? "今日到期"
            : `${expire.value} 天后到期`;
  const regionCode = meta.region ? getDisplayRegionCode(meta.region) : null;
  const updatedAt =
    metrics && metrics.updatedAt > 0 ? CLOCK_TIME_WITH_SECONDS_FORMATTER.format(metrics.updatedAt) : null;

  const updatedCaption = online === false ? "最后上报" : "最近更新";

  // 手机端规格文本:与现状 chip 文案不同,带“内存/磁盘”单位、KVM 大写。
  const specTextA = joinDisplayParts([
    meta.cpu_cores > 0 ? `${meta.cpu_cores} 核` : null,
    meta.mem_total > 0 ? `${formatBytes(meta.mem_total)} 内存` : metrics?.ramTotal ? `${formatBytes(metrics.ramTotal)} 内存` : null,
    meta.disk_total > 0 ? `${formatBytes(meta.disk_total)} 磁盘` : metrics?.diskTotal ? `${formatBytes(metrics.diskTotal)} 磁盘` : null,
    meta.virtualization ? meta.virtualization.toUpperCase() : null,
  ]);

  return (
    <section className="instance-hero" aria-label={`${name} 概览`}>
      {/* 桌面/手机只挂载当前视口的一套，另一套不挂载（不用 CSS display:none 藏另一套）。 */}
      {!isMobile ? (
      <div className="instance-hero-main">
        <div className="instance-hero-flag" title={regionCode ?? undefined}>
          <Flag region={meta.region} size={22} />
        </div>
        <div className="instance-hero-copy">
          <div className="instance-hero-title-row">
            <h2 className="instance-hero-name">{name}</h2>
            <span className="instance-status-pill" data-status={status}>
              <span className="instance-status-dot" aria-hidden />
              {statusLabel}
            </span>
            <InstanceSwitcher currentUuid={uuid} open={switcherOpen} onOpenChange={setSwitcherOpen} />
          </div>
          {remark && <p className="instance-hero-remark">{remark}</p>}
          <div className="instance-hero-chips">
            {osLabel && (
              <span className="instance-chip">
                <OsLogo value={meta.os} size={13} decorative />
                {osLabel}
              </span>
            )}
            {spec && (
              <span className="instance-chip">
                <Cpu size={12} strokeWidth={2} aria-hidden />
                {spec}
              </span>
            )}
            {meta.virtualization && <span className="instance-chip">{meta.virtualization}</span>}
            {meta.group?.trim() && <span className="instance-chip">{meta.group.trim()}</span>}
            {tags.map((tag) => (
              <span key={tag.label} className="instance-chip is-tag" data-tag={tag.color}>
                {tag.label}
              </span>
            ))}
            {expireLabel && (
              <span className="instance-chip is-expire" data-tone={expire.tone}>
                <CalendarClock size={12} strokeWidth={2} aria-hidden />
                {expireLabel}
              </span>
            )}
            {showIpProfile && <IpProfileEntry ipv4={meta.ipv4} ipv6={meta.ipv6} remark={meta.public_remark} />}
          </div>
          <InstanceHeroRoutes routes={carrierRoutes} />
        </div>
      </div>
      ) : (
      <div className="instance-hero-m">
        {/* 名称、状态、在线与到期已在上方面板，这里只放那边没有的信息。 */}
        <p className="instance-hero-m-meta">{joinDisplayParts([osLabel, specTextA])}</p>
        {remark && <p className="instance-hero-remark">{remark}</p>}
        <InstanceHeroRoutes routes={carrierRoutes} />
        <div className="instance-hero-m-actions">
          <span className="instance-hero-m-updated tabular">
            {updatedCaption} {updatedAt ?? "—"}
          </span>
          {showIpProfile && <IpProfileEntry ipv4={meta.ipv4} ipv6={meta.ipv6} remark={meta.public_remark} />}
        </div>
      </div>
      )}
      {!isMobile && (
        <dl className="instance-hero-aside">
          {uptimeLabel && (
            <div>
              <dt>运行时长</dt>
              <dd>{uptimeLabel.replace("已运行 ", "")}</dd>
            </div>
          )}
          <div>
            <dt>{updatedCaption}</dt>
            <dd className="tabular">
              <Clock3 size={12} strokeWidth={2} aria-hidden />
              {updatedAt ?? "—"}
            </dd>
          </div>
        </dl>
      )}
      {online === false && !isMobile && (
        <p className="instance-hero-offline" role="status">
          节点当前离线，以下展示最近一次上报的缓存数据。
        </p>
      )}
    </section>
  );
}
