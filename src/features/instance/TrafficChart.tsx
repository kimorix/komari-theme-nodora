import type { useRateHistory } from "@/features/nodes/hooks/useDashboard";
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

function Trend({ history, netUp, netDown }: ChartProps) {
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
  const live = netUp != null && netDown != null;
  return (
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
  );
}

export function TrafficChart({ history, netUp, netDown }: ChartProps) {
  return (
    <section className="lp-chart">
      <h2>
        实时流量 <small>近 1 小时</small>
      </h2>
      <div className="lp-rates">
        <Speed rate={netUp} up />
        <Speed rate={netDown} />
      </div>
      <Trend history={history} netUp={netUp} netDown={netDown} />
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
