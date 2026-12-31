import { clsx } from "clsx";
import type { PeakView, QuotaDailyView } from "@/features/nodes/model/styledViews";

const ARROW = { up: "↑", down: "↓" } as const;
type Direction = keyof typeof ARROW;

/**
 * 流量额度下的今日 / 今日峰值 / 预计剩余三行。无采样时各格显示 —；
 * 预计剩余只在算得出预测时出现（有限额、有重置日、本周期已有用量），算不出不编数、不占位。
 */
export function QuotaDailyStats({ daily }: { daily: QuotaDailyView }) {
  const { forecast } = daily;
  return (
    <div className="quota-daily">
      {daily.showTodayTraffic && (
        <>
          <div className="quota-daily-row">
            <span className="quota-daily-label">今日</span>
            <TodayValue direction="up" text={daily.todayUp} />
            <TodayValue direction="down" text={daily.todayDown} />
          </div>
          <div className="quota-daily-row">
            <span className="quota-daily-label">今日峰值</span>
            <PeakValue direction="up" peak={daily.peakUp} />
            <PeakValue direction="down" peak={daily.peakDown} />
          </div>
        </>
      )}
      {forecast && (
        <div className="quota-daily-row">
          <span className="quota-daily-label">预计剩余</span>
          <span className="quota-daily-estimate" title={forecast.title}>
            约 {forecast.label}{" "}
            <span className="quota-daily-note">按近 {forecast.sampleDays} 天日均 · 周期结束</span>
          </span>
        </div>
      )}
    </div>
  );
}

function TodayValue({ direction, text }: { direction: Direction; text: string | null }) {
  return (
    <span className={clsx("quota-daily-value", `is-${direction}`, !text && "is-empty")}>
      {ARROW[direction]} {text ?? "—"}
    </span>
  );
}

/** 峰值格：速度在上，出现时刻小字在正下方居中；峰值未知或为 0 时时刻显示 —。 */
function PeakValue({ direction, peak }: { direction: Direction; peak: PeakView | null }) {
  if (!peak) {
    return <span className={`quota-daily-value is-${direction} is-empty`}>—</span>;
  }
  return (
    <span className={`quota-daily-value is-${direction}`}>
      <span className="quota-daily-value-wrap">
        <span className="quota-daily-value-line">
          {ARROW[direction]} {[peak.value, peak.unit].filter(Boolean).join(" ")}
        </span>
        <span className="quota-daily-time">{peak.at ?? "—"}</span>
      </span>
    </span>
  );
}
