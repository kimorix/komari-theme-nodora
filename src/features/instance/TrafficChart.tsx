import type { useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { RateCursorScope, useRateSeries, useLinkedRate } from "@/features/charts/linkedRates";
import { RateArrow, RatePlot, RatePlotLoading } from "@/features/charts/RatePlot";
import { formatByteRate, formatClockTime } from "@/utils/format";
import { HOUR_MS } from "@/utils/time";

function Speed({ rate, up = false }: { rate: number | null; up?: boolean }) {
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
  history: ReturnType<typeof useRateHistory>;
  netUp: number | null;
  netDown: number | null;
}

function Trend({ history, points }: Pick<ChartProps, "history"> & { points: ReturnType<typeof useRateSeries> }) {
  const { data } = history;
  if (history.isPending) {
    return (
      <>
        <RatePlotLoading />
        {/* 占住时间轴的高度，数据到了不跳动。 */}
        <div className="lp-axis" aria-hidden>
          &nbsp;
        </div>
      </>
    );
  }
  if (!data || data.points.length < 2) {
    return (
      <div className="lp-no-history">
        {history.isError && <button onClick={() => void history.refetch()}>趋势加载失败，重试</button>}
        {history.isSuccess && "暂无历史采样"}
      </div>
    );
  }
  return (
    <>
      <RatePlot points={points} end={data.end} />
      <div className="lp-axis">
        {[4, 3, 2, 1, 0].map((i) => (
          <span key={i}>{formatClockTime(data.end - (i * HOUR_MS) / 4)}</span>
        ))}
      </div>
    </>
  );
}

export function TrafficChart(props: ChartProps) {
  return <RateCursorScope><LinkedChart {...props} /></RateCursorScope>;
}

function LinkedChart({ history, netUp, netDown }: ChartProps) {
  const points = useRateSeries(history.data, netUp, netDown);
  const sample = useLinkedRate(points);
  return (
    <section className="lp-chart">
      <h2>
        实时流量 <small>近 1 小时</small>
      </h2>
      <div className="lp-rates">
        <Speed rate={sample?.up ?? netUp} up />
        <Speed rate={sample?.down ?? netDown} />
      </div>
      <Trend history={history} points={points} />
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
