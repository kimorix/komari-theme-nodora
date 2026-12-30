// 数据风格的“账本”分区：标签 | 条 / 折线 | 读数 | 明细。大卡与分栏摘要共用同一套行。
import type { ReactNode } from "react";
import { clsx } from "clsx";
import { isResetSoon } from "@/features/nodes/model/styledViews";
import { formatBytes } from "@/utils/format";
import {
  Bar,
  LossText,
  Ms,
  PingBars,
  QuotaBar,
  SectionHead,
  Spark,
  worstLoss,
  type PingRow,
} from "./shared";
import {
  quotaParts,
  Rate,
  resourcesOf,
  ResourceValue,
  type ReadyCardModel,
  type ResourceMetric,
} from "./styledReadings";

export const LAST_KNOWN = "最后已知值";
/** 丢包达到这个百分比起，分区标题旁的摘要用提醒色。 */
const LOSS_WARN_PERCENT = 1;

interface LedgerRowProps {
  label: string;
  labelTitle?: string;
  /** 第二格的条 / 折线 / 刻度；连接数没有图形，留空位。 */
  gauge?: ReactNode;
  value: ReactNode;
  valueTitle?: string;
  valueClassName?: string;
  detail: ReactNode;
  detailTitle?: string;
}

/**
 * 每个指标包一层 .sd-row：桌面是 display: contents（四个格子仍挂在整段的共享网格上）；
 * 手机 <640px 变成两行——上行“名称 · 数值 · 次要信息”，下行条 / 折线 / 三网柱占满整宽。
 */
export function LedgerRow({
  label,
  labelTitle,
  gauge,
  value,
  valueTitle,
  valueClassName,
  detail,
  detailTitle,
}: LedgerRowProps) {
  return (
    <div className="sd-row">
      <span className="sd-k" title={labelTitle}>
        {label}
      </span>
      {gauge ?? <span className="sd-g-none" aria-hidden />}
      <span className={clsx("sd-v", valueClassName)} title={valueTitle}>
        {value}
      </span>
      <span className="sd-d" title={detailTitle}>
        {detail}
      </span>
    </div>
  );
}

function ResourceDetail({ metric, cores }: { metric: ResourceMetric; cores: number }) {
  if (metric.key === "cpu") {
    return (
      <>
        <b>{cores}</b> 核
      </>
    );
  }
  if (metric.key === "load") {
    return "1 分钟均值";
  }
  return (
    <>
      <b>{metric.used}</b> / {metric.total}
    </>
  );
}

interface LedgerSectionProps {
  model: ReadyCardModel;
  rowsClassName?: string;
}

export function ResourceLedger({ model, rowsClassName }: LedgerSectionProps) {
  const { isOffline, node } = model;
  return (
    <>
      <SectionHead title="资源" aside={isOffline ? LAST_KNOWN : undefined} />
      <div className={clsx("sd-rows", rowsClassName)}>
        {resourcesOf(model).map((metric) => (
          <LedgerRow
            key={metric.key}
            label={metric.label}
            gauge={<Bar fraction={metric.fraction} color={metric.color} stale={isOffline} />}
            value={<ResourceValue metric={metric} stale={isOffline} />}
            detail={<ResourceDetail metric={metric} cores={node.cpu_cores || 0} />}
          />
        ))}
      </div>
    </>
  );
}

interface NetworkLedgerProps extends LedgerSectionProps {
  trend: ReadyCardModel["trafficTrend"];
  showConnections: boolean;
}

export function NetworkLedger({ model, rowsClassName, trend, showConnections }: NetworkLedgerProps) {
  const { node, upRate, downRate, isOffline } = model;
  return (
    <>
      <SectionHead title="网络" />
      <div className={clsx("sd-rows", rowsClassName)}>
        <LedgerRow
          label="上行"
          gauge={<Spark samples={trend.up} color="var(--traffic-up)" />}
          value={<Rate rate={upRate} stale={isOffline} />}
          detail={
            <>
              出站 <b>{formatBytes(node.trafficUp)}</b>
            </>
          }
        />
        <LedgerRow
          label="下行"
          gauge={<Spark samples={trend.down} color="var(--traffic-down)" />}
          value={<Rate rate={downRate} stale={isOffline} />}
          detail={
            <>
              入站 <b>{formatBytes(node.trafficDown)}</b>
            </>
          }
        />
        {showConnections && (
          <LedgerRow
            label="连接"
            value={
              <b className={clsx("sc-num", isOffline && "is-stale")}>
                {node.connectionsTcp.toLocaleString()}
                <small>TCP</small>
              </b>
            }
            detail={
              <>
                UDP <b>{node.connectionsUdp.toLocaleString()}</b>
              </>
            }
          />
        )}
      </div>
    </>
  );
}

interface QuotaLedgerProps extends LedgerSectionProps {
  valueClassName?: string;
  /** 接在“/ 上限”后面的补充，例如剩余量。 */
  detailExtra?: ReactNode;
  /** 本期之后的行。 */
  children: ReactNode;
}

export function QuotaLedger({
  model,
  rowsClassName,
  valueClassName,
  detailExtra,
  children,
}: QuotaLedgerProps) {
  const { traffic, trafficReset, isOffline } = model;
  const { used, limit, usedStyle } = quotaParts(traffic);
  return (
    <>
      <SectionHead
        title="流量额度"
        aside={trafficReset ? trafficReset.label : traffic.typeLabel}
        asideTone={isResetSoon(trafficReset?.label) ? "warn" : undefined}
      />
      <div className={clsx("sd-rows", rowsClassName)}>
        <LedgerRow
          label="本期"
          gauge={<QuotaBar fraction={traffic.fraction} stale={isOffline} />}
          value={
            <b className="sc-num" style={usedStyle}>
              {used}
            </b>
          }
          valueTitle={traffic.detail}
          valueClassName={valueClassName}
          detail={
            <>
              / {limit}
              {detailExtra}
            </>
          }
        />
        {children}
      </div>
    </>
  );
}

interface PingLedgerProps {
  rows: readonly PingRow[];
  rowsClassName?: string;
  stale: boolean;
  /** 标题旁写最重的丢包；没有丢包可说时退回 fallbackAside。 */
  showLoss?: boolean;
  fallbackAside?: string;
  labelOf?: (label: string) => string;
}

export function PingLedger({
  rows,
  rowsClassName,
  stale,
  showLoss = true,
  fallbackAside,
  labelOf = (label) => label,
}: PingLedgerProps) {
  if (rows.length === 0) {
    return null;
  }
  const multi = rows.length > 1;
  const worst = worstLoss(rows);
  const loss = showLoss ? (worst?.loss ?? 0) : 0;
  const lossText = `${multi ? worst?.label : ""}丢包 ${loss.toFixed(1)}%`;
  return (
    <>
      <SectionHead
        title={multi ? "三网" : "网络质量"}
        aside={loss > 0 ? lossText : fallbackAside}
        asideTone={loss >= LOSS_WARN_PERCENT ? "warn" : undefined}
      />
      <div className={clsx("sd-rows", rowsClassName)}>
        {rows.map((row) => (
          <LedgerRow
            key={row.key}
            label={labelOf(row.label)}
            labelTitle={row.label}
            gauge={<PingBars buckets={stale ? [] : row.buckets} />}
            value={<Ms value={row.latency} stale={stale} />}
            detail={
              <>
                丢包 <LossText loss={stale ? null : row.loss} />
              </>
            }
          />
        ))}
      </div>
    </>
  );
}
