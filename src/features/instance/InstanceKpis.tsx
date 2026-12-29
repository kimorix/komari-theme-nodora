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

function Kpi({
  icon,
  label,
  value,
  unit,
  sub,
  bar,
  tone = "ok",
  footer,
}: {
  icon: ReactNode;
  label: string;
  value: ReactNode;
  unit?: string;
  sub?: ReactNode;
  /** 0–100；undefined 不画进度条（用 footer 占位保持对齐） */
  bar?: number;
  tone?: Tone;
  footer?: ReactNode;
}) {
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

function usePingKpi(uuid: string, enabled: boolean) {
  const { data, isPending } = usePingRecords(uuid, 1, enabled);
  if (!enabled) {
    return { state: "off" as const };
  }
  if (isPending) {
    return { state: "loading" as const };
  }
  const stats = (data?.stats ?? []).filter((stat) => !stat.client || stat.client === uuid);
  const lines = data?.tasks.length ?? 0;
  if (!lines) {
    return { state: "empty" as const };
  }
  const avgs = stats.map((stat) => stat.avg).filter((v): v is number => v != null && v >= 0);
  const total = stats.reduce((sum, stat) => sum + stat.total, 0);
  const valid = stats.reduce((sum, stat) => sum + stat.valid, 0);
  let avg = avgs.length ? avgs.reduce((a, b) => a + b, 0) / avgs.length : null;
  let loss = total > 0 ? ((total - valid) / total) * 100 : null;
  if (!stats.length) {
    // 旧后端没有 stats：用原始记录粗算
    const records = data?.records ?? [];
    const ok = records.filter((record) => record.value >= 0);
    avg = ok.length ? ok.reduce((sum, record) => sum + record.value, 0) / ok.length : null;
    loss = records.length ? ((records.length - ok.length) / records.length) * 100 : null;
  }
  return { state: "ready" as const, avg, loss, lines };
}

/** 关键指标一排：CPU / 内存 / 磁盘 / 网络 / 负载 / 延迟。 */
export function InstanceKpis({ uuid, pingEnabled }: { uuid: string; pingEnabled: boolean }) {
  const meta = useNodeMeta(uuid);
  const metrics = useNodeMetrics(uuid);
  const ping = usePingKpi(uuid, pingEnabled);
  if (!meta || !metrics) {
    return null;
  }

  const cores = meta.cpu_cores > 0 ? meta.cpu_cores : 1;
  const loadPct = (metrics.load1 / cores) * 100;
  const down = formatByteRate(metrics.netDown);
  const netTotal = metrics.netDown + metrics.netUp;
  const downShare = netTotal > 0 ? (metrics.netDown / netTotal) * 100 : 50;
  const ramPct = metrics.ramTotal > 0 ? (metrics.ramUsed / metrics.ramTotal) * 100 : 0;
  const diskPct = metrics.diskTotal > 0 ? (metrics.diskUsed / metrics.diskTotal) * 100 : 0;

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
      <Kpi
        icon={<MemoryStick size={14} strokeWidth={1.9} aria-hidden />}
        label="内存"
        value={ramPct.toFixed(1)}
        unit="%"
        bar={ramPct}
        tone={usageTone(ramPct)}
        sub={`${formatBytes(metrics.ramUsed)} / ${formatBytes(metrics.ramTotal)}`}
      />
      <Kpi
        icon={<HardDrive size={14} strokeWidth={1.9} aria-hidden />}
        label="磁盘"
        value={diskPct.toFixed(1)}
        unit="%"
        bar={diskPct}
        tone={usageTone(diskPct)}
        sub={`${formatBytes(metrics.diskUsed)} / ${formatBytes(metrics.diskTotal)}`}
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
      <Kpi
        icon={<Radio size={14} strokeWidth={1.9} aria-hidden />}
        label="延迟"
        value={
          ping.state === "ready" && ping.avg != null ? (
            <>
              <i className="instance-kpi-dot" style={{ background: latencyHeatColor(ping.avg) }} aria-hidden />
              {ping.avg.toFixed(ping.avg >= 100 ? 0 : 1)}
            </>
          ) : (
            "—"
          )
        }
        unit={ping.state === "ready" && ping.avg != null ? "ms" : undefined}
        tone={
          ping.state === "ready" && ping.loss != null
            ? ping.loss >= 5
              ? "bad"
              : ping.loss >= 1
                ? "warn"
                : "ok"
            : "ok"
        }
        footer={
          ping.state === "ready" ? (
            <span className="instance-kpi-note">近 1 小时 · {ping.lines} 条线路</span>
          ) : null
        }
        sub={
          ping.state === "ready"
            ? `丢包 ${ping.loss != null ? `${ping.loss.toFixed(1)}%` : "—"}`
            : ping.state === "loading"
              ? "加载中…"
              : ping.state === "off"
                ? "Ping 图表已关闭"
                : "未配置 Ping 任务"
        }
      />
    </section>
  );
}
