import * as React from "react";
import { CanvasStrip } from "@/features/charts/CanvasStrip";
import { fillRoundedRect } from "@/features/charts/canvasShapes";
import { safeCanvasColor } from "@/features/charts/canvasColors";
import {
  getBarGeometry,
  getBarSlot,
  healthBarInteractionModel,
  healthBarSlotModel,
} from "@/features/nodes/cards/nodeCardShared";
import { formatHealthBucketTooltip } from "./pingBucketText";
import type { PingOverviewBucket } from "@/types/komari";

/** 延迟条（LatencyBars）与丢包条（QualityBars）共用的属性。 */
export interface HealthBarsProps {
  buckets: readonly PingOverviewBucket[];
  redrawKey?: string;
  height?: number;
  onHoverIndex?: (index: number | null) => void;
  /** 大卡才传：开启键盘可达（Tab 聚焦 + 方向键逐格读数），列表/多任务页不传。 */
  keyboardAccessible?: boolean;
}

type HealthMetric = "latency" | "loss";

const ACCESSIBLE_LABELS: Record<HealthMetric, string> = {
  latency: "延迟历史",
  loss: "丢包历史",
};

/** 两种健康条只差取值口径（metric）与读屏名称，绘制与交互共用这一份实现。 */
export function HealthBars({
  metric,
  buckets,
  redrawKey,
  height = 16,
  onHoverIndex,
  keyboardAccessible = false,
}: HealthBarsProps & { metric: HealthMetric }) {
  const bars = React.useMemo(
    () => {
      // CSS 色变化时需要重新解析预计算的 canvas 色值。
      void redrawKey;
      return buckets.map((bucket) => {
        const slot = healthBarSlotModel(bucket, metric);
        return { ...slot, tone: safeCanvasColor(slot.color) };
      });
    },
    [buckets, redrawKey, metric],
  );

  const getHoverIndex = React.useCallback(
    (offsetX: number, width: number) => getBarSlot(offsetX, width, bars.length),
    [bars],
  );

  const draw = React.useCallback(
    (ctx: CanvasRenderingContext2D, width: number, height: number, interaction: { hoverIndex: number | null; hoverProgress: number }) => {
      const { gap, barWidth } = getBarGeometry(width, bars.length);

      bars.forEach(({ heightFraction, alpha, tone }, index) => {
        const visual = healthBarInteractionModel(
          { active: true, heightFraction, color: tone, alpha },
          interaction.hoverIndex === index,
          interaction.hoverProgress,
        );
        const barHeight = height * visual.heightFraction;
        const x = index * (barWidth + gap);
        const y = height - barHeight;

        ctx.globalAlpha = visual.alpha;
        ctx.fillStyle = tone;
        fillRoundedRect(ctx, x, y, barWidth, barHeight, 2);
      });

      ctx.globalAlpha = 1;
    },
    [bars],
  );

  return (
    <CanvasStrip
      className="health-bar-row"
      height={height}
      redrawKey={redrawKey}
      getHoverIndex={getHoverIndex}
      onHoverIndex={onHoverIndex}
      itemCount={keyboardAccessible ? bars.length : undefined}
      accessibleLabel={keyboardAccessible ? ACCESSIBLE_LABELS[metric] : undefined}
      getAccessibleText={
        keyboardAccessible
          ? (index) => {
              const bucket = buckets[index];
              return bucket ? formatHealthBucketTooltip(bucket, metric) : null;
            }
          : undefined
      }
      draw={draw}
    />
  );
}
