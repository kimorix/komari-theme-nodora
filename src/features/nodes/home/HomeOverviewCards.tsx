import * as React from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { useResources, type useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { percentage, resourceLabel } from "@/features/nodes/model/dashboard";
import { formatBytes, formatByteRate, formatClockTime } from "@/utils/format";
import type { OverviewNodeSummary } from "@/features/nodes/model/homeOverview";
import { HOUR_MS } from "@/utils/time";
import { RateArrow, RatePlot } from "@/features/charts/RatePlot";
import "@/features/nodes/home/styles/dashboard-base.css";

export interface HomeOverview extends OverviewNodeSummary {
  trafficUp: number;
  trafficDown: number;
}

interface OverviewProps {
  overview: HomeOverview;
  history: ReturnType<typeof useRateHistory>;
  regionCount: number;
  onShowOffline: () => void;
  alerts: React.ReactNode;
}

// 每圈 48 个刻度，未上报的节点只占灰色轨道。
const TICKS = 48;
function Ring({ online, total }: { online: number; total: number }) {
  return (
    <div className="lp-ring">
      <svg viewBox="0 0 100 100" aria-hidden>
        {Array.from({ length: TICKS }, (_, i) => (
          <path
            key={i}
            d="M50 2v8"
            strokeWidth="3.5"
            strokeLinecap="round"
            stroke={i < Math.round((TICKS * online) / total) ? "var(--lp-mint)" : "var(--progress-bg)"}
            transform={`rotate(${(360 * i) / TICKS} 50 50)`}
          />
        ))}
      </svg>
      <b>
        {online}
        <small> / {total}</small>
      </b>
    </div>
  );
}

export function Speed({ rate, up = false }: { rate: number | null; up?: boolean }) {
  const speed = rate == null ? null : formatByteRate(rate);
  return (
    <div className="lp-rate">
      <RateArrow up={up} />
      <span>{up ? "上传" : "下载"}</span>
      <b>
        {speed?.value ?? "—"}
        <small>{speed?.unit}</small>
      </b>
    </div>
  );
}

interface ChartProps {
  history: OverviewProps["history"];
  netUp: number | null;
  netDown: number | null;
}

export function TrafficChart({ history, netUp, netDown }: ChartProps) {
  const data = history.data;
  const live = netUp != null && netDown != null;
  return (
    <section className="lp-chart">
      <h2>
        实时流量 <small>近 1 小时</small>
      </h2>
      <div className="lp-rates">
        <Speed rate={netUp} up />
        <Speed rate={netDown} />
      </div>
      {data && data.points.length > 1 ? (
        <>
          <RatePlot
            points={live ? [...data.points, { timeMs: data.end, up: netUp, down: netDown }] : data.points}
            end={data.end}
          />
          <div className="lp-axis">
            {[4, 3, 2, 1, 0].map((i) => (
              <span key={i}>{formatClockTime(data.end - (i * HOUR_MS) / 4)}</span>
            ))}
          </div>
        </>
      ) : (
        <div className="lp-no-history">
          {history.isPending && <div className="home-skeleton-line" aria-label="正在加载流量趋势" />}
          {history.isError && <button onClick={() => void history.refetch()}>趋势加载失败，重试</button>}
          {history.isSuccess && "暂无历史采样"}
        </div>
      )}
    </section>
  );
}

interface ResourceProps {
  label: string;
  value: number | null;
  detail: string;
  tone: "cpu" | "ram" | "disk";
}

export function Resource({ label, value, detail, tone }: ResourceProps) {
  return (
    <div className={`lp-tile lp-${tone}`} title={detail}>
      <span>{label}</span>
      <b>
        {value == null ? "—" : value.toFixed(1).replace(/\.0$/, "")}
        {value != null && <small>%</small>}
      </b>
      <div className="lp-bar" aria-hidden>
        <i style={{ width: `${Math.max(0, Math.min(100, value ?? 0))}%` }} />
      </div>
    </div>
  );
}

export function HomeOverviewCards({
  overview: o,
  history,
  regionCount,
  onShowOffline,
  alerts,
}: OverviewProps) {
  const r = useResources(useVisibleNodes());
  const settings = useThemeSettings();
  return (
    <section className="lp-top lp-panel" aria-label="首页总览">
      <div className="lp-health">
        <h2>
          <span>节点健康度</span>
          {alerts}
        </h2>
        <Ring online={o.onlineNodes} total={o.totalNodes} />
        <div className="lp-count">
          <b>{o.onlineNodes} 台在线</b>
          {o.offlineNodes > 0 ? (
            <button className="lp-offline" onClick={onShowOffline}>
              {o.offlineNodes} 台离线 <ChevronRight size={13} />
            </button>
          ) : (
            <span>{o.onlineNodes === o.totalNodes ? "全部正常" : "等待上报"}</span>
          )}
        </div>
        <div className="lp-fleet">
          <span>
            地区 <b>{regionCount}</b>
          </span>
          <span>
            核心 <b>{r.cores}</b>
          </span>
        </div>
      </div>
      <TrafficChart history={history} netUp={o.netUp} netDown={o.netDown} />
      <div className="lp-resources">
        <h2>资源使用率</h2>
        <Resource
          tone="cpu"
          label="平均 CPU"
          value={r.count ? r.cpu : null}
          detail={`${r.onlineCores} 核在线`}
        />
        <Resource
          tone="ram"
          label="内存"
          value={percentage(r.ram, r.ramTotal)}
          detail={resourceLabel(r.ram, r.ramTotal)}
        />
        <Resource
          tone="disk"
          label="磁盘"
          value={percentage(r.disk, r.diskTotal)}
          detail={resourceLabel(r.disk, r.diskTotal)}
        />
      </div>
      <div className="lp-totals">
        <Link to="/traffic">累计 {formatBytes(o.trafficUp + o.trafficDown)}</Link>
        {settings.showConnections && <span>连接 {r.count ? r.tcp + r.udp : "—"}</span>}
      </div>
    </section>
  );
}
