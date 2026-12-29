import type { ReactNode } from "react";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, RefreshCw } from "lucide-react";
import type { NodeTodayTrafficView } from "@/features/traffic/hooks/useTodayTrafficStats";
import type { YesterdayTrafficView } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { formatBytes, formatByteRateLabel, formatClockTime } from "@/utils/format";
import { TrafficCompareBadge } from "./TrafficCompareBadge";

interface RetryButtonProps {
  isFetching: boolean;
  onRetry: () => Promise<unknown>;
  /** 只显示图标时的无障碍名称。 */
  iconOnlyLabel?: string;
}

function RetryButton({ isFetching, onRetry, iconOnlyLabel }: RetryButtonProps) {
  return (
    <button
      type="button"
      className={`node-traffic-popover-retry${isFetching ? " is-spinning" : ""}`}
      onClick={() => void onRetry()}
      disabled={isFetching}
      aria-busy={isFetching}
      aria-label={iconOnlyLabel}
      title={iconOnlyLabel ? "重试" : undefined}
    >
      <RefreshCw size={11} strokeWidth={2.3} />
      {iconOnlyLabel ? null : "重试"}
    </button>
  );
}

interface TrafficRowProps {
  label: string;
  /** null 表示没有可用数据，改显示 status。 */
  traffic: { trafficUp: number; trafficDown: number } | null;
  status: ReactNode;
}

function TrafficRow({ label, traffic, status }: TrafficRowProps) {
  return (
    <div className="node-traffic-table-row" role="row">
      <span role="rowheader" className="node-traffic-table-label">{label}</span>
      {traffic ? (
        <>
          <span role="cell" className="node-traffic-table-value tabular">
            {formatBytes(traffic.trafficUp)}
          </span>
          <span role="cell" className="node-traffic-table-value tabular">
            {formatBytes(traffic.trafficDown)}
          </span>
        </>
      ) : (
        <span role="cell" className="node-traffic-table-status">{status}</span>
      )}
    </div>
  );
}

function PeakCell({
  direction,
  rate,
  at,
}: {
  direction: "up" | "down";
  rate: number | null;
  at: number | null;
}) {
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  // 峰值为 0 时不展示时刻（旧数据可能残留时间戳），与详情页口径一致；
  // 峰值为 null 是“未知”（快照无逐点采样），速率与时刻都显示 —。
  const time = rate != null && rate > 0 && at != null ? formatClockTime(at) : "—";
  return (
    <div className={`node-traffic-peak-cell is-${direction}`}>
      <span className="node-traffic-peak-rate tabular">
        <Icon size={12} strokeWidth={2.6} aria-label={direction === "up" ? "上行" : "下行"} />
        {rate == null ? "—" : formatByteRateLabel(rate)}
      </span>
      <span className="node-traffic-peak-time tabular">{time}</span>
    </div>
  );
}

/** 没有可用数据时，每行显示的状态文字。 */
function trafficStatusText({ isPending, isError }: { isPending: boolean; isError: boolean }) {
  if (isPending) {
    return "加载中…";
  }
  return isError ? "加载失败" : "暂无数据";
}

function TodayErrorNotice({ traffic }: { traffic: NodeTodayTrafficView }) {
  if (!traffic.isError) {
    return null;
  }
  if (traffic.stat) {
    return (
      <div className="node-traffic-popover-error is-stale" role="alert">
        <span>更新失败，当前为缓存数据</span>
        <RetryButton
          isFetching={traffic.isFetching}
          onRetry={traffic.refetch}
          iconOnlyLabel="重试更新今日流量"
        />
      </div>
    );
  }
  return (
    <div className="node-traffic-popover-error">
      <span>今日流量加载失败</span>
      <RetryButton isFetching={traffic.isFetching} onRetry={traffic.refetch} />
    </div>
  );
}

function CompareRow({
  today,
  yesterday,
  incomplete,
}: {
  today: { trafficUp: number; trafficDown: number };
  yesterday: { trafficUp: number; trafficDown: number };
  incomplete: boolean;
}) {
  return (
    <div className="node-traffic-table-row is-compare" role="row">
      <span role="rowheader" className="node-traffic-table-label" title="今日截至目前 对比 昨日全天">
        对比
      </span>
      {(["trafficUp", "trafficDown"] as const).map((key) => (
        <span key={key} role="cell" className="node-traffic-table-value">
          <TrafficCompareBadge
            today={today[key]}
            yesterday={yesterday[key]}
            incomplete={incomplete}
          />
        </span>
      ))}
    </div>
  );
}

function PopoverFoot({ isCompatible, updatedAt }: { isCompatible: boolean; updatedAt: number }) {
  return (
    <div className="node-traffic-popover-foot">
      <span>
        {isCompatible ? "按记录采样" : "按 5 分钟采样"}
        {updatedAt > 0 && <> · 更新 {formatClockTime(updatedAt)}</>}
      </span>
      <Link to="/traffic" className="node-traffic-popover-link">
        查看详情
      </Link>
    </div>
  );
}

/** 流量弹层内容：今日与昨日两路独立加载、独立失败。 */
export function TrafficPopoverBody({
  traffic,
  yesterday,
}: {
  traffic: NodeTodayTrafficView;
  yesterday: YesterdayTrafficView;
}) {
  // 今日和昨天都没回来时才显示加载态；否则按行各自展示。
  const bothLoading = [traffic, yesterday].every((view) => view.isPending && !view.stat);
  if (bothLoading) {
    return <div className="node-traffic-popover-empty">正在加载流量统计…</div>;
  }

  const todayStat = traffic.stat?.hasSamples ? traffic.stat : null;
  const yesterdayStat = yesterday.stat?.hasSamples ? yesterday.stat : null;
  const todayStatus = trafficStatusText(traffic);
  const canRetryYesterday = yesterday.isError && !yesterday.isPending;

  return (
    <>
      <TodayErrorNotice traffic={traffic} />
      <div className="node-traffic-popover-title">
        <span>流量统计</span>
        {[traffic.source, yesterday.source].includes("records") && (
          <span className="node-traffic-popover-badge">兼容模式</span>
        )}
      </div>

      <section className="node-traffic-section" aria-label="流量">
        <div className="node-traffic-table" role="table">
          <div className="node-traffic-table-row is-head" role="row">
            <span role="columnheader" className="node-traffic-table-label" />
            <span role="columnheader" className="node-traffic-table-head is-up">
              <ArrowUp size={11} strokeWidth={2.6} aria-hidden />
              上行
            </span>
            <span role="columnheader" className="node-traffic-table-head is-down">
              <ArrowDown size={11} strokeWidth={2.6} aria-hidden />
              下行
            </span>
          </div>
          <TrafficRow label="今日" traffic={todayStat} status={todayStatus} />
          <TrafficRow
            label="昨日"
            traffic={yesterdayStat}
            status={
              <>
                {trafficStatusText(yesterday)}
                {canRetryYesterday && (
                  <RetryButton isFetching={yesterday.isFetching} onRetry={yesterday.refetch} />
                )}
              </>
            }
          />
          {todayStat && yesterdayStat && (
            <CompareRow
              today={todayStat}
              yesterday={yesterdayStat}
              incomplete={yesterday.incomplete}
            />
          )}
        </div>
        {yesterdayStat && yesterday.incomplete && (
          <div className="node-traffic-popover-incomplete">昨日数据不完整，仅供参考</div>
        )}
      </section>

      <section className="node-traffic-section is-peak" aria-label="今日峰值">
        <div className="node-traffic-section-title">今日峰值</div>
        {todayStat ? (
          <div className="node-traffic-peak">
            <PeakCell direction="up" rate={todayStat.peakUp} at={todayStat.peakUpAt} />
            <PeakCell direction="down" rate={todayStat.peakDown} at={todayStat.peakDownAt} />
          </div>
        ) : (
          <div className="node-traffic-table-status">{todayStatus}</div>
        )}
      </section>

      <PopoverFoot
        isCompatible={traffic.source === "records"}
        updatedAt={traffic.dataUpdatedAt || yesterday.dataUpdatedAt}
      />
    </>
  );
}
