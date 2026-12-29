import {
  YESTERDAY_STATUS_TEXT,
  type YesterdayStatus,
} from "@/features/traffic/model/yesterdayStatus";
import { Link } from "react-router";
import { ArrowDown, ArrowUp, CircleAlert } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { InfoTip } from "@/components/ui/InfoTip";
import { TrafficCompareBadge } from "./TrafficCompareBadge";
import { CLOCK_TIME_FORMATTER, formatByteRateLabel, formatBytes } from "@/utils/format";
import type { YesterdaySummary } from "@/features/traffic/model/yesterdaySummary";
import type { NodeInfo } from "@/types/komari";

/** 提示框里最多点名几台，多了用“等 N 台”收尾。与手机端同一口径。 */
const INCOMPLETE_NAME_LIMIT = 4;

function formatNameList(names: readonly string[]): string {
  if (names.length <= INCOMPLETE_NAME_LIMIT) {
    return names.join("、");
  }
  return `${names.slice(0, INCOMPLETE_NAME_LIMIT).join("、")} 等 ${names.length} 台`;
}

/**
 * 桌面端（>720px）汇总卡。两张卡共用同一套 5 行网格：
 * 标题行 / 小标签行 / 主数值行 / 次要行 / 底部说明行，外层用 CSS subgrid 让两卡每一行等高，
 * 所以标题、主数值底边、次要行、底部分隔线在两卡之间都在同一水平线上；卡内再分左右两栏，
 * 左卡的“上行 / 下行”与右卡的“上行峰值 / 下行峰值”也落在同一列线上。
 */
export function TodayTrafficSummaryDesktop({
  dayLabel,
  hasToday,
  totalUp,
  totalDown,
  yesterday,
  yesterdayStatus,
  basisText,
}: {
  dayLabel: string;
  hasToday: boolean;
  totalUp: number;
  totalDown: number;
  yesterday: YesterdaySummary;
  yesterdayStatus: YesterdayStatus;
  /** 对比口径说明（同时段实测 / 折算），用于胶囊 title 与提示。 */
  basisText: string;
}) {
  const canCompare = hasToday && yesterdayStatus === "ready";
  const noComparable = yesterday.compare.nodes === 0;
  const incomplete = yesterday.incompleteNames;
  const compare = (today: number, base: number) => (
    <TrafficCompareBadge
      today={today}
      yesterday={base}
      incomplete={noComparable}
      basis={basisText}
    />
  );
  return (
    <article className="traffic-sum-card" data-tip-boundary aria-label="今日流量">
      <header className="traffic-sum-head">
        <span className="assets-eyebrow">今日流量</span>
        <span className="traffic-sum-meta">{dayLabel}</span>
      </header>
      <span className="traffic-sum-label is-span">上下行合计</span>
      <div className="traffic-sum-value is-span">
        <strong className="traffic-sum-total">{hasToday ? formatBytes(totalUp + totalDown) : "—"}</strong>
        {canCompare && (
          <span className="traffic-sum-vs">
            <span>较昨日同时段</span>
            <TrafficCompareBadge
              today={yesterday.compare.todayUp + yesterday.compare.todayDown}
              yesterday={yesterday.compare.yesterdayUp + yesterday.compare.yesterdayDown}
              incomplete={noComparable}
              basis={basisText}
              className="is-plain"
            />
          </span>
        )}
      </div>
      <div className="traffic-sum-sub">
        <span className="traffic-sum-dir-label">
          <ArrowUp size={12} strokeWidth={2.4} aria-hidden />
          上行
        </span>
        <strong>{hasToday ? formatBytes(totalUp) : "—"}</strong>
        {canCompare && compare(yesterday.compare.todayUp, yesterday.compare.yesterdayUp)}
      </div>
      <div className="traffic-sum-sub">
        <span className="traffic-sum-dir-label">
          <ArrowDown size={12} strokeWidth={2.4} aria-hidden />
          下行
        </span>
        <strong>{hasToday ? formatBytes(totalDown) : "—"}</strong>
        {canCompare && compare(yesterday.compare.todayDown, yesterday.compare.yesterdayDown)}
      </div>
      <footer className="traffic-sum-foot">
        <span className="traffic-sum-foot-main">
          <span className="traffic-sum-foot-label">昨日全天</span>
          {yesterdayStatus === "ready" ? (
            <>
              <strong>{formatBytes(yesterday.up + yesterday.down)}</strong>
              <span className="traffic-sum-foot-dirs">
                ↑ {formatBytes(yesterday.up)} · ↓ {formatBytes(yesterday.down)}
              </span>
            </>
          ) : (
            <span className="traffic-no-data">
              {YESTERDAY_STATUS_TEXT[yesterdayStatus]}
            </span>
          )}
        </span>
        {yesterdayStatus === "ready" && incomplete.length > 0 && (
          // 之前只有 title，键盘与触屏都看不到；改成可聚焦、可点开的提示，并点名是哪几台。
          <InfoTip
            className="traffic-sum-incomplete"
            triggerClassName="traffic-incomplete-chip"
            label={`${incomplete.length} 台昨日数据不完整，未计入对比，点按查看说明`}
            trigger={
              <>
                <CircleAlert size={12} strokeWidth={2.4} aria-hidden />
                <span>{incomplete.length} 台不完整，未计入对比</span>
              </>
            }
          >
            <span>
              昨日这 {incomplete.length} 台有一段时间没上报（中途离线或采样缺失），昨日全天数值偏小：
            </span>
            <strong className="info-tip-names">{formatNameList(incomplete)}</strong>
            <span>
              {noComparable
                ? "其余节点也没有可比的数据，所以上面不显示涨跌。"
                : `上面的涨跌只比较其余 ${yesterday.compare.nodes} 台。`}
            </span>
          </InfoTip>
        )}
      </footer>
    </article>
  );
}

export interface PeakPick {
  node: NodeInfo;
  value: number | null;
  timeMs: number | null;
}

function PeakColumn({ direction, pick }: { direction: "up" | "down"; pick: PeakPick | null }) {
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  const known = pick != null && pick.value != null;
  const positive = known && (pick.value ?? 0) > 0;
  return (
    <>
      <span className="traffic-sum-label" data-col={direction}>
        <Icon size={12} strokeWidth={2.4} aria-hidden />
        {direction === "up" ? "上行峰值" : "下行峰值"}
      </span>
      <strong className="traffic-sum-peak" data-col={direction}>
        {known ? formatByteRateLabel(pick.value ?? 0) : "—"}
      </strong>
      <span className="traffic-sum-peak-node" data-col={direction}>
        {pick && positive ? (
          <>
            <Link
              to={`/instance/${encodeURIComponent(pick.node.uuid)}`}
              className="traffic-sum-peak-link"
              title={pick.node.name}
            >
              <Flag region={pick.node.region} size={12} />
              <span>{pick.node.name}</span>
            </Link>
            <span className="traffic-sum-peak-time">
              {pick.timeMs != null ? CLOCK_TIME_FORMATTER.format(pick.timeMs) : "—"}
            </span>
          </>
        ) : (
          <span className="traffic-no-data">{pick && !known ? "峰值未知" : "暂无峰值"}</span>
        )}
      </span>
    </>
  );
}

export function PeakSummaryDesktop({
  up,
  down,
  sampledCount,
}: {
  up: PeakPick | null;
  down: PeakPick | null;
  sampledCount: number;
}) {
  return (
    <article className="traffic-sum-card is-peak" aria-label="今日采样峰值">
      <header className="traffic-sum-head">
        <span className="assets-eyebrow">今日采样峰值</span>
        <span className="traffic-sum-meta">{sampledCount > 0 ? `${sampledCount} 台节点中最高` : "暂无采样"}</span>
      </header>
      <PeakColumn direction="up" pick={up} />
      <PeakColumn direction="down" pick={down} />
      <footer className="traffic-sum-foot">
        <span className="traffic-sum-foot-note">峰值按历史采样点计算，可能低于瞬时最高值</span>
      </footer>
    </article>
  );
}
