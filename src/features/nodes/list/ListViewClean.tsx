import * as React from "react";
import { NavLink } from "react-router";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  Bar,
  LossText,
  Ms,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  TagChips,
  type PingRow,
} from "@/features/nodes/cards/shared";
import {
  LatencyDot,
  Rate,
  Reading,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
} from "@/features/nodes/cards/styledReadings";
import { inkVar, uptimeInkTone } from "@/features/nodes/model/metricTone";
import { formatUptimePercent, type UptimeSummary } from "@/features/nodes/model/uptime";
import { formatBytes } from "@/utils/format";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { PHONE_LIST_QUERY, PhoneList } from "./PhoneList";
import { rowTrafficView } from "./rowTraffic";
import { styledRowLabel } from "./styledRowLabel";
import { useDailyTrafficLookup, type RowTraffic } from "@/features/traffic/hooks/useDailyTraffic";
import type { NodeListProps, NodeListRowProps } from "./listTypes";
import "@/features/nodes/cards/styles/styled-cards-clean.css";
import "@/features/nodes/cards/styles/styled-ip-badges.css";
import "@/features/nodes/list/styles/styled-list-clean.css";

/**
 * 列表 · 清爽风格（设计稿 LTA“稳健改良”）：保留经典列表的表格与列顺序
 * 节点 | 系统 | CPU | 内存 | 磁盘 | 负载 | 实时 | 流量 | 延迟 | 在线 / 到期，
 * 去掉系统图标与指标图标，固定列宽、数字右对齐、表头与数字同侧对齐。
 * 整行是去详情页的链接（与经典列表一致），行内不放按钮；今日 / 昨日流量复用首页批量结果。
 * 窄桌面按 系统 → 负载 的顺序让位，≤960px 改用 PhoneList。
 */
export function ListViewClean(props: NodeListProps) {
  const narrow = useMediaQuery(PHONE_LIST_QUERY);
  return narrow ? <PhoneList {...props} /> : <WideList {...props} />;
}

function WideList({ uuids, showCosts, showTodayTraffic, hiddenUuids }: NodeListProps) {
  const trafficOf = useDailyTrafficLookup();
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
            daily={showTodayTraffic ? trafficOf(uuid) : null}
          />
        ))}
      </div>
    </div>
  );
}

const ListRowClean = React.memo(function ListRowClean({
  uuid,
  showCosts,
  dimmed,
  daily,
}: NodeListRowProps) {
  // 本列表只展示单任务，三网巡检由首页独立订阅。
  const { model, offline, uptime, cardRef } = useStyledCard(uuid, {
    includeMultiPing: false,
  });
  if (!model.node) {
    return <div className="lt-row is-loading" aria-busy />;
  }
  const { node, isOffline, osName } = model;
  const ping = pingRowsOf(model)[0];
  const price = showCosts && model.renewalPrice;

  return (
    <NavLink viewTransition
      ref={cardRef}
      to={`/instance/${encodeURIComponent(uuid)}`}
      {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
      className={clsx("lt-row", isOffline && "is-offline", dimmed && "is-dimmed")}
      title={`${node.name} · ${osName}`}
      aria-label={styledRowLabel({
        model,
        ping,
        uptime,
        offlineBadge: offline?.compactBadge,
        withOs: true,
      })}
    >
      <div className="lt-c-node lt-id">
        <div className="lt-nm">
          <Flag region={node.region} size={14} decorative />
          <span className="lt-name" title={node.name}>
            {node.name}
          </span>
          <StatusDot offline={isOffline} />
        </div>
        <div className="lt-sub">
          {offline && <OfflineBadge display={offline} variant="compact" />}
          {price && <span className="lt-price">{price}</span>}
          {/* V4/V6 与经典一样进标签行（不进名字行，免得长节点名被截断）。整行是链接，只出静态胶囊，
              不嵌按钮；有胶囊时节点列只够一枚标签，只露 1 枚 + “+N”（全部标签在 title 里）。 */}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} interactive={false} />
          <TagChips tags={model.footerTags} max={node.ipv4 || node.ipv6 ? 1 : 2} />
        </div>
      </div>

      <span className="lt-c-os lt-os" title={osName}>
        {osName}
      </span>

      {resourcesOf(model).map((metric) => (
        <div key={metric.key} className={clsx("lt-g", metric.key === "load" && "lt-c-load")}>
          <ResourceValue metric={metric} stale={isOffline} />
          <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
        </div>
      ))}

      <div className="lt-two">
        <span className="cc-up" aria-hidden>
          ↑
        </span>
        <Rate rate={model.upRate} stale={isOffline} />
        <span className="cc-dn" aria-hidden>
          ↓
        </span>
        <Rate rate={model.downRate} stale={isOffline} />
      </div>

      <TrafficCell model={model} daily={daily} />
      <div className="lt-ping">
        <PingCell ping={ping} stale={isOffline} />
      </div>
      <LifeCell model={model} uptime={uptime} />
    </NavLink>
  );
});

function TrafficCell({ model, daily }: { model: ReadyCardModel; daily: RowTraffic | null }) {
  const { node, traffic, trafficReset, isOffline } = model;
  const usage = daily && rowTrafficView(daily);
  const title = [
    `本期额度 ${traffic.detail}`,
    `剩余 ${traffic.remainingLabel}`,
    trafficReset?.label,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className="lt-traffic" title={title}>
      <div className="lt-two">
        <span>累计</span>
        <b className="sc-num is-l">
          ↑{formatBytes(node.cumulative.up)} ↓{formatBytes(node.cumulative.down)}
        </b>
        <span>当期</span>
        <b className="sc-num is-l">
          ↑{formatBytes(node.period.up)} ↓{formatBytes(node.period.down)}
        </b>
        {usage && (
          <>
            <span>今日</span>
            <b className="sc-num">
              {usage.today.total} {usage.compare}
            </b>
          </>
        )}
        {usage?.yesterdayReady && (
          <>
            <span>昨日</span>
            <b className="sc-num is-l">{usage.yesterday.total}</b>
          </>
        )}
      </div>
      <QuotaBar fraction={traffic.fraction} stale={isOffline} />
    </div>
  );
}

function PingCell({ ping, stale }: { ping: PingRow | undefined; stale: boolean }) {
  if (!ping) {
    return <span className="lt-muted">未绑定</span>;
  }
  return (
    <>
      <span className="lt-ping-r">
        <LatencyDot latency={ping.latency} stale={stale} />
        <span className="lt-muted">延迟</span>
        <Ms value={ping.latency} stale={stale} />
      </span>
      <span className="lt-ping-r">
        <span className="sc-lat-dot is-blank" aria-hidden />
        <span className="lt-muted">丢包</span>
        <LossText loss={stale ? null : ping.loss} />
      </span>
    </>
  );
}

function LifeCell({ model, uptime }: { model: ReadyCardModel; uptime: UptimeSummary | null }) {
  const { expire, expireColor, isOffline } = model;
  return (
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
      {isOffline ? <Reading value="—" unit="" /> : <Reading {...model.uptime} />}
      <span>到期</span>
      <b className="sc-num" style={{ color: expireColor }}>
        {expire.value}
        <small>{expire.unit}</small>
      </b>
    </div>
  );
}
