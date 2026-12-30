import type { CSSProperties, ReactNode } from "react";
import { usageInkTone } from "@/features/nodes/model/metricTone";
import { clamp } from "@/utils/numbers";
import "@/features/nodes/home/styles/gauge.css";

export type GaugeTone = "cpu" | "ram" | "disk";

interface GaugeProps {
  tone: GaugeTone;
  label: ReactNode;
  /** 百分比；没有数据为 null。 */
  value: number | null;
  /** 悬停说明：核数，或已用 / 总量。 */
  detail: string;
  /** 把说明也写在界面上；是否显示由所在区域的样式决定。 */
  showDetail?: boolean;
  digits?: number;
  /** 占用高时数字与条变色；离线的旧值不变色。 */
  alarm?: boolean;
}

/** CPU / 内存 / 磁盘的“标签 + 百分比 + 细条”。 */
export function Gauge({
  tone,
  label,
  value,
  detail,
  showDetail = false,
  digits = 0,
  alarm = true,
}: GaugeProps) {
  const level = alarm && value != null ? usageInkTone(value) : null;
  const fraction = clamp(value ?? 0, 0, 100);
  return (
    <div className="gauge" data-tone={tone} data-level={level ?? undefined} title={detail}>
      <span>{label}</span>
      <b>
        {value == null ? "—" : value.toFixed(digits).replace(/\.0$/, "")}
        {value != null && <small>%</small>}
      </b>
      <i aria-hidden style={{ "--fraction": `${fraction}%` } as CSSProperties} />
      {showDetail && <em>{detail}</em>}
    </div>
  );
}
