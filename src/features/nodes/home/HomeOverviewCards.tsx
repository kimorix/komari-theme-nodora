import * as React from "react";
import { Link } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  Ban,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  TriangleAlert,
  type LucideIcon,
} from "lucide-react";
import { useLinkedRate, useRateSeries } from "@/features/charts/linkedRates";
import { RatePlot, RatePlotLoading } from "@/features/charts/RatePlot";
import type { HomeStatusFilter } from "@/features/nodes/filters/homeFilters";
import { useResources, type useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { percentage, resourceLabel } from "@/features/nodes/model/dashboard";
import type { OverviewNodeSummary } from "@/features/nodes/model/homeOverview";
import type { HealthCounts, NodeHealth } from "@/features/nodes/model/nodeHealth";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { formatByteRate, formatBytes, formatClockTime } from "@/utils/format";
import { HOUR_MS } from "@/utils/time";
import { Gauge } from "./Gauge";
import { HealthRing } from "./HealthRing";
import "@/features/nodes/home/styles/home-overview-panel.css";

export interface HomeOverview extends OverviewNodeSummary {
  trafficUp: number;
  trafficDown: number;
}

type RateHistoryQuery = ReturnType<typeof useRateHistory>;

interface OverviewProps {
  overview: HomeOverview;
  health: HealthCounts;
  /** 每台节点的状态，画圆环用。 */
  nodeHealth: ReadonlyMap<string, NodeHealth>;
  history: RateHistoryQuery;
  regionCount: number;
  status: HomeStatusFilter;
  onSelectStatus: (status: HomeStatusFilter) => void;
  /** 窄屏：累计流量与连接数收进展开区。 */
  compact: boolean;
}

/** 首页总览：在线与告警、近 1 小时流量、资源使用率。窄屏的资源收在展开按钮里。 */
export function HomeOverviewCards({
  overview,
  health,
  nodeHealth,
  history,
  regionCount,
  status,
  onSelectStatus,
  compact,
}: OverviewProps) {
  const [expanded, setExpanded] = React.useState(false);
  const resourcesId = React.useId();
  const points = useRateSeries(history.data, overview.netUp, overview.netDown);
  const sample = useLinkedRate(points);
  const totals = <FleetTotals bytes={overview.trafficUp + overview.trafficDown} />;
  return (
    <section className="ov" aria-label="首页总览" data-expanded={expanded}>
      <div className="ov-health">
        <HealthRing
          onlineNodes={overview.onlineNodes}
          totalNodes={overview.totalNodes}
          health={nodeHealth}
        />
        <StatusButtons health={health} status={status} onSelect={onSelectStatus} />
      </div>
      <div className="ov-net">
        <div className="ov-net-head">
          <Rate rate={sample === null ? null : sample?.up ?? overview.netUp} up />
          <Rate rate={sample === null ? null : sample?.down ?? overview.netDown} />
          {!compact && (
            <div className="ov-net-meta">
              {totals}
              <span>近 1 小时</span>
            </div>
          )}
        </div>
        <TrafficTrend history={history} points={points} />
        <button
          type="button"
          className="ov-toggle"
          aria-expanded={expanded}
          aria-controls={resourcesId}
          aria-label={expanded ? "收起资源概览" : "展开资源概览"}
          onClick={() => setExpanded((value) => !value)}
        >
          <ChevronDown size={17} aria-hidden />
        </button>
      </div>
      <FleetResources id={resourcesId} regionCount={regionCount}>
        {compact && <div className="ov-net-meta">{totals}</div>}
      </FleetResources>
    </section>
  );
}

const STATUS_BUTTONS: readonly {
  status: Exclude<HomeStatusFilter, "all">;
  label: string;
  Icon: LucideIcon;
}[] = [
  { status: "ok", label: "正常", Icon: CircleCheck },
  { status: "alert", label: "告警", Icon: TriangleAlert },
  { status: "offline", label: "离线", Icon: Ban },
];

interface StatusButtonsProps {
  health: HealthCounts;
  status: HomeStatusFilter;
  onSelect: (status: HomeStatusFilter) => void;
}

function StatusButtons({ health, status, onSelect }: StatusButtonsProps) {
  return (
    <div className="ov-states" role="group" aria-label="按状态筛选">
      {STATUS_BUTTONS.map(({ status: value, label, Icon }) => (
        <button
          key={value}
          type="button"
          data-state={value}
          aria-pressed={status === value}
          aria-label={`${label} ${health[value]} 台`}
          onClick={() => onSelect(value)}
        >
          <Icon size={16} aria-hidden />
          <span>{label}</span>
          <b>{health[value]}</b>
          <ChevronRight className="ov-next" size={14} aria-hidden />
        </button>
      ))}
    </div>
  );
}

function Rate({ rate, up = false }: { rate: number | null; up?: boolean }) {
  const { value, unit } = formatByteRate(rate);
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className="ov-rate">
      <Icon size={16} className={up ? "lp-up" : "lp-down"} aria-hidden />
      <span className="ov-rate-label">{up ? "上传" : "下载"}</span>
      <strong>{rate == null ? "—" : value}</strong>
      <small>{rate == null ? "" : unit}</small>
    </span>
  );
}

/** 全站累计流量（进流量统计页）与当前连接数。 */
function FleetTotals({ bytes }: { bytes: number }) {
  const { showConnections } = useThemeSettings();
  const resources = useResources(useVisibleNodes());
  return (
    <>
      <Link to="/traffic">
        累计<span className="ov-narrow">流量</span> <b>{formatBytes(bytes)}</b>
      </Link>
      {showConnections && (
        <span>
          连接<span className="ov-narrow">数</span> <b>{resources.count ? resources.tcp + resources.udp : "—"}</b>
        </span>
      )}
    </>
  );
}

interface TrafficTrendProps {
  history: RateHistoryQuery;
  points: ReturnType<typeof useRateSeries>;
}

const AXIS_TICKS = [4, 3, 2, 1, 0];

function TrafficTrend({ history, points }: TrafficTrendProps) {
  const { data } = history;
  if (history.isPending) {
    return (
      <>
        <RatePlotLoading />
        {/* 占住时间轴的高度，数据到了不跳动。 */}
        <div className="ov-axis" aria-hidden>
          &nbsp;
        </div>
      </>
    );
  }
  if (!data || data.points.length < 2) {
    return (
      <div className="ov-no-history">
        {history.isError && (
          <button type="button" onClick={() => void history.refetch()}>
            趋势加载失败，重试
          </button>
        )}
        {history.isSuccess && "暂无历史采样"}
      </div>
    );
  }
  return (
    <>
      <RatePlot points={points} end={data.end} />
      <div className="ov-axis" aria-hidden>
        {AXIS_TICKS.map((tick) => (
          <span key={tick}>{formatClockTime(data.end - (tick * HOUR_MS) / 4)}</span>
        ))}
      </div>
    </>
  );
}

interface FleetResourcesProps {
  id: string;
  regionCount: number;
  children: React.ReactNode;
}

function FleetResources({ id, regionCount, children }: FleetResourcesProps) {
  const r = useResources(useVisibleNodes());
  return (
    <div className="ov-resources" id={id}>
      <div className="ov-resources-head">
        <h2>资源使用率</h2>
        <span>
          {regionCount} 个地区 / {r.cores} 核
        </span>
      </div>
      <div className="ov-gauges">
        <Gauge
          tone="cpu"
          label={
            <>
              <span className="ov-roomy">平均 </span>CPU
            </>
          }
          value={r.count ? r.cpu : null}
          detail={`${r.onlineCores} 核在线`}
          showDetail
          digits={1}
          alarm={false}
        />
        <Gauge
          tone="ram"
          label="内存"
          value={percentage(r.ram, r.ramTotal)}
          detail={resourceLabel(r.ram, r.ramTotal)}
          showDetail
          digits={1}
          alarm={false}
        />
        <Gauge
          tone="disk"
          label="磁盘"
          value={percentage(r.disk, r.diskTotal)}
          detail={resourceLabel(r.disk, r.diskTotal)}
          showDetail
          digits={1}
          alarm={false}
        />
      </div>
      {children}
    </div>
  );
}
