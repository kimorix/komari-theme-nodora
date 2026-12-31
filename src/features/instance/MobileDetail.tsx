import * as React from "react";
import type { ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, X } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { IpStackBadges } from "@/features/nodes/badges/IpStackBadges";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { expireText } from "@/features/nodes/cards/classic/CardFoot";
import { NodeStatus } from "@/features/nodes/cards/classic/CardIdentity";
import { CardPings } from "@/features/nodes/cards/classic/CardPings";
import { CardQuota } from "@/features/nodes/cards/classic/CardQuota";
import { RateCursorScope } from "@/features/charts/linkedRates";
import { CardMeters, CardRates } from "@/features/nodes/cards/classic/CardReadings";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import { RateHistory, rateSamples, useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { NodeHealthContext, useNodeHealth } from "@/features/nodes/hooks/useNodeHealth";
import { formatCompactCapacity } from "@/features/nodes/model/capacity";
import { useHomepagePingOverview } from "@/features/nodes/hooks/useHomepagePingOverview";
import { canViewCosts } from "@/features/settings/themeSettings";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { useAuth } from "@/hooks/useAuth";
import { formatBytes, formatUptimeDays } from "@/utils/format";
import type { SwitchableNode } from "./useSwitchableNodes";
import "@/features/nodes/cards/styles/classic-card.css";
import "@/features/instance/styles/mobile-detail.css";

export interface DetailNavigation {
  list: SwitchableNode[];
  index: number;
  prev: SwitchableNode | null;
  next: SwitchableNode | null;
  goTo: (node: SwitchableNode | null) => void;
  goBack: () => void;
  /** 返回按钮的读屏名称，带着保留的筛选条件。 */
  backLabel: string;
}

interface MobileDetailProps {
  uuid: string;
  /** 还没有节点资料时只留标题栏，正文由页面说明原因。 */
  ready: boolean;
  navigation: DetailNavigation;
}

/** 手机详情首屏：一张卡看完当前节点，底部换上一台 / 下一台。桌面结构见 InstanceFocus。 */
export function MobileDetail({ uuid, ready, navigation }: MobileDetailProps) {
  return (
    <>
      <div className="md-bar">
        <span>节点详情</span>
        <button
          type="button"
          className="md-close"
          aria-label={navigation.backLabel}
          onClick={navigation.goBack}
        >
          <X size={19} strokeWidth={1.8} aria-hidden />
        </button>
      </div>
      {ready && (
        <MobileSummary uuid={uuid}>
          <NodeStepper uuid={uuid} navigation={navigation} />
        </MobileSummary>
      )}
    </>
  );
}

function MobileSummary({ uuid, children }: { uuid: string; children: ReactNode }) {
  useHomepagePingOverview(uuid);
  const { model, offline, uptime, cardRef } = useStyledCard(uuid);
  const ids = React.useMemo(() => [uuid], [uuid]);
  const history = useRateHistory(ids, !!model.node);
  const verdicts = useNodeHealth(ids, history);
  if (!model.node) {
    return (
      <section className="md nc" aria-busy>
        正在加载节点数据…
      </section>
    );
  }
  const { node, osName, isOffline } = model;
  const place = [node.group, `${osName} ${node.cpu_cores || "—"} 核`]
    .filter(Boolean)
    .join(" / ");
  return (
    <article className="md nc" ref={cardRef} data-offline={isOffline}>
      <header className="nc-id">
        <span className="nc-flag">
          <Flag region={node.region} size={23} />
        </span>
        <div className="md-name">
          <h1 title={node.name}>{node.name || uuid}</h1>
          <p>
            {place} {formatCompactCapacity(node.ramTotal)}
          </p>
        </div>
        <span className="nc-state">
          <NodeHealthContext.Provider value={verdicts}>
            <NodeStatus model={model} offline={offline} />
          </NodeHealthContext.Provider>
        </span>
      </header>
      {isOffline && <p className="md-note">以下为最后已知值</p>}
      <dl className="md-facts">
        <Fact label="已接入" {...model.uptime} />
        <Fact label={isOffline ? "上次运行" : "连续运行"} {...formatUptimeDays(node.uptime)} />
        {uptime && (
          <div>
            <dt>24h 可用率</dt>
            <dd>
              <UptimeBadge uuid={uuid} summary={uptime} density="compact" />
            </dd>
          </div>
        )}
      </dl>
      <CardMeters model={model} />
      <SectionTitle title="实时流量" note="近 1 小时" />
      <RateHistory.Provider value={rateSamples(history)}>
        <RateCursorScope>
          <CardRates model={model} offline={offline} />
        </RateCursorScope>
      </RateHistory.Provider>
      <SectionTitle title="线路延迟" />
      <CardPings model={model} />
      <SectionTitle
        title="流量与账单"
        note={
          <span className="nc-stack">
            <IpStackBadges ipv4={node.ipv4} ipv6={node.ipv6} uuid={uuid} />
          </span>
        }
      />
      <CardQuota model={model} withPopover />
      <BillRows model={model} />
      {children}
    </article>
  );
}

function SectionTitle({ title, note }: { title: string; note?: ReactNode }) {
  return (
    <div className="md-title">
      <h2>{title}</h2>
      {note}
    </div>
  );
}

function Fact({ label, value, unit }: { label: string; value: string; unit: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{[value, unit].filter(Boolean).join(" ")}</dd>
    </div>
  );
}

/** 今日、昨日、续费与备注；没有内容的行不出现。 */
function BillRows({ model }: { model: ReadyCardModel }) {
  const { stat } = useNodeTodayTraffic(model.node.uuid);
  const today = stat?.hasSamples ? formatBytes(stat.trafficUp + stat.trafficDown) : null;
  const { data: me } = useAuth();
  const themeSettings = useThemeSettings();
  const usage = yesterdayUsage(useNodeYesterdayTraffic(model.node.uuid, true));
  const showPrice = themeSettings.isReady && canViewCosts(themeSettings, me?.logged_in === true);
  const rows = [
    ["今日用量", today],
    ["昨日用量", usage?.text],
    ["续费", [showPrice ? model.renewalPrice : null, expireText(model.expire)].filter(Boolean).join("，")],
    ["流量重置", model.trafficReset?.label],
    ["备注", model.subtitle],
  ];
  return (
    <dl className="md-rows">
      {rows.map(
        ([label, value]) =>
          value && (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ),
      )}
    </dl>
  );
}

/** 上一台 / 下一台；中间的序号是下拉框，可以直接跳到任意一台。 */
function NodeStepper({ uuid, navigation }: { uuid: string; navigation: DetailNavigation }) {
  const { list, index, prev, next, goTo } = navigation;
  if (!prev || !next || index < 0) {
    return null;
  }
  return (
    <div className="md-stepper" role="group" aria-label="切换节点">
      <button type="button" aria-label={`上一台：${prev.name}`} onClick={() => goTo(prev)}>
        <ChevronLeft size={17} aria-hidden />
        上一台
      </button>
      <label>
        <span aria-hidden>
          {index + 1} / {list.length}
        </span>
        <ChevronDown size={14} aria-hidden />
        <select
          aria-label="选择节点"
          value={uuid}
          onChange={(event) =>
            goTo(list.find((node) => node.uuid === event.currentTarget.value) ?? null)
          }
        >
          {list.map((node) => (
            <option key={node.uuid} value={node.uuid}>
              {node.name}
            </option>
          ))}
        </select>
      </label>
      <button type="button" aria-label={`下一台：${next.name}`} onClick={() => goTo(next)}>
        下一台
        <ChevronRight size={17} aria-hidden />
      </button>
    </div>
  );
}
