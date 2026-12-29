import { Database } from "lucide-react";
import type { TrafficResetDisplay } from "@/utils/trafficReset";
import { compactBytesLabel } from "@/utils/quotaSummary";

/**
 * 卡片流量额度合并行的左半边：[db] 今日 5.41G · 剩余 221G（1.8.950 方案 A）。
 * 今日、剩余两个数是最常看的，但按用户确认的口径不加粗，只用主文字色和正常字重区分层级，
 * heat 配色仍只由下方进度条承载。
 *
 * todayLabel：undefined 表示这一处不显示今日（如详情 sheet，下方已有今日行）；
 * null 表示今日用量还没就绪，显示 —。无上限节点与有上限同一结构，剩余写“∞”（1.8.959 用户要求）。
 * cumulativeLabel（1.8.961）：vnstat 真累计（cumulativeUp + cumulativeDown），完整格式
 * （"91.1 GB"，内部压成 "91.1G"）；undefined 不显示这一项，null 显示 —。
 */
export function TrafficQuotaLabel({
  remainingLabel,
  todayLabel,
  cumulativeLabel,
}: {
  remainingLabel: string;
  todayLabel?: string | null;
  cumulativeLabel?: string | null;
}) {
  const showToday = todayLabel !== undefined;
  const showCumulative = cumulativeLabel !== undefined;
  return (
    <span className="traffic-quota-label">
      <span className="traffic-quota-summary">
        <Database size={13} strokeWidth={2} aria-hidden />
        {showToday && (
          <span className="traffic-quota-item">
            <span>今日</span>
            <span className="traffic-quota-num" title={todayLabel ?? undefined}>
              {todayLabel != null ? compactBytesLabel(todayLabel) : "—"}
            </span>
          </span>
        )}
        {showToday && (
          <span className="traffic-quota-sep" aria-hidden>
            ·
          </span>
        )}
        <span className="traffic-quota-item">
          <span>剩余</span>
          <span className="traffic-quota-num traffic-quota-remain" title={remainingLabel}>
            {compactBytesLabel(remainingLabel)}
          </span>
        </span>
        {showCumulative && (
          <span className="traffic-quota-sep" aria-hidden>
            ·
          </span>
        )}
        {showCumulative && (
          <span className="traffic-quota-item">
            <span>累计</span>
            <span className="traffic-quota-num" title={cumulativeLabel ?? undefined}>
              {cumulativeLabel != null ? compactBytesLabel(cumulativeLabel) : "—"}
            </span>
          </span>
        )}
      </span>
    </span>
  );
}

/** 合并行右侧小字：已用/上限 · N天后重置；无上限同一格式，上限写 ∞（“66.0G/∞”）。 */
export function TrafficQuotaMeta({
  usageCompact,
  detail,
  reset,
}: {
  usageCompact: string;
  detail: string;
  reset: TrafficResetDisplay | null;
}) {
  return (
    <span className="traffic-quota-usage" title={detail}>
      {usageCompact}
      {reset && (
        <span className="traffic-quota-reset" title={reset.title}>
          {" · "}
          {reset.label}
        </span>
      )}
    </span>
  );
}
