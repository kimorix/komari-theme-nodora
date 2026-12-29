import type { ReactNode } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Info } from "lucide-react";
import { InfoTip } from "@/components/ui/InfoTip";
import { TrafficCompareBadge } from "@/components/traffic/TrafficCompareBadge";
import { CLOCK_TIME_FORMATTER, formatBytes } from "@/utils/format";
import type { YesterdaySummary } from "@/utils/yesterdaySummary";

/** 提示框里最多点名几台，多了用“等 N 台”收尾，免得提示框被长名单撑满一屏。 */
const INCOMPLETE_NAME_LIMIT = 4;

/**
 * 流量详情页手机端的“今日流量”卡（1.8.950 按草图重排）：
 * 总量大字 + 右侧“较昨日”；上行/下行两格并排，标签、数值、涨跌胶囊位置固定，不随数字长短跳；
 * 昨日一行左总量右 ↑ · ↓；“N 台不完整”做成可点的胶囊，点开说明是哪几台、为什么、涨跌只比其余几台。
 * 桌面端见 TrafficSummaryDesktop.tsx（1.8.956 重排）。
 */
export function TodayTrafficSummaryMobile({
  dayLabel,
  updatedAt,
  hasToday,
  totalUp,
  totalDown,
  yesterday,
  yesterdayStatus,
  basisText,
}: {
  dayLabel: string;
  updatedAt: number;
  hasToday: boolean;
  totalUp: number;
  totalDown: number;
  yesterday: YesterdaySummary;
  /** 昨日查询状态：ready 才有数可比。 */
  yesterdayStatus: "ready" | "pending" | "error" | "empty";
  /** 对比口径说明（1.8.956 起为昨日同时段），写进胶囊 title；布局不变。 */
  basisText?: string;
}) {
  const yesterdayReady = yesterdayStatus === "ready";
  const canCompare = hasToday && yesterdayReady;
  const noComparable = yesterday.compare.nodes === 0;
  const incomplete = yesterday.incompleteNames;
  return (
    <article className="traffic-summary-card traffic-today-m" data-tip-boundary>
      <div className="traffic-summary-head">
        <span className="assets-eyebrow">今日流量</span>
        <span>
          {dayLabel} · 截至 {CLOCK_TIME_FORMATTER.format(updatedAt)}
        </span>
      </div>
      <div className="traffic-today-m-total">
        <strong className="traffic-summary-total">
          {hasToday ? formatBytes(totalUp + totalDown) : "—"}
        </strong>
        {canCompare && (
          <span className="traffic-today-m-vs">
            <span>较昨日</span>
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
      <div className="traffic-today-m-dirs">
        <DirectionTile
          direction="up"
          value={hasToday ? formatBytes(totalUp) : "—"}
          compare={
            canCompare ? (
              <TrafficCompareBadge
                today={yesterday.compare.todayUp}
                yesterday={yesterday.compare.yesterdayUp}
                incomplete={noComparable}
                basis={basisText}
              />
            ) : null
          }
        />
        <DirectionTile
          direction="down"
          value={hasToday ? formatBytes(totalDown) : "—"}
          compare={
            canCompare ? (
              <TrafficCompareBadge
                today={yesterday.compare.todayDown}
                yesterday={yesterday.compare.yesterdayDown}
                incomplete={noComparable}
                basis={basisText}
              />
            ) : null
          }
        />
      </div>
      <div className="traffic-today-m-yesterday">
        <span className="traffic-today-m-yesterday-main">
          <span className="traffic-summary-yesterday-label">昨日</span>
          {yesterdayReady ? (
            <strong>{formatBytes(yesterday.up + yesterday.down)}</strong>
          ) : (
            <span className="traffic-no-data">
              {yesterdayStatus === "pending"
                ? "加载中…"
                : yesterdayStatus === "error"
                  ? "读取失败"
                  : "暂无数据"}
            </span>
          )}
        </span>
        {yesterdayReady && (
          <span className="traffic-summary-yesterday-dirs">
            ↑ {formatBytes(yesterday.up)} · ↓ {formatBytes(yesterday.down)}
          </span>
        )}
      </div>
      {yesterdayReady && incomplete.length > 0 && (
        <InfoTip
          className="traffic-today-m-incomplete"
          triggerClassName="traffic-incomplete-chip"
          label={`${incomplete.length} 台昨日数据不完整，未计入对比，点按查看说明`}
          trigger={
            <>
              <Info size={12} strokeWidth={2.4} aria-hidden />
              <span>{incomplete.length} 台不完整，未计入对比</span>
              <ChevronRight size={12} strokeWidth={2.4} aria-hidden />
            </>
          }
        >
          <span>
            昨日这 {incomplete.length} 台有一段时间没上报（中途离线或采样缺失），昨日数值偏小：
          </span>
          <strong className="info-tip-names">{formatNameList(incomplete)}</strong>
          <span>
            {noComparable
              ? "其余节点也没有可比的数据，所以上面不显示涨跌。"
              : `上面的涨跌只比较其余 ${yesterday.compare.nodes} 台。`}
          </span>
        </InfoTip>
      )}
    </article>
  );
}

function DirectionTile({
  direction,
  value,
  compare,
}: {
  direction: "up" | "down";
  value: string;
  compare: ReactNode;
}) {
  const Icon = direction === "up" ? ArrowUp : ArrowDown;
  return (
    <div className="traffic-today-m-tile">
      <span className="traffic-today-m-tile-head">
        <span className="traffic-today-m-tile-label">
          <Icon size={12} strokeWidth={2.4} aria-hidden />
          {direction === "up" ? "上行" : "下行"}
        </span>
        {compare}
      </span>
      <strong className="traffic-today-m-tile-value">{value}</strong>
    </div>
  );
}

function formatNameList(names: readonly string[]): string {
  if (names.length <= INCOMPLETE_NAME_LIMIT) return names.join("、");
  return `${names.slice(0, INCOMPLETE_NAME_LIMIT).join("、")} 等 ${names.length} 台`;
}
