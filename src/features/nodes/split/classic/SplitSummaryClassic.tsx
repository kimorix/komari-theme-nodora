import * as React from "react";
import type { ReactNode } from "react";
import { clsx } from "clsx";
import {
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Network,
  type LucideIcon,
} from "lucide-react";
import { pingQualityOf } from "@/features/nodes/cards/pingQuality";
import { useStyledCard, type StyledCardProps } from "@/features/nodes/cards/shared";
import {
  resourceDetail,
  resourceReading,
  resourcesOf,
  type ReadyCardModel,
  type ResourceKey,
} from "@/features/nodes/cards/styledReadings";
import { useMetricColorsVersion } from "@/features/nodes/hooks/appliedPalette";
import { useQuotaDaily } from "@/features/nodes/split/useQuotaDaily";
import { MultiPingStatus } from "@/features/ping/MultiPingStatus";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { usePreferences } from "@/hooks/usePreferences";
import { ClassicFooter, FooterStat } from "./ClassicFooter";
import { ClassicHeader } from "./ClassicHeader";
import { MetricBar } from "./MetricBar";
import { PingHealth } from "./PingHealth";
import { QuotaDailyStats } from "./QuotaDailyStats";
import { TrafficQuota, trafficQuotaFillPercent } from "./TrafficQuota";
import { TrafficStat } from "./TrafficStat";

const RESOURCE_ICON: Record<ResourceKey, LucideIcon> = {
  cpu: Cpu,
  memory: MemoryStick,
  disk: HardDrive,
  load: Gauge,
};

/** 分栏摘要 · 经典风格：带小标题的分区，宽屏两列，读起来像一页摘要。 */
export const SplitSummaryClassic = React.memo(function SplitSummaryClassic({
  uuid,
  showTodayTraffic,
  showCosts,
}: StyledCardProps) {
  const { resolvedAppearance } = usePreferences();
  const { themeSettings, model, offline, uptime, cardRef, showConnections } = useStyledCard(uuid, {
    todayTraffic: false,
  });
  const daily = useQuotaDaily(uuid, model, showTodayTraffic);
  // 深浅色、自定义配色与单色开关都会改写 canvas 读到的 CSS 变量，却不改变绘制回调的入参：
  // 不拼进 key 的话，磁盘这种不常变的条会一直沿用旧色。
  const colorMode = themeSettings.monoMetrics ? "mono" : "color";
  const redrawKey = `${resolvedAppearance}:${useMetricColorsVersion()}:${colorMode}`;

  if (!model.node) {
    return (
      <div
        className="server-card animate-pulse is-sheet"
        style={{ minHeight: 438 }}
        aria-busy
      />
    );
  }
  const { node, traffic, homepagePingLines, isOffline } = model;
  const showMultiPing =
    !isOffline && homepagePingLines.length === HOMEPAGE_MULTI_PING_TASK_COUNT;

  return (
    <article ref={cardRef} className={clsx("server-card is-sheet", isOffline && "is-offline")}>
      <div className="server-card-content">
        <ClassicHeader
          model={model}
          offline={offline}
          uptime={uptime}
          showTodayTraffic={showTodayTraffic}
          expireInTagRow={isOffline || (themeSettings.isReady && themeSettings.showUptimeBadge)}
        />

        <div className="server-card-stack">
          <Section title="资源" aside={isOffline ? "最后已知" : undefined}>
            <Resources model={model} redrawKey={redrawKey} />
          </Section>

          <Section title="网络">
            <div className="card-metric-section server-traffic-section">
              <TrafficStat model={model} direction="up" redrawKey={redrawKey} />
              <TrafficStat model={model} direction="down" redrawKey={redrawKey} />
            </div>
          </Section>

          <Section title="流量额度">
            <TrafficQuota
              fillPercent={trafficQuotaFillPercent(traffic.fraction)}
              remainingLabel={traffic.remainingLabel}
              detail={traffic.detail}
              usageCompact={traffic.usageCompact}
              typeLabel={traffic.typeLabel}
              reset={model.trafficReset}
              cumulativeLabel={model.cumulativeLabel}
            />
            <QuotaDailyStats daily={daily} />
          </Section>

          {showConnections && (
            <Section title="连接">
              <div className="card-metric-section server-card-meta-grid">
                <Connections label="TCP 连接" count={node.connectionsTcp} />
                <Connections label="UDP 连接" count={node.connectionsUdp} />
              </div>
            </Section>
          )}

          <Section title="网络质量">
            {showMultiPing ? (
              <MultiPingStatus
                lines={homepagePingLines}
                density="large"
                className="card-metric-section"
              />
            ) : (
              <PingHealth {...pingQualityOf(model)} redrawKey={redrawKey} />
            )}
          </Section>
        </div>

        <ClassicFooter model={model} price={showCosts ? model.renewalPrice : null} />
      </div>
    </article>
  );
});

interface SectionProps {
  title: string;
  /** 标题右侧的弱化注记，例如离线时资源区的“最后已知”。 */
  aside?: string;
  children: ReactNode;
}

function Section({ title, aside, children }: SectionProps) {
  return (
    <section className="sheet-section" aria-label={title}>
      <h3 className="sheet-section-title">
        {title}
        {aside && <span className="sheet-section-aside">{aside}</span>}
      </h3>
      {children}
    </section>
  );
}

function Resources({ model, redrawKey }: { model: ReadyCardModel; redrawKey: string }) {
  return (
    <div className="card-metric-section server-metric-grid">
      {resourcesOf(model).map((metric) => {
        const Icon = RESOURCE_ICON[metric.key];
        const { value, unit } = resourceReading(metric);
        return (
          <MetricBar
            key={metric.key}
            icon={<Icon size={13} strokeWidth={2} />}
            label={metric.label}
            valueText={value}
            unit={unit}
            detailText={resourceDetail(metric, "") || undefined}
            fraction={metric.fraction}
            redrawKey={redrawKey}
            stale={model.isOffline}
            paint={metric.color}
          />
        );
      })}
    </div>
  );
}

function Connections({ label, count }: { label: string; count: number }) {
  return (
    <FooterStat
      icon={<Network size={13} strokeWidth={2} />}
      label={label}
      value={count.toLocaleString()}
      color="var(--progress-network)"
    />
  );
}
