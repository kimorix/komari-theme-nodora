import type { ReactNode } from "react";
import {
  Activity,
  ArrowDown,
  ArrowUp,
  Cpu,
  Gauge,
  HardDrive,
  MemoryStick,
  Radio,
} from "lucide-react";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { usePingRecords } from "@/features/charts/useRecords";
import { formatByteRate, formatByteRateLabel, formatBytes } from "@/utils/format";
import { clamp01 } from "@/utils/numbers";
import { latencyHeatColor } from "@/features/nodes/model/metricTone";

/** 丢包率（%）达到这些值时提示 / 告警。 */
const LOSS_WARN_PCT = 1;
const LOSS_BAD_PCT = 5;
/** 延迟达到这个值（ms）就不再显示小数。 */
const LATENCY_INTEGER_FROM_MS = 100;

type Tone = "ok" | "warn" | "bad";

function usageTone(pct: number): Tone {
  if (pct >= 90) {
    return "bad";
  }
  if (pct >= 75) {
    return "warn";
  }
  return "ok";
}

/**
 * KPI 条宽（0–100）：bar 本就是百分比，先除以 100 再用 clamp01 钳到 0–1。
 * 直接 clamp01(bar) 会把任何 bar > 1 都当成满格（曾被误改成这样）。
 */
export function kpiBarWidthPct(bar: number): number {
  return clamp01(bar / 100) * 100;
}

/**
 * meter 的 aria-valuenow：与条宽用同一个钳后值取整。
 * 高负载时 bar 会超 100（如负载 8、4 核机 → 200），直接取整会超出
 * aria-valuemax=100，读屏器读数与视觉条宽不一致。
 */
export function kpiMeterValueNow(bar: number): number {
  return Math.round(kpiBarWidthPct(bar));
}

interface KpiProps {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  /** 0–100；undefined 不画进度条（用 footer 占位保持对齐） */
  bar?: number;
  tone?: Tone;
  footer?: ReactNode;
}

function Kpi({
  icon,
  label,
  value,
  unit,
  sub,
  bar,
  tone = "ok",
  footer,
}: KpiProps) {
  return (
    <div className="instance-kpi" data-tone={tone}>
      <div className="instance-kpi-label">
        {icon}
        <span>{label}</span>
      </div>
      <div className="instance-kpi-value tabular">
        {value}
        {unit && <small>{unit}</small>}
      </div>
      {bar != null ? (
        <div
          className="instance-kpi-bar"
          role="meter"
          aria-label={`${label}使用率`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={kpiMeterValueNow(bar)}
        >
          <span style={{ width: `${kpiBarWidthPct(bar)}%` }} />
        </div>
      ) : (
        <div className="instance-kpi-footer">{footer}</div>
      )}
      {sub != null && <div className="instance-kpi-sub tabular">{sub}</div>}
    </div>
  );
}

type PingPayload = NonNullable<ReturnType<typeof usePingRecords>["data"]>;

type PingKpiState =
  | { state: "off" | "loading" | "empty" }
  | { state: "ready"; avg: number | null; loss: number | null; lines: number };

const PING_STATE_TEXT = {
  off: "Ping 图表已关闭",
  loading: "加载中…",
  empty: "未配置 Ping 任务",
};

function average(values: number[]): number | null {
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
}

function lossPercent(total: number, valid: number): number | null {
  return total > 0 ? ((total - valid) / total) * 100 : null;
}

function summarizePing({ stats, records }: PingPayload, uuid: string) {
  const own = (stats ?? []).filter((stat) => !stat.client || stat.client === uuid);
  if (own.length > 0) {
    const total = own.reduce((sum, stat) => sum + stat.total, 0);
    const valid = own.reduce((sum, stat) => sum + stat.valid, 0);
    const averages = own.flatMap(({ avg }) => (avg != null && avg >= 0 ? [avg] : []));
    return { avg: average(averages), loss: lossPercent(total, valid) };
  }
  // 旧后端没有 stats：用原始记录粗算
  const values = records.map((record) => record.value).filter((value) => value >= 0);
  return { avg: average(values), loss: lossPercent(records.length, values.length) };
}

function usePingKpi(uuid: string, enabled: boolean): PingKpiState {
  const { data, isPending } = usePingRecords(uuid, 1, enabled);
  if (!enabled) {
    return { state: "off" };
  }
  if (isPending) {
    return { state: "loading" };
  }
  if (!data?.tasks.length) {
    return { state: "empty" };
  }
  return { state: "ready", lines: data.tasks.length, ...summarizePing(data, uuid) };
}

function lossTone(loss: number | null): Tone {
  if (loss == null || loss < LOSS_WARN_PCT) {
    return "ok";
  }
  return loss >= LOSS_BAD_PCT ? "bad" : "warn";
}

function PingKpi({ uuid, enabled }: { uuid: string; enabled: boolean }) {
  const ping = usePingKpi(uuid, enabled);
  const icon = <Radio size={14} strokeWidth={1.9} aria-hidden />;
  if (ping.state !== "ready") {
    return <Kpi icon={icon} label="延迟" value="—" sub={PING_STATE_TEXT[ping.state]} />;
  }
  const { avg, loss, lines } = ping;
  return (
    <Kpi
      icon={icon}
      label="延迟"
      value={
        avg == null ? (
          "—"
        ) : (
          <>
            <i
              className="instance-kpi-dot"
              style={{ background: latencyHeatColor(avg) }}
              aria-hidden
            />
            {avg.toFixed(avg >= LATENCY_INTEGER_FROM_MS ? 0 : 1)}
          </>
        )
      }
      unit={avg == null ? undefined : "ms"}
      tone={lossTone(loss)}
      footer={<span className="instance-kpi-note">近 1 小时 · {lines} 条线路</span>}
      sub={`丢包 ${loss == null ? "—" : `${loss.toFixed(1)}%`}`}
    />
  );
}

function usagePercent(used: number, total: number) {
  return total > 0 ? (used / total) * 100 : 0;
}

function CapacityKpi({ icon, label, used, total }: {
  icon: ReactNode;
  label: string;
  used: number;
  total: number;
}) {
  const percent = usagePercent(used, total);
  return (
    <Kpi
      icon={icon}
      label={label}
      value={percent.toFixed(1)}
      unit="%"
      bar={percent}
      tone={usageTone(percent)}
      sub={`${formatBytes(used)} / ${formatBytes(total)}`}
    />
  );
}

/** 关键指标一排：CPU / 内存 / 磁盘 / 网络 / 负载 / 延迟。 */
export function InstanceKpis({ uuid, pingEnabled }: { uuid: string; pingEnabled: boolean }) {
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  if (!meta || !metrics) {
    return null;
  }

  const cores = meta.cpu_cores > 0 ? meta.cpu_cores : 1;
  const loadPct = (metrics.load1 / cores) * 100;
  const down = formatByteRate(metrics.netDown);
  const netTotal = metrics.netDown + metrics.netUp;
  const downShare = netTotal > 0 ? (metrics.netDown / netTotal) * 100 : 50;

  return (
    <section className="instance-kpis" aria-label="关键指标">
      <Kpi
        icon={<Cpu size={14} strokeWidth={1.9} aria-hidden />}
        label="CPU"
        value={metrics.cpuPct.toFixed(1)}
        unit="%"
        bar={metrics.cpuPct}
        tone={usageTone(metrics.cpuPct)}
        sub={meta.cpu_cores > 0 ? `${meta.cpu_cores} 核` : meta.cpu_name || "—"}
      />
      <CapacityKpi
        icon={<MemoryStick size={14} strokeWidth={1.9} aria-hidden />}
        label="内存"
        used={metrics.ramUsed}
        total={metrics.ramTotal}
      />
      <CapacityKpi
        icon={<HardDrive size={14} strokeWidth={1.9} aria-hidden />}
        label="磁盘"
        used={metrics.diskUsed}
        total={metrics.diskTotal}
      />
      <Kpi
        icon={<Activity size={14} strokeWidth={1.9} aria-hidden />}
        label="网络"
        value={
          <>
            <ArrowDown size={15} strokeWidth={2.2} className="instance-kpi-arrow" aria-label="下行" />
            {down.value}
          </>
        }
        unit={down.unit}
        footer={
          <span className="instance-kpi-split" aria-hidden>
            <span style={{ width: `${downShare}%` }} />
            <span />
          </span>
        }
        sub={
          <span className="inline-flex items-center gap-1">
            <ArrowUp size={11} strokeWidth={2.2} aria-label="上行" />
            {formatByteRateLabel(metrics.netUp)}
          </span>
        }
      />
      <Kpi
        icon={<Gauge size={14} strokeWidth={1.9} aria-hidden />}
        label="负载"
        value={metrics.load1.toFixed(2)}
        bar={loadPct}
        tone={usageTone(loadPct)}
        sub={`5m ${metrics.load5.toFixed(2)} · 15m ${metrics.load15.toFixed(2)}`}
      />
      <PingKpi uuid={uuid} enabled={pingEnabled} />
    </section>
  );
}
