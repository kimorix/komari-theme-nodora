import { Link } from "react-router";
import { ArrowDown, ArrowUp, CircleAlert } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { YESTERDAY_STATUS_TEXT } from "@/features/traffic/model/yesterdayStatus";
import { formatByteRateLabel } from "@/utils/format";
import { IncompleteHint } from "./IncompleteHint";
import { summaryViewOf } from "./summaryView";
import { formatPeakTime, type Direction, type PeakPick } from "./trafficPageModel";
import type { TrafficPageData } from "./useTrafficPage";

/**
 * 桌面端（>720px）汇总卡。两张卡共用同一套 5 行网格：
 * 标题行 / 小标签行 / 主数值行 / 次要行 / 底部说明行，外层用 CSS subgrid 让两卡每一行等高，
 * 所以标题、主数值底边、次要行、底部分隔线在两卡之间都在同一水平线上；卡内再分左右两栏，
 * 左卡的“上行 / 下行”与右卡的“上行峰值 / 下行峰值”也落在同一列线上。
 */
export function SummaryDesktop({ data }: { data: TrafficPageData }) {
  return (
    <section className="traffic-summary-grid is-desktop" aria-label="今日流量汇总">
      <TodayCard data={data} />
      <PeakCard data={data} />
    </section>
  );
}

function TodayCard({ data }: { data: TrafficPageData }) {
  const view = summaryViewOf(data);
  const { yesterdayStatus } = data;
  return (
    <article className="traffic-sum-card" data-tip-boundary aria-label="今日流量">
      <header className="traffic-sum-head">
        <span className="assets-eyebrow">今日流量</span>
        <span className="traffic-sum-meta">{view.dayLabel}</span>
      </header>
      <span className="traffic-sum-label is-span">上下行合计</span>
      <div className="traffic-sum-value is-span">
        <strong className="traffic-sum-total">{view.total}</strong>
        {view.compare && (
          <span className="traffic-sum-vs">
            <span>较昨日同时段</span>
            {view.compare.total}
          </span>
        )}
      </div>
      <div className="traffic-sum-sub">
        <span className="traffic-sum-dir-label">
          <ArrowUp size={12} strokeWidth={2.4} aria-hidden />
          上行
        </span>
        <strong>{view.up}</strong>
        {view.compare?.up}
      </div>
      <div className="traffic-sum-sub">
        <span className="traffic-sum-dir-label">
          <ArrowDown size={12} strokeWidth={2.4} aria-hidden />
          下行
        </span>
        <strong>{view.down}</strong>
        {view.compare?.down}
      </div>
      <footer className="traffic-sum-foot">
        <span className="traffic-sum-foot-main">
          <span className="traffic-sum-foot-label">昨日全天</span>
          {view.yesterday && (
            <>
              <strong>{view.yesterday.total}</strong>
              <span className="traffic-sum-foot-dirs">{view.yesterday.dirs}</span>
            </>
          )}
          {yesterdayStatus !== "ready" && (
            <span className="traffic-no-data">{YESTERDAY_STATUS_TEXT[yesterdayStatus]}</span>
          )}
        </span>
        {view.yesterday && (
          <IncompleteHint
            yesterday={data.yesterday}
            className="traffic-sum-incomplete"
            icon={<CircleAlert size={12} strokeWidth={2.4} aria-hidden />}
          />
        )}
      </footer>
    </article>
  );
}

function PeakCard({ data }: { data: TrafficPageData }) {
  const { sampledCount, peakUp, peakDown } = data.today;
  return (
    <article className="traffic-sum-card is-peak" aria-label="今日采样峰值">
      <header className="traffic-sum-head">
        <span className="assets-eyebrow">今日采样峰值</span>
        <span className="traffic-sum-meta">
          {sampledCount > 0 ? `${sampledCount} 台节点中最高` : "暂无采样"}
        </span>
      </header>
      <PeakColumn direction="up" pick={peakUp} />
      <PeakColumn direction="down" pick={peakDown} />
      <footer className="traffic-sum-foot">
        <span className="traffic-sum-foot-note">峰值按历史采样点计算，可能低于瞬时最高值</span>
      </footer>
    </article>
  );
}

function PeakColumn({ direction, pick }: { direction: Direction; pick: PeakPick | null }) {
  const isUp = direction === "up";
  const Icon = isUp ? ArrowUp : ArrowDown;
  return (
    <>
      <span className="traffic-sum-label" data-col={direction}>
        <Icon size={12} strokeWidth={2.4} aria-hidden />
        {isUp ? "上行峰值" : "下行峰值"}
      </span>
      <strong className="traffic-sum-peak" data-col={direction}>
        {pick?.value == null ? "—" : formatByteRateLabel(pick.value)}
      </strong>
      <span className="traffic-sum-peak-node" data-col={direction}>
        <PeakNode pick={pick} />
      </span>
    </>
  );
}

function PeakNode({ pick }: { pick: PeakPick | null }) {
  if (!pick?.value) {
    return (
      <span className="traffic-no-data">
        {pick && pick.value == null ? "峰值未知" : "暂无峰值"}
      </span>
    );
  }
  const { node, value, timeMs } = pick;
  return (
    <>
      <Link
        to={`/instance/${encodeURIComponent(node.uuid)}`}
        className="traffic-sum-peak-link"
        title={node.name}
      >
        <Flag region={node.region} size={12} />
        <span>{node.name}</span>
      </Link>
      <span className="traffic-sum-peak-time">{formatPeakTime(timeMs, value)}</span>
    </>
  );
}
