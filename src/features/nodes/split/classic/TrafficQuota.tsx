import * as React from "react";
import { Database } from "lucide-react";
import { trafficQuotaSegmentColor } from "@/features/nodes/model/metricTone";
import { compactBytesLabel } from "@/features/traffic/model/quotaSummary";
import type { TrafficDisplay } from "@/features/traffic/model/traffic";
import type { TrafficResetDisplay } from "@/features/traffic/model/trafficReset";

const SEGMENTS = 18;
/** 用量非零但不足半段时，只露出一段的这个比例，既提示“用过一点”又不夸大。 */
const SLIVER_RATIO = 0.1;

const segmentCenter = (index: number) => (index + 0.5) / SEGMENTS;

// 位置色与主题无关，预计算成整条绿→黄→红渐变固定画满轨道，再由右侧遮罩盖掉未用部分，
// 渐变与轨道的映射不随填充宽度伸缩。
const GRADIENT = `linear-gradient(to right, ${Array.from({ length: SEGMENTS }, (_, i) => {
  const center = segmentCenter(i);
  return `${trafficQuotaSegmentColor(center)} ${(center * 100).toFixed(1)}%`;
}).join(", ")})`;

/**
 * 填充宽度（百分比），按 1/18 步进。用量每秒微动，步进后只在跨段时才变，
 * 配合 memo 让稳态下整棵子树跳过重渲染。
 */
export function trafficQuotaFillPercent(fraction: number): number {
  const lit = Array.from({ length: SEGMENTS }, (_, i) => i).filter(
    (i) => segmentCenter(i) <= fraction,
  ).length;
  const segments = lit === 0 && fraction > 0 ? SLIVER_RATIO : lit;
  return (segments / SEGMENTS) * 100;
}

interface TrafficQuotaProps
  extends Pick<TrafficDisplay, "remainingLabel" | "detail" | "usageCompact" | "typeLabel"> {
  fillPercent: number;
  reset: TrafficResetDisplay | null;
  /** vnstat 真累计（"91.1 GB"）；模型已按需回退，恒有值。 */
  cumulativeLabel: string;
}

/**
 * 流量额度：左“剩余 · 累计”、右“已用/上限 · N天后重置”，下方一条填充条。
 * 文字都用中性色、不加粗，用量高低只由填充条表达。无上限与有上限同一结构，剩余与上限写 ∞。
 */
export const TrafficQuota = React.memo(function TrafficQuota({
  fillPercent,
  remainingLabel,
  detail,
  usageCompact,
  typeLabel,
  reset,
  cumulativeLabel,
}: TrafficQuotaProps) {
  return (
    <div className="card-metric-section traffic-quota" title={`流量阈值 · ${typeLabel}`}>
      <div className="traffic-quota-head">
        <span className="traffic-quota-label">
          <span className="traffic-quota-summary">
            <Database size={13} strokeWidth={2} aria-hidden />
            <span className="traffic-quota-item">
              <span>剩余</span>
              <span className="traffic-quota-num traffic-quota-remain" title={remainingLabel}>
                {compactBytesLabel(remainingLabel)}
              </span>
            </span>
            <span className="traffic-quota-sep" aria-hidden>
              ·
            </span>
            <span className="traffic-quota-item">
              <span>累计</span>
              <span className="traffic-quota-num" title={cumulativeLabel}>
                {compactBytesLabel(cumulativeLabel)}
              </span>
            </span>
          </span>
        </span>
        <span className="traffic-quota-usage" title={detail}>
          {usageCompact}
          {reset && (
            <span className="traffic-quota-reset" title={reset.title}>
              {" · "}
              {reset.label}
            </span>
          )}
        </span>
      </div>
      <div className="traffic-quota-track" aria-hidden>
        <span className="traffic-quota-fill" style={{ background: GRADIENT }} />
        <span className="traffic-quota-cover" style={{ left: `${fillPercent}%` }} />
      </div>
    </div>
  );
});
