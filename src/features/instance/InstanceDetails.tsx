import type { ReactNode } from "react";
import { RefreshCw } from "lucide-react";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { useFleetCumulative } from "@/features/traffic/hooks/useFleetCumulative";
import { resolveNodeCumulative } from "@/features/traffic/model/fleetCumulative";
import { useMinuteClock } from "@/hooks/useClock";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { formatTodayTrafficValue } from "./instanceTodayTrafficFormat";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import {
  formatByteRateLabel,
  formatBytes,
  formatClockTime,
  formatTrafficDirs,
  CLOCK_TIME_WITH_SECONDS_FORMATTER,
  formatUptimeDays,
} from "@/utils/format";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import { resolveTrafficUsage } from "@/features/traffic/model/traffic";

// 系统信息：整齐的两列信息表（硬件与系统 / 网络与流量）。

export function InstanceDetails({ uuid }: { uuid: string }) {
  const now = useMinuteClock();
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const trafficQuery = useTodayTrafficStats([uuid], now, "summary");
  const todayStat = trafficQuery.data?.rows.find((row) => row.uuid === uuid);
  const yesterday = useNodeYesterdayTraffic(uuid, true);
  // vnstat 真累计：汇总里有就用汇总的，读不到回退 agent 计数器。
  const { data: fleetCumulative } = useFleetCumulative();

  if (!meta || !metrics) {
    return null;
  }

  const cumulative = resolveNodeCumulative(
    uuid,
    fleetCumulative,
    metrics.trafficUp,
    metrics.trafficDown,
  );

  const isOnline = metrics.online;
  // 按 traffic_limit_type (max/sum/up/down/min) 归并上下行，和卡片、后端保持一致——
  // 对非 "sum" 节点直接把上下行相加是错的。
  const trafficUsage = resolveTrafficUsage(
    meta.traffic_limit_type,
    metrics.trafficUp,
    metrics.trafficDown,
    meta.traffic_limit,
  );
  const lastUpdated =
    metrics.updatedAt > 0 ? CLOCK_TIME_WITH_SECONDS_FORMATTER.format(metrics.updatedAt) : "—";
  const uptime = formatUptimeDays(metrics.uptime);

  return (
    <section className="instance-specs" aria-labelledby="instance-specs-title">
      <header className="instance-specs-head">
        <h2 id="instance-specs-title" className="instance-section-title">系统信息</h2>
        <span className="instance-specs-meta tabular">
          {isOnline ? "最近更新" : "最后上报"} {lastUpdated}
        </span>
      </header>
      <div className="instance-specs-grid">
        <dl className="instance-specs-col">
          <div className="instance-specs-col-title">硬件与系统</div>
          <InfoRow
            label="CPU"
            value={`${meta.cpu_name || "—"}${meta.cpu_cores > 0 ? ` × ${meta.cpu_cores}` : ""}`}
          />
          <InfoRow label="架构" value={meta.arch || "—"} />
          <InfoRow label="虚拟化" value={meta.virtualization || "—"} />
          <InfoRow label="操作系统" value={meta.os || "—"} />
          {meta.kernel_version && <InfoRow label="内核" value={meta.kernel_version} />}
          <InfoRow label="显卡" value={meta.gpu_name || "—"} />
          <InfoRow
            label="Swap"
            value={
              metrics.swapTotal > 0
                ? `${formatBytes(metrics.swapUsed)} / ${formatBytes(metrics.swapTotal)}`
                : "无"
            }
          />
          <InfoRow
            label="进程 · 连接"
            value={`${metrics.process} · TCP ${metrics.connectionsTcp} / UDP ${metrics.connectionsUdp}`}
          />
          <InfoRow
            label="运行时长"
            value={uptime.unit ? `${uptime.value} ${uptime.unit}` : uptime.value}
          />
        </dl>

        <dl className="instance-specs-col">
          <div className="instance-specs-col-title">网络与流量</div>
          <InfoRow
            label={isOnline ? "实时速率" : "缓存速率"}
            value={`↓ ${formatBytes(metrics.netDown)}/s · ↑ ${formatBytes(metrics.netUp)}/s`}
          />
          <InfoRow
            label="今日流量"
            value={
              <span className="instance-info-inline-value">
                <span>
                  {formatTodayTrafficValue(
                    todayStat,
                    trafficQuery.isPending,
                    trafficQuery.isError,
                  )}
                </span>
                <button
                  type="button"
                  className={`instance-info-refresh${trafficQuery.isFetching ? " is-spinning" : ""}`}
                  onClick={() => void trafficQuery.refetch()}
                  disabled={trafficQuery.isFetching}
                  aria-busy={trafficQuery.isFetching}
                  aria-label="刷新今日流量"
                  title="刷新今日流量"
                >
                  <RefreshCw size={12} strokeWidth={2.2} />
                </button>
              </span>
            }
          />
          <InfoRow
            label="昨日流量"
            value={
              <YesterdayTrafficValue
                stat={yesterday.stat}
                pending={yesterday.isPending}
                isError={yesterday.isError}
                incomplete={yesterday.incomplete}
              />
            }
          />
          {todayStat?.hasSamples && yesterday.stat?.hasSamples && (
            <InfoRow
              label="较昨日"
              value={
                <span
                  className="traffic-compare-group instance-info-compare"
                  title="今日截至目前 对比 昨日全天"
                >
                  <TrafficCompareBadge
                    label="↑"
                    today={todayStat.trafficUp}
                    yesterday={yesterday.stat.trafficUp}
                    incomplete={yesterday.incomplete}
                  />
                  <TrafficCompareBadge
                    label="↓"
                    today={todayStat.trafficDown}
                    yesterday={yesterday.stat.trafficDown}
                    incomplete={yesterday.incomplete}
                  />
                </span>
              }
            />
          )}
          <InfoRow
            label="累计流量"
            value={`↑ ${formatBytes(cumulative.up)} ↓ ${formatBytes(cumulative.down)} · 共 ${formatBytes(cumulative.up + cumulative.down)}`}
          />
          <InfoRow
            label="今日峰值"
            value={<TodayPeakValue stat={todayStat} pending={trafficQuery.isPending} />}
          />
          <div className="instance-specs-row is-stack">
            <dt>流量配额</dt>
            <dd>
              <div className="instance-quota">
                <div className="instance-quota-track" aria-hidden>
                  {/* 无上限与有上限同一结构：fraction 为 0，上限写 ∞。 */}
                  <span style={{ width: `${Math.min(100, trafficUsage.fraction * 100)}%` }} />
                </div>
                <span className="instance-quota-label tabular">
                  {`${formatBytes(trafficUsage.used)} / ${trafficUsage.unlimited ? "∞" : formatBytes(trafficUsage.limit)} · ${(trafficUsage.fraction * 100).toFixed(1)}%`}
                </span>
              </div>
            </dd>
          </div>
        </dl>
      </div>
    </section>
  );
}

function InfoRow({
  label,
  value,
}: {
  label: string;
  value: ReactNode;
}) {
  return (
    <div className="instance-specs-row">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function YesterdayTrafficValue({
  stat,
  pending,
  isError,
  incomplete,
}: {
  stat: TodayTrafficStat | null;
  pending: boolean;
  isError: boolean;
  incomplete: boolean;
}) {
  if (pending && !stat) {
    return <>—</>;
  }
  if (isError && !stat) {
    return <span className="instance-info-muted">昨日流量加载失败</span>;
  }
  if (!stat || !stat.hasSamples) {
    return <span className="instance-info-muted">昨日暂无采样</span>;
  }
  return (
    <span className={`instance-info-yesterday${incomplete ? " is-incomplete" : ""}`}>
      <span>{formatTrafficDirs(stat.trafficUp, stat.trafficDown)}</span>
      {incomplete && (
        <small className="instance-info-note" title="昨日采样覆盖不足一整天，数值可能偏小">
          数据不完整
        </small>
      )}
    </span>
  );
}

// 今日峰值：上行、下行各占一列，速度在上、出现时刻小字在下；峰值为 0 时不显示时刻。
function TodayPeakValue({
  stat,
  pending,
}: {
  stat: TodayTrafficStat | undefined;
  pending: boolean;
}) {
  if ((pending && !stat) || !stat || !stat.hasSamples) {
    return <>—</>;
  }
  return (
    <span className="instance-peak">
      <PeakItem arrow="↑" rate={stat.peakUp} at={stat.peakUpAt} />
      <PeakItem arrow="↓" rate={stat.peakDown} at={stat.peakDownAt} />
    </span>
  );
}

function PeakItem({ arrow, rate, at }: { arrow: string; rate: number | null; at: number | null }) {
  // rate 为 null 是“未知”（快照无逐点采样），显示 —；0 才是实测无峰值。
  const time = rate != null && rate > 0 && at != null ? formatClockTime(at) : null;
  return (
    <span className="instance-peak-item">
      <span className="instance-peak-rate">{`${arrow} ${rate == null ? "—" : formatByteRateLabel(rate)}`}</span>
      <small className="instance-peak-time">{time ?? "—"}</small>
    </span>
  );
}
