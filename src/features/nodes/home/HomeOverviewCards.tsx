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
import { RatePlot, RatePlotLoading } from "@/features/charts/RatePlot";
import type { HomeStatusFilter } from "@/features/nodes/filters/homeFilters";
import { useResources, type useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { percentage, resourceLabel } from "@/features/nodes/model/dashboard";
import { ringArcs } from "@/features/nodes/model/healthRing";
import type { OverviewNodeSummary } from "@/features/nodes/model/homeOverview";
import type { HealthCounts } from "@/features/nodes/model/nodeHealth";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { formatByteRate, formatBytes, formatClockTime } from "@/utils/format";
import { HOUR_MS } from "@/utils/time";
import { Gauge } from "./Gauge";
import "@/features/nodes/home/styles/home-overview-panel.css";

export interface HomeOverview extends OverviewNodeSummary {
  trafficUp: number;
  trafficDown: number;
}

type RateHistoryQuery = ReturnType<typeof useRateHistory>;

interface OverviewProps {
  overview: HomeOverview;
  health: HealthCounts;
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
  history,
  regionCount,
  status,
  onSelectStatus,
  compact,
}: OverviewProps) {
  const [expanded, setExpanded] = React.useState(false);
  const resourcesId = React.useId();
  const totals = <FleetTotals bytes={overview.trafficUp + overview.trafficDown} />;
  return (
    <section className="ov" aria-label="首页总览" data-expanded={expanded}>
      <div className="ov-health">
        <HealthRing overview={overview} health={health} onShowAll={() => onSelectStatus("all")} />
        <StatusButtons health={health} status={status} onSelect={onSelectStatus} />
      </div>
      <div className="ov-net">
        <div className="ov-net-head">
          <Rate rate={overview.netUp} up />
          <Rate rate={overview.netDown} />
          {!compact && (
            <div className="ov-net-meta">
              {totals}
              <span>近 1 小时</span>
            </div>
          )}
        </div>
        <TrafficTrend history={history} netUp={overview.netUp} netDown={overview.netDown} />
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

const RING_RADIUS = 53;
const RING_SIZE = 120;
/** 三位数的台数改用小一号字。 */
const WIDE_COUNT = 99;

interface HealthRingProps {
  overview: HomeOverview;
  health: HealthCounts;
  onShowAll: () => void;
}

/** 每台一格的状态圆环，点一下看全部节点。 */
function HealthRing({ overview, health, onShowAll }: HealthRingProps) {
  const { onlineNodes, totalNodes } = overview;
  return (
    <button
      type="button"
      className="ov-ring"
      data-wide={totalNodes > WIDE_COUNT}
      aria-label={`共 ${totalNodes} 台，${onlineNodes} 台在线，显示全部节点`}
      onClick={onShowAll}
    >
      <svg viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} aria-hidden>
        {ringArcs(health).map((arc) => (
          <circle
            key={arc.start}
            data-state={arc.state}
            cx={RING_SIZE / 2}
            cy={RING_SIZE / 2}
            r={RING_RADIUS}
            pathLength={360}
            strokeDasharray={`${arc.length} ${360 - arc.length}`}
            strokeDashoffset={-arc.start}
          />
        ))}
      </svg>
      <span>
        <b>
          {onlineNodes}
          <small> / {totalNodes}</small>
        </b>
        在线节点
      </span>
    </button>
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

function Rate({ rate, up = false }: { rate: number; up?: boolean }) {
  const { value, unit } = formatByteRate(rate);
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className="ov-rate">
      <Icon size={16} className={up ? "lp-up" : "lp-down"} aria-hidden />
      <span className="ov-rate-label">{up ? "上传" : "下载"}</span>
      <strong>{value}</strong>
      <small>{unit}</small>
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
        累计 <b>{formatBytes(bytes)}</b>
      </Link>
      {showConnections && (
        <span>
          连接 <b>{resources.count ? resources.tcp + resources.udp : "—"}</b>
        </span>
      )}
    </>
  );
}

interface TrafficTrendProps {
  history: RateHistoryQuery;
  netUp: number;
  netDown: number;
}

const AXIS_TICKS = [4, 3, 2, 1, 0];

function TrafficTrend({ history, netUp, netDown }: TrafficTrendProps) {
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
      <RatePlot
        points={[...data.points, { timeMs: data.end, up: netUp, down: netDown }]}
        end={data.end}
      />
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
          label="平均 CPU"
          value={r.count ? r.cpu : null}
          detail={`${r.onlineCores} 核在线`}
          digits={1}
          alarm={false}
        />
        <Gauge
          tone="ram"
          label="内存"
          value={percentage(r.ram, r.ramTotal)}
          detail={resourceLabel(r.ram, r.ramTotal)}
          digits={1}
          alarm={false}
        />
        <Gauge
          tone="disk"
          label="磁盘"
          value={percentage(r.disk, r.diskTotal)}
          detail={resourceLabel(r.disk, r.diskTotal)}
          digits={1}
          alarm={false}
        />
      </div>
      {children}
    </div>
  );
}
