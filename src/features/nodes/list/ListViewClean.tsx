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
import {
  Bar,
  carrierShort,
  LossText,
  Pct,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  TagChips,
  useStyledCard,
} from "@/features/nodes/cards/shared";

/**
 * 列表 · 清爽风格（设计稿 LTA“稳健改良”）：保留经典列表的表格与列顺序
 * 节点 | 系统 | CPU | 内存 | 磁盘 | 负载 | 实时 | 流量 | 延迟 | 在线 / 到期，
 * 去掉系统图标与指标图标，固定列宽、数字右对齐、表头与数字同侧对齐。
 * 整行是去详情页的链接（与经典列表一致），行内不放按钮；今日 / 昨日流量按整张列表批量查一次。
 * 窄桌面按 系统 → 负载 的顺序让位，再窄则整表横向滚动、节点列吸附（styled-cards-clean2.css）。
 */
export function ListViewClean({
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
    <div className="sc-card lt-wrap">
      <div className="lt-list">
        <div className="lt-head" aria-hidden>
          <span className="lt-c-node">节点</span>
          <span className="lt-c-os">系统</span>
          <span className="is-r">CPU</span>
          <span className="is-r">内存</span>
          <span className="is-r">磁盘</span>
          <span className="is-r lt-c-load">负载</span>
          <span>实时</span>
          <span>流量</span>
          <span>延迟 · 丢包</span>
          <span className="is-r">在线 / 到期</span>
        </div>
        {uuids.map((uuid) => (
          <ListRowClean
            key={uuid}
            uuid={uuid}
            showCosts={showCosts}
            dimmed={hiddenUuids.has(uuid)}
            today={todayByUuid.get(uuid) ?? null}
            yesterday={yesterdayByUuid?.[uuid] ?? null}
          />
        ))}
      </div>
    </div>
  );
}

const ListRowClean = memo(function ListRowClean({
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
    return <div className="lt-row is-loading" aria-busy />;
  }
  const { node, traffic, trafficReset, expire, expireColor, uptime: onlineFor, renewalPrice, loadFraction, upRate, downRate, isOffline, osName, footerTags } = model;
  const stale = isOffline;
  const rows = pingRowsOf(model);
  const multi = rows.length === 3;
  const todayReady = today?.hasSamples === true;
  const yStat = yesterday?.stat;
  const yesterdayReady = yStat?.hasSamples === true;
  const price = showCosts ? renewalPrice : null;
  const quotaTitle = `本期额度 ${traffic.detail} · 剩余 ${traffic.remainingLabel}${trafficReset ? ` · ${trafficReset.label}` : ""}`;
  const pct = (v: number) => `${Math.round(v)}%`;
  // 整行是一个链接，读屏只读 aria-label：把一行的要点读全（与经典 / 数据列表同一做法）。
  const rowLabel = [
    node.name,
    isOffline ? (offline?.compactBadge ?? "离线") : "在线",
    `系统 ${osName}`,
    `CPU ${pct(node.cpuPct)}`,
    `内存 ${pct(node.ramPct)}`,
    `磁盘 ${pct(node.diskPct)}`,
    `负载 ${node.load1.toFixed(2)}`,
    stale ? "上行 —" : `上行 ${upRate.value}${upRate.unit}`,
    stale ? "下行 —" : `下行 ${downRate.value}${downRate.unit}`,
    `流量 ${traffic.detail}`,
    rows.length > 0
      ? `延迟 ${rows.map((row) => `${multi ? row.label : ""}${stale || row.latency == null ? "—" : `${Math.round(row.latency)}ms`}`).join(" ")}`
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
      className={clsx("lt-row", isOffline && "is-offline", dimmed && "is-dimmed")}
      title={`${node.name} · ${osName}`}
      aria-label={rowLabel}
    >
      <div className="lt-c-node lt-id">
        <div className="lt-nm">
          <Flag region={node.region} size={14} decorative />
          <span className="lt-name" title={node.name}>{node.name}</span>
          <StatusDot offline={isOffline} />
        </div>
        <div className="lt-sub">
          {offline ? <OfflineBadge display={offline} variant="compact" /> : price ? <span className="lt-price">{price}</span> : null}
          {offline && price && <span className="lt-price">{price}</span>}
          {/* V4/V6 与经典一样进标签行（不进名字行，免得长节点名被截成“HongKong…”）。整行是链接，只出静态胶囊
              （同一组件、同一样式），不嵌按钮；有胶囊时节点列只够一枚标签，只露 1 枚 + “+N”（全部标签在 title 里）。 */}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} interactive={false} />
          <TagChips tags={footerTags} max={node.ipv4 || node.ipv6 ? 1 : 2} />
        </div>
      </div>

      <span className="lt-c-os lt-os" title={osName}>{osName}</span>

      <Gauge value={node.cpuPct} fraction={node.cpuPct / 100} color="var(--progress-cpu)" stale={stale} />
      <Gauge value={node.ramPct} fraction={node.ramPct / 100} color="var(--progress-memory)" stale={stale} />
      <Gauge value={node.diskPct} fraction={node.diskPct / 100} color="var(--progress-disk)" stale={stale} />
      <div className="lt-g lt-c-load">
        <b className={clsx("sc-num", stale && "is-stale")}>{node.load1.toFixed(2)}</b>
        <Bar fraction={loadFraction} color="var(--progress-load)" stale={stale} />
      </div>

      <div className="lt-two">
        <span className="cc-up" aria-hidden>↑</span>
        {stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{upRate.value}<small>{upRate.unit}</small></b>}
        <span className="cc-dn" aria-hidden>↓</span>
        {stale ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{downRate.value}<small>{downRate.unit}</small></b>}
      </div>

      <div className="lt-traffic" title={quotaTitle}>
        <div className="lt-two">
          <span>累计</span>
          <b className="sc-num is-l">↑{formatBytes(node.cumulativeUp)} ↓{formatBytes(node.cumulativeDown)}</b>
          <span>当期</span>
          <b className="sc-num is-l">↑{formatBytes(node.trafficUp)} ↓{formatBytes(node.trafficDown)}</b>
          <span>今日</span>
          <b className="sc-num">
            {todayReady ? formatBytes(today.trafficUp + today.trafficDown) : "—"}
            {todayReady && yesterdayReady && (
              <>
                {" "}
                <TrafficCompareBadge
                  today={today.trafficUp + today.trafficDown}
                  yesterday={yStat.trafficUp + yStat.trafficDown}
                  incomplete={yesterday?.incomplete === true}
                />
              </>
            )}
          </b>
          <span>昨日</span>
          <b className="sc-num is-l">{yesterdayReady ? formatBytes(yStat.trafficUp + yStat.trafficDown) : "—"}</b>
        </div>
        <QuotaBar fraction={traffic.fraction} stale={stale} />
      </div>

      <div className="lt-ping">
        {rows.length === 0 ? (
          <span className="lt-muted">未绑定</span>
        ) : multi ? (
          rows.map((row) => (
            <span key={row.key} className="lt-ping-r" title={row.label}>
              <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(row.latency) }} aria-hidden />
              <span className="lt-muted">{carrierShort(row.label)}</span>
              <b className={clsx("sc-num", (stale || row.latency == null) && "is-muted")}>
                {stale || row.latency == null ? "—" : <>{Math.round(row.latency)}<small>ms</small></>}
              </b>
              <LossText loss={stale ? null : row.loss} />
            </span>
          ))
        ) : (
          <>
            <span className="lt-ping-r">
              <span className="sc-lat-dot" style={{ background: stale ? "var(--progress-bg)" : latencyHeatColor(rows[0].latency) }} aria-hidden />
              <span className="lt-muted">延迟</span>
              <b className={clsx("sc-num", (stale || rows[0].latency == null) && "is-muted")}>
                {stale || rows[0].latency == null ? "—" : <>{Math.round(rows[0].latency)}<small>ms</small></>}
              </b>
            </span>
            <span className="lt-ping-r">
              <span className="sc-lat-dot is-blank" aria-hidden />
              <span className="lt-muted">丢包</span>
              <LossText loss={stale ? null : rows[0].loss} />
            </span>
          </>
        )}
      </div>

      <div className="lt-two lt-life">
        {/* 24h 胶囊开关关掉时 uptime 为 null，整行不显示（不留“— 24h”）。 */}
        {uptime && (
          <>
            <span>24h</span>
            <b className="sc-num" style={{ color: inkVar(uptimeInkTone(uptime.uptimePct)) }}>
              {formatUptimePercent(uptime.uptimePct)}
            </b>
          </>
        )}
        <span>在线</span>
        {isOffline ? <b className="sc-num is-muted">—</b> : <b className="sc-num">{onlineFor.value}<small>{onlineFor.unit}</small></b>}
        <span>到期</span>
        <b className="sc-num" style={{ color: expireColor }}>{expire.value}<small>{expire.unit}</small></b>
      </div>
    </Link>
  );
});

function Gauge({ value, fraction, color, stale }: { value: number; fraction: number; color: string; stale: boolean }) {
  return (
    <div className="lt-g">
      <Pct value={value} stale={stale} />
      <Bar fraction={fraction} color={color} stale={stale} />
    </div>
  );
}
