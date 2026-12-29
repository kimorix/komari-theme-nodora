import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Info } from "lucide-react";
import { YESTERDAY_STATUS_TEXT } from "@/features/traffic/model/yesterdayStatus";
import { CLOCK_TIME_FORMATTER, formatByteRateLabel } from "@/utils/format";
import { IncompleteHint } from "./IncompleteHint";
import { summaryViewOf } from "./summaryView";
import { formatPeakTime, type Direction, type PeakPick } from "./trafficPageModel";
import type { TrafficPageData } from "./useTrafficPage";

const DIRECTIONS = {
  up: { label: "上行", Icon: ArrowUp },
  down: { label: "下行", Icon: ArrowDown },
} as const;

/** 手机端汇总：今日流量卡 + 采样峰值卡。 */
export function SummaryMobile({ data }: { data: TrafficPageData }) {
  const { peakUp, peakDown } = data.today;
  return (
    <section className="traffic-summary-grid" aria-label="今日流量汇总">
      <TodayCard data={data} />
      <article className="traffic-summary-card">
        <div className="traffic-summary-head">
          <span className="assets-eyebrow">今日采样峰值</span>
          <span>统计至 {CLOCK_TIME_FORMATTER.format(data.updatedAt)}</span>
        </div>
        <div className="traffic-summary-peak-list">
          <PeakRow direction="up" pick={peakUp} />
          <PeakRow direction="down" pick={peakDown} />
        </div>
      </article>
    </section>
  );
}

/**
 * 总量大字 + 右侧“较昨日”；上行 / 下行两格并排，标签、数值、涨跌胶囊位置固定，不随数字长短跳；
 * 昨日一行左总量右 ↑ · ↓。
 */
function TodayCard({ data }: { data: TrafficPageData }) {
  const view = summaryViewOf(data);
  const { yesterdayStatus } = data;
  return (
    <article className="traffic-summary-card traffic-today-m" data-tip-boundary>
      <div className="traffic-summary-head">
        <span className="assets-eyebrow">今日流量</span>
        <span>
          {view.dayLabel} · 截至 {CLOCK_TIME_FORMATTER.format(data.updatedAt)}
        </span>
      </div>
      <div className="traffic-today-m-total">
        <strong className="traffic-summary-total">{view.total}</strong>
        {view.compare && (
          <span className="traffic-today-m-vs">
            <span>较昨日</span>
            {view.compare.total}
          </span>
        )}
      </div>
      <div className="traffic-today-m-dirs">
        <DirectionTile direction="up" value={view.up} compare={view.compare?.up} />
        <DirectionTile direction="down" value={view.down} compare={view.compare?.down} />
      </div>
      <div className="traffic-today-m-yesterday">
        <span className="traffic-today-m-yesterday-main">
          <span className="traffic-summary-yesterday-label">昨日</span>
          {yesterdayStatus === "ready" ? (
            <strong>{view.yesterday?.total}</strong>
          ) : (
            <span className="traffic-no-data">{YESTERDAY_STATUS_TEXT[yesterdayStatus]}</span>
          )}
        </span>
        {view.yesterday && (
          <span className="traffic-summary-yesterday-dirs">{view.yesterday.dirs}</span>
        )}
      </div>
      {view.yesterday && (
        <IncompleteHint
          yesterday={data.yesterday}
          className="traffic-today-m-incomplete"
          icon={<Info size={12} strokeWidth={2.4} aria-hidden />}
          trailing={<ChevronRight size={12} strokeWidth={2.4} aria-hidden />}
        />
      )}
    </article>
  );
}

interface DirectionTileProps {
  direction: Direction;
  value: string;
  compare: ReactNode;
}

function DirectionTile({ direction, value, compare }: DirectionTileProps) {
  const { label, Icon } = DIRECTIONS[direction];
  return (
    <div className="traffic-today-m-tile">
      <span className="traffic-today-m-tile-head">
        <span className="traffic-today-m-tile-label">
          <Icon size={12} strokeWidth={2.4} aria-hidden />
          {label}
        </span>
        {compare}
      </span>
      <strong className="traffic-today-m-tile-value">{value}</strong>
    </div>
  );
}

function peakNote(pick: PeakPick | null): string {
  if (pick?.value) {
    return `${pick.node.name} · ${formatPeakTime(pick.timeMs, pick.value)}`;
  }
  return pick && pick.value == null ? "峰值未知" : "暂无峰值";
}

function PeakRow({ direction, pick }: { direction: Direction; pick: PeakPick | null }) {
  const { label, Icon } = DIRECTIONS[direction];
  return (
    <div className="traffic-summary-peak-row">
      <span className="traffic-summary-peak-label">
        <Icon size={13} strokeWidth={2.4} aria-hidden />
        {label}
      </span>
      <span className="traffic-summary-peak-main">
        <strong>{pick?.value == null ? "—" : formatByteRateLabel(pick.value)}</strong>
        <small>{peakNote(pick)}</small>
      </span>
    </div>
  );
}
