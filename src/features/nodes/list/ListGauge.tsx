import * as React from "react";
import { clsx } from "clsx";
import { safeCanvasColor } from "@/features/charts/canvasColors";
import { fillRoundedRect } from "@/features/charts/canvasShapes";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import { clamp01 } from "@/utils/numbers";

const GAUGE_SEGMENTS = 14;
const SEGMENT_GAP = 2;

interface ListGaugeProps {
  value: string;
  fraction: number;
  paint: string;
  redrawKey: string;
  unit?: string;
  /** 离线节点的最后已知值：条用 --stale-bar，数值置灰。 */
  stale: boolean;
}

/** 细分段条 + 百分比，与大卡 MetricBar 同一视觉语言，但压成一格（数值在上、细条在下）。 */
export function ListGauge({
  value,
  fraction,
  paint,
  redrawKey,
  unit = "%",
  stale,
}: ListGaugeProps) {
  const barPaint = stale ? "var(--stale-bar)" : paint;
  const activeSegments = clamp01(fraction) * GAUGE_SEGMENTS;
  const draw = React.useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const inactive = safeCanvasColor("var(--progress-bg)");
      const active = safeCanvasColor(barPaint);
      const segWidth = Math.max(1, (width - SEGMENT_GAP * (GAUGE_SEGMENTS - 1)) / GAUGE_SEGMENTS);
      for (let i = 0; i < GAUGE_SEGMENTS; i += 1) {
        const x = i * (segWidth + SEGMENT_GAP);
        const fill = clamp01(activeSegments - i);
        ctx.globalAlpha = 0.55;
        ctx.fillStyle = inactive;
        fillRoundedRect(ctx, x, 0, segWidth, height, 2);
        if (fill > 0) {
          ctx.globalAlpha = 0.42 + fill * 0.56;
          ctx.fillStyle = active;
          fillRoundedRect(ctx, x, 0, segWidth, height, 2);
        }
      }
      ctx.globalAlpha = 1;
    },
    [activeSegments, barPaint],
  );
  return (
    <div className={clsx("node-list-gauge", stale && "is-stale")}>
      <span className="node-list-gauge-value tabular">
        {value}
        {unit && <small>{unit}</small>}
      </span>
      <CanvasStrip className="node-list-gauge-track" height={8} redrawKey={redrawKey} draw={draw} />
    </div>
  );
}
