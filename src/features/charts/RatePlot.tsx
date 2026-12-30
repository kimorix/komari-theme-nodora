import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { moveCanvasStripIndex } from "./canvasStripKeyboard";
import { formatByteRateLabel, formatClockTime } from "@/utils/format";
import { useLinkedIndex } from "./linkedRates";
import { usePlotTrace, type PlotCoordinate } from "./usePlotTrace";
import { nearestPointIndex } from "./plotCursor";
import { useResetOnHide } from "@/hooks/useResetOnHide";
import { HOUR_MS } from "@/utils/time";
import type { TodayTrafficSample } from "@/features/traffic/model/trafficStats";
import "@/features/charts/styles/rate-plot.css";

interface PlotProps {
  points: readonly TodayTrafficSample[];
  /** 有值时按时间画成近 1 小时大图，否则按序号画成卡片小图。 */
  end?: number;
  /** 卡片还没有历史、改用实时采样时没有真实时间，读数里不显示时刻。 */
  timed?: boolean;
}

export function RateArrow({ up = false }: { up?: boolean }) {
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className={up ? "lp-arrow lp-up" : "lp-arrow lp-down"} aria-label={up ? "上传" : "下载"}>
      <Icon size={13} />
    </span>
  );
}

function pointText(point: TodayTrafficSample, timed: boolean) {
  const rates = `上传 ${formatByteRateLabel(point.up)}，下载 ${formatByteRateLabel(point.down)}`;
  return timed ? `${formatClockTime(point.timeMs)}，${rates}` : rates;
}

/** 指针在曲线上的横向位置（0–1）。触屏松手后读数留着，点别处或开始滚动才收起。 */
function usePlotCursor() {
  const ref = React.useRef<HTMLDivElement>(null);
  const [at, setAt] = React.useState<number | null>(null);
  useResetOnHide(React.useCallback(() => setAt(null), []));
  const active = at != null;
  React.useEffect(() => {
    if (!active) {
      return;
    }
    const dismiss = (event: PointerEvent) => {
      if (!ref.current?.contains(event.target as Node)) {
        setAt(null);
      }
    };
    document.addEventListener("pointerdown", dismiss);
    return () => document.removeEventListener("pointerdown", dismiss);
  }, [active]);
  const track = (event: React.PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) {
      setAt((event.clientX - box.left) / box.width);
    }
  };
  const handlers = {
    onPointerDown: track,
    onPointerMove: track,
    onPointerCancel: () => setAt(null),
    onPointerLeave: (event: React.PointerEvent) => {
      if (event.pointerType !== "touch") {
        setAt(null);
      }
    },
  };
  return { ref, at, setAt, handlers };
}

interface ReadingProps {
  point: TodayTrafficSample;
  /** 参考线与两个圆点的位置，都是相对图表宽高的比例。 */
  x: number;
  up: number;
  down: number;
  large: boolean;
  timed: boolean;
}

function PlotReading({ point, x, up, down, large, timed }: ReadingProps) {
  const left = `${x * 100}%`;
  const beside = x > 0.5 ? "left" : "right";
  // 小图的提示在曲线上方，按位置平移同样比例，两端都不会伸出卡片。
  const tipStyle = large ? { left } : { left, transform: `translateX(${-x * 100}%)` };
  return (
    <>
      <span className="lp-plot-line" style={{ left }} />
      <span className="lp-plot-dot lp-down" style={{ left, top: `${down * 100}%` }} />
      <span className="lp-plot-dot lp-up" style={{ left, top: `${up * 100}%` }} />
      <div className="lp-plot-tip" data-side={large ? beside : "top"} style={tipStyle} aria-hidden>
        {timed && <time>{formatClockTime(point.timeMs)}</time>}
        <span>
          <RateArrow up />
          {formatByteRateLabel(point.up)}
        </span>
        <span>
          <RateArrow />
          {formatByteRateLabel(point.down)}
        </span>
      </div>
    </>
  );
}

const LARGE_WIDTH = 690;
const LARGE_HEIGHT = 138;

/** 大图的四条横向虚线。 */
function GridLines() {
  return [0, 1 / 3, 2 / 3, 1].map((f) => (
    <line
      key={f}
      y1={f * LARGE_HEIGHT}
      y2={f * LARGE_HEIGHT}
      x2={LARGE_WIDTH}
      stroke="var(--border)"
      strokeDasharray="3 4"
      vectorEffect="non-scaling-stroke"
    />
  ));
}

/** 大图加载中：先画出同尺寸的网格，底线上走一道光，曲线到了直接落在原位。 */
export function RatePlotLoading() {
  return (
    <div className="lp-plot is-loading" role="status" aria-label="正在加载流量趋势">
      <svg
        viewBox={`0 0 ${LARGE_WIDTH} ${LARGE_HEIGHT}`}
        preserveAspectRatio="none"
        aria-hidden
      >
        <GridLines />
      </svg>
      <span className="lp-plot-sweep" aria-hidden />
    </div>
  );
}

export const RatePlot = React.memo(function RatePlot({ points, end, timed = true }: PlotProps) {
  const { ref, at, setAt, handlers } = usePlotCursor();
  const geometry = React.useMemo(() => {
    const height = end ? LARGE_HEIGHT : 38;
    const width = end ? LARGE_WIDTH : 300;
    const peak = points.reduce((max, p) => Math.max(max, p.up, p.down), 1);
    const y = (rate: number) => (height - 1 - (rate / peak) * (height - 6)) / height;
    const coords = points.map((p, i) => ({
      x: end ? 1 - (end - p.timeMs) / HOUR_MS : i / Math.max(1, points.length - 1),
      up: y(p.up),
      down: y(p.down),
    }));
    return { coords, width, height, xs: coords.map((p) => p.x) };
  }, [points, end]);
  const { xs, coords } = geometry;
  // 存指针位置而不是序号：曲线每分钟左移一格，指针不动时读数仍对得上参考线。
  const localIndex = at == null || points.length < 2 ? -1 : nearestPointIndex(xs, at);
  const index = useLinkedIndex(points, localIndex, timed);
  usePlotTrace(ref, coords, !!end);
  const latest = points.length - 1;
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === "Escape") {
      setAt(null);
      return;
    }
    const next = moveCanvasStripIndex(index < 0 ? null : index, event.key, points.length);
    if (next != null) {
      event.preventDefault();
      setAt(xs[next]);
    }
  };
  // 只有大图能用键盘逐点查看；卡片小图不加焦点，免得每张卡多一个 Tab 停靠点。
  const keyboard = end && points.length > 1
    ? {
        tabIndex: 0,
        role: "slider",
        "aria-label": "近 1 小时流量，左右方向键查看各时刻",
        "aria-valuemin": 0,
        "aria-valuemax": latest,
        "aria-valuenow": index < 0 ? latest : index,
        "aria-valuetext": pointText(points[index < 0 ? latest : index], timed),
        onKeyDown,
        onBlur: () => setAt(null),
      }
    : undefined;
  return (
    <div ref={ref} className="lp-plot" {...handlers} {...keyboard}>
      <PlotLines coords={coords} width={geometry.width} height={geometry.height} large={!!end} />
      <span className="lp-tracer-window" aria-hidden>
        <span className="lp-tracer lp-up" />
        <span className="lp-tracer lp-down" />
      </span>
      {index >= 0 && (
        <PlotReading
          point={points[index]}
          x={Math.min(1, Math.max(0, xs[index]))}
          up={coords[index].up}
          down={coords[index].down}
          large={end != null}
          timed={timed}
        />
      )}
    </div>
  );
});

interface PlotLinesProps {
  coords: PlotCoordinate[];
  width: number;
  height: number;
  large: boolean;
}

// 指针移动只改浮签和读数，不为每张卡重建两条 SVG 折线。
const PlotLines = React.memo(function PlotLines({ coords, width, height, large }: PlotLinesProps) {
  const uid = React.useId();
  return (
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden>
      {large && <GridLines />}
      <g className="lp-traces">
        {(["down", "up"] as const).map((key) => {
          const id = uid + key;
          const coordinates = coords.map((p) => [p.x * width, p[key] * height]);
          if (coordinates.length < 2) {
            return null;
          }
          const path = coordinates.map(([a, b]) => a.toFixed(2) + "," + b.toFixed(2)).join(" ");
          return (
            <g key={key} className={key === "up" ? "lp-up" : "lp-down"}>
              <defs>
                <linearGradient id={id} x2="0" y2="1">
                  <stop stopColor="currentColor" stopOpacity=".18" />
                  <stop offset="1" stopColor="currentColor" stopOpacity=".01" />
                </linearGradient>
              </defs>
              <polygon
                fill={`url(#${id})`}
                points={`${coordinates[0][0]},${height} ${path} ${coordinates[coordinates.length - 1][0]},${height}`}
              />
              <polyline
                points={path}
                stroke="currentColor"
                fill="none"
                strokeWidth={large ? 1.8 : 1.35}
                vectorEffect="non-scaling-stroke"
                strokeLinejoin="round"
              />
            </g>
          );
        })}
      </g>
    </svg>
  );
});
