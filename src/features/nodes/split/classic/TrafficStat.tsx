import * as React from "react";
import { clsx } from "clsx";
import { ArrowDown, ArrowUp, Globe } from "lucide-react";
import { mixSrgbTowardWhite, safeCanvasColor } from "@/features/charts/canvasColors";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import { speedRateColor, speedRateInk } from "@/features/nodes/model/metricTone";
import type { TrafficTrendSample } from "@/types/komari";
import { formatBytes } from "@/utils/format";

const DIRECTIONS = {
  up: { label: "上行", total: "出站", color: "var(--traffic-up)", Arrow: ArrowUp },
  down: { label: "下行", total: "入站", color: "var(--traffic-down)", Arrow: ArrowDown },
} as const;

const STALE_INK = "var(--stale-fg)";

function liveLabelOf(live: boolean, active: boolean): string {
  if (!live) {
    return "离线";
  }
  return active ? "实时" : "空闲";
}

interface TrafficStatProps {
  model: ReadyCardModel;
  direction: keyof typeof DIRECTIONS;
  redrawKey: string;
}

/**
 * 一个方向的流量：第一行方向 + 实时点阵 + 速率，实时状态缩成标签旁的一颗点；
 * 第二行累计出入站总量，弱化。离线时速率显示 —，累计量保留最后已知值并置灰。
 */
export function TrafficStat({ model, direction, redrawKey }: TrafficStatProps) {
  const { label, total, color, Arrow } = DIRECTIONS[direction];
  const { node, isOffline, isOnline } = model;
  const isUp = direction === "up";
  const rate = isUp ? model.upRate : model.downRate;
  const active = (isUp ? node.netUp : node.netDown) > 0;
  // 文字、圆点、实时点都随速率量级变色，图标仍用方向色区分上下行；
  // 文字用加深一档的速率墨色，点阵与实时圆点用图形色。
  const speedColor = isOffline ? STALE_INK : speedRateColor(rate.unit);
  const speedInk = isOffline ? STALE_INK : speedRateInk(rate.unit);
  const liveLabel = liveLabelOf(isOnline, active);
  return (
    <div className={clsx("traffic-stat", isOffline && "is-stale")}>
      <div className="traffic-stat-head">
        <div className="traffic-stat-label">
          <span style={{ color }}>
            <Arrow size={15} strokeWidth={2.4} />
          </span>
          <span style={{ color: speedInk }}>{label}</span>
          <span
            className="traffic-stat-live"
            data-live={isOnline}
            data-active={isOnline && active}
            title={liveLabel}
            aria-label={liveLabel}
          >
            <span className="traffic-stat-live-dot" style={{ background: speedColor }} />
          </span>
        </div>
        <TrafficDotStrip
          samples={model.trafficTrend[direction]}
          color={speedColor}
          redrawKey={redrawKey}
        />
        <span className="traffic-stat-value tabular" style={{ color: speedInk }}>
          {isOffline ? (
            <span className="stale-dash" role="img" aria-label="离线,无实时速率">
              —
            </span>
          ) : (
            <>
              {rate.value}
              <span className="traffic-stat-unit">{rate.unit}</span>
            </>
          )}
        </span>
      </div>
      <div className="traffic-stat-foot">
        <div className="traffic-stat-total-label">
          <span className="traffic-stat-globe" style={{ color }} aria-hidden>
            <Globe size={15} strokeWidth={1.9} />
            <Arrow size={9} strokeWidth={2.4} />
          </span>
          <span>{total}</span>
        </div>
        <span className="tabular">{formatBytes(isUp ? node.cumulative.up : node.cumulative.down)}</span>
      </div>
    </div>
  );
}

const DOT_RADIUS = 2;
const IDLE_ALPHA = 0.46;

interface TrafficDotStripProps {
  samples: TrafficTrendSample[];
  color: string;
  redrawKey: string;
}

function TrafficDotStrip({ samples, color, redrawKey }: TrafficDotStripProps) {
  // samples 是缓存的 store 快照：回调只在趋势或配色真的变动时更新，canvas 才重绘。
  const draw = React.useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const slotWidth = width / samples.length;
      const baseColor = safeCanvasColor(color);
      const inactiveColor = safeCanvasColor("var(--progress-bg)");
      samples.forEach((sample, index) => {
        const hasTraffic = sample.value > 0;
        const scale = hasTraffic ? 0.72 + sample.level * 0.82 : 0.46;
        ctx.beginPath();
        ctx.arc(index * slotWidth + slotWidth / 2, height / 2, DOT_RADIUS * scale, 0, Math.PI * 2);
        // 用 JS 做 sRGB 混色：老 WebKit 的 canvas 不认 color-mix()。
        ctx.fillStyle = hasTraffic
          ? mixSrgbTowardWhite(baseColor, (68 + sample.level * 20) / 100)
          : inactiveColor;
        ctx.globalAlpha = hasTraffic ? Math.min(1, sample.opacity + 0.05) : IDLE_ALPHA;
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    },
    [samples, color],
  );
  return (
    <CanvasStrip className="traffic-dot-strip" height={10} redrawKey={redrawKey} draw={draw} />
  );
}
