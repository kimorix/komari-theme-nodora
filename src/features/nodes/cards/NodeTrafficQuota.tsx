import { memo } from "react";
import { formatBytes } from "@/utils/format";
import { clamp } from "@/utils/numbers";
import { trafficQuotaSegmentColor } from "@/features/nodes/model/metricTone";
import { TrafficQuotaLabel, TrafficQuotaMeta } from "./TrafficQuotaLabel";
import type { TrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import { TRAFFIC_SLIVER_RATIO } from "./nodeCardShared";

const TRAFFIC_QUOTA_SEGMENTS = 18;

// 位置色是纯常量(trafficQuotaSegmentColor 只依赖位置、与主题无关),预计算一次,避免每
// ~1s metrics tick 重跑 OKLCH 插值 + 字符串构造。连续填充条用它们拼成整条绿→黄→红渐变,
// 再由右侧遮罩按 litCount 盖掉未用部分,渐变与轨道的映射不随填充宽度伸缩。
const TRAFFIC_QUOTA_SEGMENT_COLORS = Array.from(
  { length: TRAFFIC_QUOTA_SEGMENTS },
  (_, i) => trafficQuotaSegmentColor((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS),
);
const TRAFFIC_QUOTA_GRADIENT = `linear-gradient(to right, ${TRAFFIC_QUOTA_SEGMENT_COLORS.map(
  (color, i) => `${color} ${(((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS) * 100).toFixed(1)}%`,
).join(", ")})`;

// 点亮段数:段 i 亮 ⇔ (i+0.5)/N <= fraction。抽成整数后传给 memo 化的 NodeTrafficQuota ——
// fraction 每 tick 微动,但 litCount 只在跨越 1/N 边界时才变,于是稳态下整棵配额条子树能跳过重渲染。
//
// 用量非零但连半段(0.5/18≈2.8%)都点不亮时,返回哨兵值 -1,而不是直接借用 1(点亮整段)——
// 借整段会把 0.01% 的用量夸张成 2.8%。NodeTrafficQuota 看到 -1 会把第 0 段画成"段内一道细边"
// (TRAFFIC_SLIVER_RATIO,与小卡共用同一比例语义),既提示"用过一点"又不失真。这仍是一个离散
// 哨兵值而非连续量,不会破坏上面说的"稳态跳过重渲染"。
export function trafficQuotaLitCount(fraction: number) {
  let count = 0;
  for (let i = 0; i < TRAFFIC_QUOTA_SEGMENTS; i++) {
    if ((i + 0.5) / TRAFFIC_QUOTA_SEGMENTS <= fraction) {
      count += 1;
    } else {
      break;
    }
  }
  if (count === 0 && fraction > 0) {
    return -1;
  }
  return count;
}

// 流量阈值行:左“今日 · 剩余”、右 used/limit · 重置(都用中性色、不加粗,不抢眼),
// 下方为一条连续填充条:整条渐变固定画满轨道,右侧遮罩按 litCount 盖掉未用部分,
// 前沿位置即用量比例,中段不再按 18 格离散跳变。memo + litCount:父卡片每 tick 重渲染,
// 但只要点亮段数与文案没变就整棵跳过;填充宽度仍以 litCount 步进(最多 1/18 的台阶),
// 换取稳态零重渲染,且永不夸大用量。litCount === -1 的哨兵值仍保留:用量非零但连半段
// 都点不亮时只露一道细边(宽度与小卡共用 TRAFFIC_SLIVER_RATIO / 18 的语义),见
// trafficQuotaLitCount 顶部注释。
export const NodeTrafficQuota = memo(function NodeTrafficQuota({
  litCount,
  remainingLabel,
  detail,
  usageCompact,
  typeLabel,
  reset,
  todayUp,
  todayDown,
  cumulativeLabel,
  showTodayUsage,
}: {
  litCount: number;
  remainingLabel: string;
  detail: string;
  usageCompact: string;
  typeLabel: string;
  reset: TrafficResetDisplay | null;
  /** 今日上行/下行（字节）；未就绪时为 null，行内显示 —。 */
  todayUp: number | null;
  todayDown: number | null;
  /** vnstat 真累计（"91.1 GB"）；模型已按需回退，恒有值。 */
  cumulativeLabel: string;
  /** 只在大卡显示今日用量；详情 sheet 里 NodeQuotaDailyStats 已有今日行。 */
  showTodayUsage: boolean;
}) {
  // 无上限节点不再单独分支：fraction 为 0 → litCount 0，遮罩从 0% 盖满，
  // 与“有上限、用量为 0”的节点画法完全相同。
  const filledPct =
    litCount === -1
      ? (TRAFFIC_SLIVER_RATIO / TRAFFIC_QUOTA_SEGMENTS) * 100
      : (clamp(litCount, 0, TRAFFIC_QUOTA_SEGMENTS) /
          TRAFFIC_QUOTA_SEGMENTS) *
        100;
  // 今日与剩余合并成一行：原先“今日用量”单独占一行、右边大片空白。
  const todayTotal = todayUp != null && todayDown != null ? formatBytes(todayUp + todayDown) : null;
  const todayLabel = showTodayUsage ? todayTotal : undefined;
  return (
    <div
      className="card-metric-section traffic-quota"
      title={`流量阈值 · ${typeLabel}`}
    >
      <div className="traffic-quota-head">
        <TrafficQuotaLabel
          remainingLabel={remainingLabel}
          todayLabel={todayLabel}
          cumulativeLabel={cumulativeLabel}
        />
        <TrafficQuotaMeta
          usageCompact={usageCompact}
          detail={detail}
          reset={reset}
        />
      </div>
      <div className="traffic-quota-track" aria-hidden>
        <span
          className="traffic-quota-fill"
          style={{ background: TRAFFIC_QUOTA_GRADIENT }}
        />
        <span
          className="traffic-quota-cover"
          style={{ left: `${filledPct}%` }}
        />
      </div>
    </div>
  );
});
