import { Link } from "react-router";
import { clsx } from "clsx";
import { ChevronLeft, RefreshCw } from "lucide-react";
import { CLOCK_TIME_FORMATTER } from "@/utils/format";

interface TrafficTopbarProps {
  mobile: boolean;
  /** 今日数据统计到的时刻；还没有数据时为 null。 */
  updatedAt: number | null;
  refreshing: boolean;
  disabled: boolean;
  onRefresh: () => void;
}

export function TrafficTopbar({
  mobile,
  updatedAt,
  refreshing,
  disabled,
  onRefresh,
}: TrafficTopbarProps) {
  return (
    <div className="traffic-topbar flex items-center justify-between gap-3">
      <Link to="/" className="instance-page-back">
        <ChevronLeft size={14} />
        返回
      </Link>
      {mobile ? (
        <button
          type="button"
          className={clsx("cost-summary-action", refreshing && "is-spinning")}
          onClick={onRefresh}
          disabled={refreshing || disabled}
          aria-busy={refreshing}
          aria-label="刷新今日流量统计"
          title="刷新"
        >
          <RefreshCw size={16} />
        </button>
      ) : (
        // 桌面端：刷新按钮带文字，并把“统计至”放在旁边，用户一眼知道数据有多新、刷新刷的是什么。
        <div className="traffic-topbar-actions">
          {updatedAt != null && (
            <span className="traffic-updated" aria-live="polite">
              统计至 {CLOCK_TIME_FORMATTER.format(updatedAt)}
            </span>
          )}
          <button
            type="button"
            className={clsx("traffic-refresh", refreshing && "is-spinning")}
            onClick={onRefresh}
            disabled={refreshing || disabled}
            aria-busy={refreshing}
            aria-label="刷新今日与昨日流量统计"
          >
            <RefreshCw size={14} strokeWidth={2.2} aria-hidden />
            <span>{refreshing ? "刷新中" : "刷新"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
