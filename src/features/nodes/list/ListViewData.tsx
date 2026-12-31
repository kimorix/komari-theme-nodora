import * as React from "react";
import { NavLink } from "react-router";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import { CarrierRouteBadge } from "@/features/nodes/badges/CarrierRouteBadge";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import {
  Bar,
  LossText,
  pingRowsOf,
  QuotaBar,
  StatusDot,
  TagChips,
  type PingRow,
} from "@/features/nodes/cards/shared";
import {
  LatencyDot,
  quotaParts,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
} from "@/features/nodes/cards/styledReadings";
import { inkVar, uptimeInkTone } from "@/features/nodes/model/metricTone";
import { formatUptimePercent, type UptimeSummary } from "@/features/nodes/model/uptime";
import { formatBytes, type ByteRateDisplay } from "@/utils/format";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { SCROLL_ANCHOR_ATTR } from "@/utils/scrollAnchor";
import { PHONE_LIST_QUERY, PhoneList } from "./PhoneList";
import { rowTrafficView } from "./rowTraffic";
import { styledRowLabel } from "./styledRowLabel";
import { useDailyTrafficLookup, type RowTraffic } from "@/features/traffic/hooks/useDailyTraffic";
import type { NodeListProps, NodeListRowProps } from "./listTypes";
import "@/features/nodes/cards/styles/styled-ip-badges.css";
import "@/features/nodes/list/styles/styled-list-data.css";

/**
 * 列表 · 数据风格（设计稿 LTB，Linear 式两行行）：主信息一行、身份信息第二行；六列
 * 节点 | 资源 | 实时·累计 | 今日·本期额度 | 延迟 | 可用·在线·续费。
 * 整行是去详情页的链接（与经典列表一致），行内不再放按钮，避免嵌套可点元素。
 */
export function ListViewData(props: NodeListProps) {
  const narrow = useMediaQuery(PHONE_LIST_QUERY);
  return narrow ? <PhoneList {...props} /> : <WideList {...props} />;
}

function WideList({ uuids, showCosts, showTodayTraffic, hiddenUuids }: NodeListProps) {
  const trafficOf = useDailyTrafficLookup();
  return (
    <div className="sc-card ld-list">
      <div className="ld-head" aria-hidden>
        <span>节点</span>
        <span>资源</span>
        <span>实时 · 累计</span>
        <span>{showTodayTraffic ? "今日 · 本期额度" : "本期额度"}</span>
        <span>延迟 ms</span>
        <span className="is-r">可用 · 在线 · 续费</span>
      </div>
      {uuids.map((uuid) => (
        <ListRowData
          key={uuid}
          uuid={uuid}
          showCosts={showCosts}
          dimmed={hiddenUuids.has(uuid)}
          daily={showTodayTraffic ? trafficOf(uuid) : null}
        />
      ))}
    </div>
  );
}

const ListRowData = React.memo(function ListRowData({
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
    return <div className="ld-row is-loading" aria-busy />;
  }
  const { node, carrierRoutes, isOffline, osName, cardFooterTags } = model;
  const ping = pingRowsOf(model)[0];
  const hasChips =
    node.ipv4 || node.ipv6 || cardFooterTags.length > 0 || carrierRoutes.length > 0;

  return (
    <NavLink viewTransition
      ref={cardRef}
      to={`/instance/${encodeURIComponent(uuid)}`}
      {...{ [SCROLL_ANCHOR_ATTR]: uuid }}
      className={clsx("ld-row", isOffline && "is-offline", dimmed && "is-dimmed")}
      title={`${node.name} · ${osName}`}
      aria-label={styledRowLabel({ model, ping, uptime, offlineBadge: offline?.compactBadge })}
    >
      <div className="ld-id">
        <div className="ld-nm">
          <StatusDot offline={isOffline} />
          <Flag region={node.region} size={14} decorative />
          <span className="ld-name" title={node.name}>
            {node.name}
          </span>
          {offline && <OfflineBadge display={offline} variant="compact" />}
        </div>
        <div className="ld-sub">
          <span>{osName}</span>
          {/* “/”只用在系统名（文字）与后面的胶囊之间，胶囊与胶囊之间不再补分隔符。 */}
          {hasChips && <span className="ld-sep">/</span>}
          {/* 整行是链接：V4/V6 只出静态胶囊（同一组件、同一样式），不嵌按钮。 */}
          <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} interactive={false} />
          {/* 标签胶囊与 V4/V6、路线同在节点名下面这条标签行（DESIGN §4.8），节点名一行只放名字和状态，
              长名字能完整露出；行放不下时胶囊整枚换行（.ld-sub 是 flex-wrap），不从字中间裁。 */}
          <TagChips tags={cardFooterTags} max={2} />
          {carrierRoutes.length > 0 && <CarrierRouteBadge routes={carrierRoutes} />}
        </div>
      </div>

      <div className="ld-res">
        {resourcesOf(model).map((metric) => (
          <div key={metric.key} className="ld-g">
            <span className="ld-gk">{metric.label}</span>
            <ResourceValue metric={metric} stale={isOffline} />
            <Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />
          </div>
        ))}
      </div>

      <div className="ld-io">
        <span className="cc-up" aria-hidden>
          ↑
        </span>
        <b className="sc-num">{rateText(model.upRate, isOffline)}</b>
        <span className="ld-t">{formatBytes(node.cumulative.up)}</span>
        <span className="cc-dn" aria-hidden>
          ↓
        </span>
        <b className="sc-num">{rateText(model.downRate, isOffline)}</b>
        <span className="ld-t">{formatBytes(node.cumulative.down)}</span>
      </div>

      <QuotaCell model={model} daily={daily} />
      <PingCell ping={ping} stale={isOffline} />
      <StatusCell model={model} uptime={uptime} price={showCosts ? model.renewalPrice : null} />
    </NavLink>
  );
});

function rateText({ value, unit }: ByteRateDisplay, stale: boolean): string {
  return stale ? "—" : `${value} ${unit}`;
}

function QuotaCell({ model, daily }: { model: ReadyCardModel; daily: RowTraffic | null }) {
  const { traffic, trafficReset, isOffline } = model;
  const { used, limit } = quotaParts(traffic);
  const usage = daily && rowTrafficView(daily);
  return (
    <div className="ld-qt">
      <div className="ld-qh">
        <span>
          {usage && <>今日 <b>{usage.today.total}</b> {usage.compare}</>}
        </span>
        <span>{`${used} / ${limit}`}</span>
      </div>
      <QuotaBar fraction={traffic.fraction} stale={isOffline} />
      <div className="ld-qh is-sub">
        <span>{usage?.yesterdayReady && `昨日 ${usage.yesterday.total}`}</span>
        <span>{trafficReset?.label ?? traffic.typeLabel}</span>
      </div>
    </div>
  );
}

function PingCell({ ping, stale }: { ping: PingRow | undefined; stale: boolean }) {
  if (!ping) {
    return (
      <div className="ld-p3">
        <div className="ld-p3r">
          <span className="ld-t">未绑定</span>
        </div>
      </div>
    );
  }
  return (
    <div className="ld-p3">
      <div className="ld-p3r">
        <span title={ping.label}>
          <LatencyDot latency={ping.latency} stale={stale} />
          <b className="sc-num">
            {stale || ping.latency == null ? "—" : Math.round(ping.latency)}
          </b>
        </span>
      </div>
      <div className="ld-t">
        丢包 <LossText loss={stale ? null : ping.loss} />
      </div>
    </div>
  );
}

interface StatusCellProps {
  model: ReadyCardModel;
  uptime: UptimeSummary | null;
  price: string | null;
}

function StatusCell({ model, uptime, price }: StatusCellProps) {
  const { expire, expireColor } = model;
  return (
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
        在线 <b className="sc-num">{model.uptime.value}</b> {model.uptime.unit}
      </div>
      <div>
        {price && <span className="ld-price">{price} · </span>}
        到期{" "}
        <b className="sc-num" style={{ color: expireColor }}>
          {expire.value}
        </b>{" "}
        {expire.unit}
      </div>
    </div>
  );
}
