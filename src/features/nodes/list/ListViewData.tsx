import "@/features/nodes/cards/styled-cards-entry";
import { memo, useMemo } from "react";
import { Link } from "react-router";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { useMinuteClock } from "@/hooks/useClock";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useYesterdayTrafficStats } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { type WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { formatBytes } from "@/utils/format";
import { formatUptimePercent } from "@/features/nodes/model/uptime";
import { inkVar, latencyHeatColor, uptimeInkTone } from "@/features/nodes/model/metricTone";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import {
  Bar,
  LossText,
  Pct,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  TagChips,
  useStyledCard,
  worstLoss,
} from "@/features/nodes/cards/shared";

/**
 * 列表 · 数据风格（设计稿 LTB，Linear 式两行行）：主信息一行、身份信息第二行；六列
 * 节点 | 资源 | 实时·累计 | 今日·本期额度 | 三网延迟 | 可用·在线·续费。
 * 整行是去详情页的链接（与经典列表一致），行内不再放按钮，避免嵌套可点元素。
 * 今日 / 昨日流量与经典列表一样按整张列表批量查一次。
 */
export function ListViewData({
  uuids,
  showCosts,
  hiddenUuids,
}: {
  uuids: string[];
  showCosts: boolean;
  hiddenUuids: ReadonlySet<string>;
}) {
  const now = useMinuteClock();
  const todayQuery = useTodayTrafficStats(uuids, now, "summary");
  const yesterdayQuery = useYesterdayTrafficStats(uuids);
  const todayByUuid = useMemo(
    () => new Map(todayQuery.data?.rows.map((row) => [row.uuid, row] as const)),
    [todayQuery.data?.rows],
  );
  const yesterdayByUuid = yesterdayQuery.data?.byUuid;
  return (
    <div className="sc-card ld-list">
      <div className="ld-head" aria-hidden>
        <span>节点</span>
        <span>资源</span>
        <span>实时 · 累计</span>
        <span>今日 · 本期额度</span>
        <span>延迟 ms</span>
        <span className="is-r">可用 · 在线 · 续费</span>
      </div>
      {uuids.map((uuid) => (
        <ListRowData
          key={uuid}
          uuid={uuid}
          showCosts={showCosts}
          dimmed={hiddenUuids.has(uuid)}
          today={todayByUuid.get(uuid) ?? null}
          yesterday={yesterdayByUuid?.[uuid] ?? null}
        />
      ))}
    </div>
  );
}

const ListRowData = memo(function ListRowData({
  uuid,
  showCosts,
  dimmed,
  today,
  yesterday,
}: {
  uuid: string;
  showCosts: boolean;
  dimmed: boolean;
  today: TodayTrafficStat | null;
  yesterday: WindowTrafficResult | null;
}) {
  // 列表视图首页 Ping 按单任务拉取（resolveHomepagePingRequestMode 只给 大卡 / 小卡 / 分栏 拉三网），
  // 这里也只读单任务；否则三网行永远停在 pending，显示成一列“任 —”（截图审查发现）。
  const { model, offline, uptime, cardRef } = useStyledCard(uuid, { includeMultiPing: false, todayTraffic: false });
  if (!model.node) {
    return <div className="ld-row is-loading" aria-busy />;
  }
  const { node, traffic, trafficReset, carrierRoutes, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, cardFooterTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const loss = worstLoss(rows);
  const todayReady = today?.hasSamples === true;
  const yStat = yesterday?.stat;
  const yesterdayReady = yStat?.hasSamples === true;
  const [used, limit] = traffic.detail.split(" / ");
  // 整行是一个链接，读屏只读 aria-label：与经典列表一样把一行的要点读全，而不是只读节点名。
  const pct = (v: number) => `${Math.round(v)}%`;
  const rowLabel = [
    node.name,
    isOffline ? (offline?.compactBadge ?? "离线") : "在线",
    `CPU ${pct(node.cpuPct)}`,
    `内存 ${pct(node.ramPct)}`,
    `磁盘 ${pct(node.diskPct)}`,
    `负载 ${node.load1.toFixed(2)}`,
    stale ? "上行 —" : `上行 ${upRate.value}${upRate.unit}`,
    stale ? "下行 —" : `下行 ${downRate.value}${downRate.unit}`,
    `流量 ${traffic.detail}`,
    rows.length > 0
      ? `延迟 ${rows.map((row) => `${rows.length === 3 ? row.label : ""}${stale || row.latency == null ? "—" : `${Math.round(row.latency)}ms`}`).join(" ")}`
      : "延迟 未绑定",
    uptime ? `24 小时可用 ${formatUptimePercent(uptime.uptimePct)}` : null,
    `运行 ${onlineFor.value}${onlineFor.unit}`,
    `到期 ${expire.value}${expire.unit}`,
    "查看详情",
  ]
    .filter(Boolean)
    .join("，");

  return (
    <Link
      ref={cardRef}
      to={`/instance/${encodeURIComponent(uuid)}`}
      {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
      className={clsx("ld-row", isOffline && "is-offline", dimmed && "is-dimmed")}
      title={`${node.name} · ${osName}`}
      aria-label={rowLabel}
    >
      <div className="ld-id">
        <div className="ld-nm">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={14} decorative />
          <span className="ld-name" title={node.name}>{node.name}</span>
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        <div className="ld-sub">
          <span>{osName}</span>
          {/* “/”只用在系统名（文字）与后面的胶囊之间，胶囊与胶囊之间不再补分隔符。 */}
          {(node.ipv4 || node.ipv6 || cardFooterTags.length > 0 || carrierRoutes.length > 0) && (
            <span className="ld-sep">/</span>
          )}
          {/* 整行是链接：V4/V6 只出静态胶囊（同一组件、同一样式），不嵌按钮。 */}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} interactive={false} />
          {/* 标签胶囊与 V4/V6、路线同在节点名下面这条标签行（DESIGN §4.8），节点名一行只放名字和状态，
              长名字能完整露出；行放不下时胶囊整枚换行（.ld-sub 是 flex-wrap），不从字中间裁。 */}
          <TagChips tags={cardFooterTags} max={2} />
          {carrierRoutes.length > 0 && <CarrierRouteBadge routes={carrierRoutes} />}
        </div>
      </div>

      <div className="ld-res">
        <Gauge label="CPU" value={node.cpuPct} fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale} />
        <Gauge label="内存" value={node.ramPct} fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale} />
        <Gauge label="磁盘" value={node.diskPct} fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale} />
        <div className="ld-g">
          <span className="ld-gk">负载</span>
          <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
          <Bar fraction={loadFraction} color="var(--progress-load)" stale={stale} />
        </div>
      </div>

      <div className="ld-io">
        <span className="cc-up" aria-hidden>↑</span>
        <b className="sc-num">{stale ? "—" : `${upRate.value} ${upRate.unit}`}</b>
        <span className="ld-t">{formatBytes(node.cumulativeUp)}</span>
        <span className="cc-dn" aria-hidden>↓</span>
        <b className="sc-num">{stale ? "—" : `${downRate.value} ${downRate.unit}`}</b>
        <span className="ld-t">{formatBytes(node.cumulativeDown)}</span>
      </div>

      <div className="ld-qt">
        <div className="ld-qh">
          <span>
            今日 <b>{todayReady ? formatBytes(today.trafficUp + today.trafficDown) : "—"}</b>{" "}
            {todayReady && yesterdayReady && (
              <TrafficCompareBadge
                today={today.trafficUp + today.trafficDown}
                yesterday={yStat.trafficUp + yStat.trafficDown}
                incomplete={yesterday?.incomplete === true}
              />
            )}
          </span>
          <span>{`${used} / ${limit}`}</span>
        </div>
        <QuotaBar fraction={traffic.fraction} stale={stale} />
        <div className="ld-qh is-sub">
          <span>昨日 {yesterdayReady ? formatBytes(yStat.trafficUp + yStat.trafficDown) : "—"}</span>
          <span>{trafficReset?.label ?? traffic.typeLabel}</span>
        </div>
      </div>

      <div className="ld-p3">
        <div className="ld-p3r">
          {rows.length === 0 ? (
            <span className="ld-t">未绑定</span>
          ) : (
            rows.map((row) => (
              <span key={row.key} title={row.label}>
                <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(row.latency) }} aria-hidden />
                {rows.length === 3 && <span className="ld-t">{row.short}</span>}
                <b className="sc-num">{stale || row.latency == null ? "—" : Math.round(row.latency)}</b>
              </span>
            ))
          )}
        </div>
        {rows.length > 0 && (
          <div className="ld-t">
            丢包 <LossText loss={stale ? null : (loss?.loss ?? null)} />
            {rows.length === 3 && loss && (loss.loss ?? 0) > 0 && !stale ? `（${loss.label}）` : ""}
          </div>
        )}
      </div>

      <div className="ld-st">
        <div>
          {/* 24h 胶囊开关关掉时 uptime 为 null，整段不显示（不留“— 24h”）。 */}
          {uptime && (
            <>
              <b className="sc-num" style={{ color: inkVar(uptimeInkTone(uptime.uptimePct)) }}>
                {formatUptimePercent(uptime.uptimePct)}
              </b>{" "}
              24h ·{" "}
            </>
          )}
          在线 <b className="sc-num">{onlineFor.value}</b> {onlineFor.unit}
        </div>
        <div>
          {showCosts && renewalPrice && <span className="ld-price">{renewalPrice} · </span>}
          到期 <b className="sc-num" style={{ color: expireColor }}>{expire.value}</b> {expire.unit}
        </div>
      </div>
    </Link>
  );
});

function Gauge({
  label,
  value,
  fraction,
  color,
  stale,
}: {
  label: string;
  value: number;
  fraction: number;
  color: string;
  stale: boolean;
}) {
  return (
    <div className="ld-g">
      <span className="ld-gk">{label}</span>
      <Pct value={value} stale={stale} />
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}
