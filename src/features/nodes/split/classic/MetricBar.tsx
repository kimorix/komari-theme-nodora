import * as React from "react";
import type { ReactNode } from "react";
import { clamp } from "@/utils/numbers";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import { fillRoundedRect } from "@/features/charts/canvasShapes";
import { safeCanvasColor } from "@/features/charts/canvasColors";

interface MetricBarProps {
  icon: ReactNode;
  label: string;
  valueText: string;
  unit?: string;
  detailText?: string;
  fraction: number; // 0..1
  redrawKey?: string;
  paint: string; // 填充色 (CSS color)
  /** 离线节点的“最后已知值”:数值与进度条统一置灰。 */
  stale?: boolean;
}

export function MetricBar({
  icon,
  label,
  valueText,
  unit,
  detailText,
  fraction,
  redrawKey,
  paint: paintProp,
  stale = false,
}: MetricBarProps) {
  const paint = stale ? "var(--stale-bar)" : paintProp;
  const clamped = clamp(fraction, 0, 1);

  // 连续填充 + 25/50/75% 细刻度:中段数值(30%~50%)不再只靠旁边数字读比例,
  // 段感由刻度保留,填充本身不再按 18 格离散化。
  // 除非填充比例或配色真正变化,否则跨渲染保持稳定,这样 CanvasStrip 的重绘 effect
  // 不会在父组件每个 metrics tick 都触发。
  const draw = React.useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const inactiveColor = safeCanvasColor("var(--progress-bg)");
      const tickColor = safeCanvasColor("var(--text-tertiary)");
      const activePaint = safeCanvasColor(paint);

      ctx.globalAlpha = 0.58;
      ctx.fillStyle = inactiveColor;
      fillRoundedRect(ctx, 0, 0, width, height, 4);

      if (clamped > 0) {
        const fillWidth = Math.max(2, clamped * width);
        ctx.globalAlpha = 1;
        ctx.fillStyle = activePaint;
        fillRoundedRect(ctx, 0, 0, fillWidth, height, 4);
      }

      ctx.globalAlpha = 0.3;
      ctx.fillStyle = tickColor;
      for (const ratio of [0.25, 0.5, 0.75]) {
        ctx.fillRect(Math.round(width * ratio), 0, 1, height);
      }

      ctx.globalAlpha = 1;
    },
    [clamped, paint],
  );

  return (
    <div className={stale ? "metric-item is-stale" : "metric-item"}>
      {/* 一行读完:标签、明细(弱化)、数值右对齐;窄屏明细放不下时由 CSS 换到第二行。 */}
      <div className="metric-head">
        <span className="metric-label">
          {icon}
          <span>{label}</span>
        </span>
        <span
          className="metric-detail"
          title={detailText}
          data-empty={detailText ? "false" : "true"}
        >
          {detailText ?? "\u00A0"}
        </span>
        <span className="metric-value tabular">
          <span className="metric-value-num">{valueText}</span>
          {unit && <span className="metric-value-unit">{unit}</span>}
        </span>
      </div>
      <div className="metric-track">
        <CanvasStrip
          className="metric-track-canvas"
          height={6}
          redrawKey={redrawKey}
          draw={draw}
        />
      </div>
    </div>
  );
}
