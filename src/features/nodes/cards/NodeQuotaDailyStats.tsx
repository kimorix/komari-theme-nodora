import { useMinuteClock } from "@/hooks/useClock";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { formatBytes, formatByteRateLabel, formatClockTime } from "@/utils/format";
import { resolveTrafficUsage } from "@/features/traffic/model/traffic";
import {
  estimateRemainingTraffic,
  getTrafficCycleProgress,
} from "@/features/traffic/model/trafficForecast";
import type { TrafficResetDisplay } from "@/features/traffic/model/trafficReset";

// 流量额度下的今日 / 今日峰值 / 预计剩余三行（详情页顶卡、分栏摘要 sheet 限定）。
// 放在 NodeTrafficQuota 下方、细线分隔，不新增 CardSection。
// 今日与峰值与流量弹窗同源（useNodeTodayTraffic）；挂载即查，
// enabled 由调用方（NodeCard sheet）把主题开关传进来。
// 无采样时各格显示 —；预计剩余只在能算出预测时出现（有限额、有重置日、
// 本周期已有用量），算不出不编数、不占位。
export function NodeQuotaDailyStats({
  uuid,
  enabled = true,
  trafficLimitType,
  trafficLimit,
  trafficUp,
  trafficDown,
  trafficReset,
}: {
  uuid: string;
  enabled?: boolean;
  trafficLimitType: string | null | undefined;
  trafficLimit: number;
  trafficUp: number;
  trafficDown: number;
  trafficReset: TrafficResetDisplay | null;
}) {
  const now = useMinuteClock();
  const today = useNodeTodayTraffic(uuid, enabled);

  const stat = today.stat;
  // 与弹层口径一致：有采样才算就绪；加载中、失败、无采样一律按无数据处理。
  const todayReady = stat != null && stat.hasSamples;

  const usage = resolveTrafficUsage(trafficLimitType, trafficUp, trafficDown, trafficLimit);
  const cycle = trafficReset ? getTrafficCycleProgress(trafficReset.day, now) : null;
  const forecast =
    !usage.unlimited && cycle
      ? estimateRemainingTraffic({
          remaining: usage.remaining,
          used: usage.used,
          unlimited: usage.unlimited,
          elapsedDays: cycle.elapsedDays,
          daysLeft: cycle.daysLeft,
        })
      : null;

  return (
    <div className="quota-daily">
      <div className="quota-daily-row">
        <span className="quota-daily-label">今日</span>
        <span className={`quota-daily-value is-up${todayReady ? "" : " is-empty"}`}>
          ↑ {todayReady ? formatBytes(stat.trafficUp) : "—"}
        </span>
        <span className={`quota-daily-value is-down${todayReady ? "" : " is-empty"}`}>
          ↓ {todayReady ? formatBytes(stat.trafficDown) : "—"}
        </span>
      </div>
      <div className="quota-daily-row">
        <span className="quota-daily-label">今日峰值</span>
        <QuotaPeakValue
          direction="up"
          rate={todayReady ? stat.peakUp : 0}
          at={todayReady ? stat.peakUpAt : null}
          ready={todayReady}
        />
        <QuotaPeakValue
          direction="down"
          rate={todayReady ? stat.peakDown : 0}
          at={todayReady ? stat.peakDownAt : null}
          ready={todayReady}
        />
      </div>
      {forecast && (
        <div className="quota-daily-row">
          <span className="quota-daily-label">预计剩余</span>
          <span
            className="quota-daily-estimate"
            title={`按近 ${forecast.sampleDays} 天日均（${formatBytes(forecast.dailyAvgBytes)}/天）预测`}
          >
            约 {formatBytes(forecast.estimateBytes)}{" "}
            <span className="quota-daily-note">
              按近 {forecast.sampleDays} 天日均 · 周期结束
            </span>
          </span>
        </div>
      )}
    </div>
  );
}

// 峰值格：速度在上、出现时刻小字在下，时刻在数值正下方居中。
// 无采样时整格显示 —；有采样但峰值为 0 时不显示时刻（旧数据可能残留时间戳），
// 与弹层、详情页的口径一致。
function QuotaPeakValue({
  direction,
  rate,
  at,
  ready,
}: {
  direction: "up" | "down";
  rate: number | null;
  at: number | null;
  ready: boolean;
}) {
  const arrow = direction === "up" ? "↑" : "↓";
  if (!ready) {
    return <span className={`quota-daily-value is-${direction} is-empty`}>—</span>;
  }
  // rate 为 null 是“未知”（快照无逐点采样），显示 —，不与 0（实测无峰值）混同。
  if (rate == null) {
    return (
      <span className={`quota-daily-value is-${direction}`}>
        <span className="quota-daily-value-wrap">
          <span className="quota-daily-value-line">
            {arrow} —
          </span>
          <span className="quota-daily-time">—</span>
        </span>
      </span>
    );
  }
  const time = rate > 0 && at != null ? formatClockTime(at) : "—";
  return (
    <span className={`quota-daily-value is-${direction}`}>
      <span className="quota-daily-value-wrap">
        <span className="quota-daily-value-line">
          {arrow} {formatByteRateLabel(rate)}
        </span>
        <span className="quota-daily-time">{time}</span>
      </span>
    </span>
  );
}
