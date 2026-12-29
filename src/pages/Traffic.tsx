import { Fragment, Suspense, lazy, useMemo, useState } from "react";
import { Link } from "react-router";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronLeft,
  CircleAlert,
  Info,
  RefreshCw,
} from "lucide-react";
import "@/styles/subpage-panel.css";
import "@/features/billing/styles/cost-summary.css";
import "@/features/traffic/styles/traffic-stats.css";
import "@/features/traffic/styles/traffic-table.css";
import { Flag } from "@/components/ui/Flag";
import { Spinner } from "@/components/feedback/Spinner";
import { useMinuteClock } from "@/hooks/useClock";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import {
  useYesterdaySamePeriodStats,
  useYesterdayTrafficStats,
} from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { type WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import { TodayTrafficSummaryMobile } from "@/features/traffic/TodayTrafficSummaryMobile";
import {
  PeakSummaryDesktop,
  TodayTrafficSummaryDesktop,
  type PeakPick,
} from "@/features/traffic/TrafficSummaryDesktop";
import { InfoTip } from "@/components/ui/InfoTip";
import { summarizeYesterday } from "@/features/traffic/model/yesterdaySummary";
import {
  describeCompareBasis,
  resolveCompareBaseline,
  type CompareBaseline,
} from "@/features/traffic/model/samePeriodCompare";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import {
  CLOCK_TIME_FORMATTER,
  formatByteRateLabel,
  formatBytes,
} from "@/utils/format";
import type { NodeInfo } from "@/types/komari";
import type { TodayTrafficSample, TodayTrafficStat } from "@/features/traffic/model/trafficStats";

const DAY_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  month: "long",
  day: "numeric",
  weekday: "short",
});

const TrafficRateChart = lazy(() =>
  import("@/features/traffic/TrafficRateChart").then((module) => ({
    default: module.TrafficRateChart,
  })),
);

interface TrafficDetail {
  node: NodeInfo;
  stat: TodayTrafficStat;
  total: number;
  /** 昨日结果；查询中 / 失败 / 该节点缺席时为 null。 */
  yesterday: WindowTrafficResult | null;
  /** 昨日批量查询里该节点失败（有错误标记），与“节点无流量”区分。 */
  yesterdayFailed: boolean;
  /** “较昨日”的对比基线：昨日同时段实测或按进度折算（samePeriodCompare）。 */
  baseline: CompareBaseline;
}

const INCOMPLETE_TITLE = "昨日采样覆盖不足一整天，数据不完整，仅供参考";

function IncompleteMark({ title = INCOMPLETE_TITLE }: { title?: string }) {
  return (
    // 可聚焦：键盘用户 Tab 到这里也能读到说明（之前只有鼠标悬停的 title）。
    <span className="traffic-incomplete-mark" title={title} aria-label={title} role="img" tabIndex={0}>
      <CircleAlert size={11} strokeWidth={2.4} aria-hidden />
    </span>
  );
}

/** 昨日（全天）数值单元：总量 + ↑↓ 小字；不完整时带小图标；查询失败时与“暂无数据”区分显示。 */
function YesterdayVolume({
  yesterday,
  pending,
  failed = false,
}: {
  yesterday: WindowTrafficResult | null;
  pending: boolean;
  failed?: boolean;
}) {
  const stat = yesterday?.stat;
  if (!stat || !stat.hasSamples) {
    if (failed && !pending) {
      return (
        <span className="traffic-cell">
          <strong className="traffic-no-data" title="昨日流量查询失败，不是该节点无流量">查询失败</strong>
        </span>
      );
    }
    return (
      <span className="traffic-cell">
        <strong className="traffic-no-data">{pending ? "…" : "—"}</strong>
      </span>
    );
  }
  return (
    <span className="traffic-cell is-yesterday">
      <strong>
        {yesterday.incomplete && <IncompleteMark />}
        {formatBytes(stat.trafficUp + stat.trafficDown)}
      </strong>
      <UpDownLine up={stat.trafficUp} down={stat.trafficDown} />
    </span>
  );
}

/** 表格次要行“↑ 上行  ↓ 下行”：两段用间距分开，不用“·”，窄屏省宽度、各行对齐更整齐。 */
function UpDownLine({ up, down }: { up: number; down: number }) {
  return (
    <small className="traffic-cell-dirs">
      <span>↑ {formatBytes(up)}</span>
      <span>↓ {formatBytes(down)}</span>
    </small>
  );
}

/** 桌面表格的峰值单元：速率 / 时间两行，与其他数值列同结构。 */
function PeakCell({ value, timeMs }: { value: number | null; timeMs: number | null }) {
  // 峰值为 null 是“未知”（快照无逐点采样），显示 —，不与 0（实测无峰值）混同。
  return (
    <span className="traffic-cell">
      <strong>{value == null ? "—" : formatByteRateLabel(value)}</strong>
      <small>{value == null ? "—" : formatPeakTime(timeMs, value)}</small>
    </span>
  );
}

const TOO_EARLY_TITLE = "刚过 0 点，采样太少，00:30 后再显示较昨日同时段的涨跌";

/** 该节点基线的口径说明（同时段实测 / 折算）。 */
function baselineBasisText(baseline: CompareBaseline, nowMs: number): string | undefined {
  return baseline.status === "ok" ? describeCompareBasis(baseline.basis, nowMs) : undefined;
}

/** 较昨日同时段：↑ / ↓ 各一枚对比胶囊（手机卡片用）。 */
function DirectionCompare({
  stat,
  baseline,
  nowMs,
  stacked = false,
}: {
  stat: TodayTrafficStat;
  baseline: CompareBaseline;
  nowMs: number;
  stacked?: boolean;
}) {
  if (!stat.hasSamples || baseline.status === "none") {
    if (stat.hasSamples && baseline.status === "none" && baseline.reason === "incomplete") {
      // 昨日不完整：胶囊固定显示“—”，title 说明原因（与旧行为一致）。
      return (
        <span className={`traffic-compare-group${stacked ? " is-stacked" : ""}`}>
          <TrafficCompareBadge label="↑" today={stat.trafficUp} yesterday={null} incomplete />
          <TrafficCompareBadge label="↓" today={stat.trafficDown} yesterday={null} incomplete />
        </span>
      );
    }
    const title = baseline.status === "none" && baseline.reason === "too-early" ? TOO_EARLY_TITLE : undefined;
    return <span className="traffic-no-data" title={title}>—</span>;
  }
  const basis = baselineBasisText(baseline, nowMs);
  return (
    <span className={`traffic-compare-group${stacked ? " is-stacked" : ""}`}>
      <TrafficCompareBadge label="↑" today={stat.trafficUp} yesterday={baseline.up} basis={basis} />
      <TrafficCompareBadge label="↓" today={stat.trafficDown} yesterday={baseline.down} basis={basis} />
    </span>
  );
}

/**
 * 桌面表格“较昨日同时段”单元：首行上下行合计的涨跌，次行 ↑ / ↓ 分方向，
 * 与“今日流量”列的“总量 / ↑·↓”同一结构，两行基线和其他数值列对齐。
 */
function CompareCell({
  stat,
  baseline,
  nowMs,
}: {
  stat: TodayTrafficStat;
  baseline: CompareBaseline;
  nowMs: number;
}) {
  if (!stat.hasSamples || baseline.status === "none") {
    const title =
      baseline.status === "none" && baseline.reason === "incomplete"
        ? "昨日数据不完整，不作对比"
        : baseline.status === "none" && baseline.reason === "too-early"
          ? TOO_EARLY_TITLE
          : "暂无可比数据";
    return (
      <span className="traffic-cell">
        <strong className="traffic-no-data" title={title}>—</strong>
      </span>
    );
  }
  const basis = baselineBasisText(baseline, nowMs);
  return (
    <span className="traffic-cell">
      <strong>
        <TrafficCompareBadge
          today={stat.trafficUp + stat.trafficDown}
          yesterday={baseline.up + baseline.down}
          basis={basis}
          className="is-plain is-cell"
        />
      </strong>
      <small className="traffic-cell-compare">
        <TrafficCompareBadge label="↑" today={stat.trafficUp} yesterday={baseline.up} basis={basis} className="is-plain is-mini" />
        <TrafficCompareBadge label="↓" today={stat.trafficDown} yesterday={baseline.down} basis={basis} className="is-plain is-mini" />
      </small>
    </span>
  );
}

function formatPeakTime(timeMs: number | null, value: number | null) {
  return timeMs != null && value != null && value > 0 ? CLOCK_TIME_FORMATTER.format(timeMs) : "—";
}

function PeakValue({ value, timeMs }: { value: number | null; timeMs: number | null }) {
  // 峰值为 null 是“未知”（快照无逐点采样），显示 —，不与 0（实测无峰值）混同。
  if (value == null) {
    return (
      <span className="traffic-peak-value">
        <strong>—</strong>
        <small>—</small>
      </span>
    );
  }
  return (
    <span className="traffic-peak-value">
      <strong>{formatByteRateLabel(value)}</strong>
      <small>{formatPeakTime(timeMs, value)}</small>
    </span>
  );
}

function PeakSummaryRow({
  direction,
  detail,
}: {
  direction: "up" | "down";
  detail: TrafficDetail | null;
}) {
  const value = direction === "up" ? detail?.stat.peakUp ?? null : detail?.stat.peakDown ?? null;
  const timeMs = direction === "up" ? detail?.stat.peakUpAt ?? null : detail?.stat.peakDownAt ?? null;
  const Icon = direction === "up" ? ArrowUp : ArrowDown;

  return (
    <div className="traffic-summary-peak-row">
      <span className="traffic-summary-peak-label">
        <Icon size={13} strokeWidth={2.4} aria-hidden />
        {direction === "up" ? "上行" : "下行"}
      </span>
      <span className="traffic-summary-peak-main">
        <strong>{detail == null || value == null ? "—" : formatByteRateLabel(value)}</strong>
        <small>
          {detail && value != null && value > 0
            ? `${detail.node.name} · ${formatPeakTime(timeMs, value)}`
            : detail && value == null
              ? "峰值未知"
              : "暂无峰值"}
        </small>
      </span>
    </div>
  );
}

function TrafficDetailToggle({
  expanded,
  controlsId,
  onClick,
}: {
  expanded: boolean;
  controlsId: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="traffic-detail-toggle"
      aria-expanded={expanded}
      aria-controls={controlsId}
      onClick={onClick}
    >
      详情
      <ChevronDown size={13} strokeWidth={2.2} aria-hidden />
    </button>
  );
}

function TrafficSampleChart({
  id,
  samples,
}: {
  id: string;
  samples: TodayTrafficSample[];
}) {
  return (
    <section id={id} className="traffic-detail-panel" aria-label="本日网络上下行明细">
      <header className="traffic-detail-head">
        <strong>本日网络上下行</strong>
        <span>{samples.length} 个采样</span>
      </header>
      {samples.length === 0 ? (
        <div className="traffic-detail-empty">本日暂无速率采样</div>
      ) : (
        <Suspense
          fallback={
            <div className="traffic-chart-loading">
              <Spinner size={18} />
            </div>
          }
        >
          <TrafficRateChart samples={samples} />
        </Suspense>
      )}
    </section>
  );
}

export function Traffic() {
  const [expandedUuid, setExpandedUuid] = useState<string | null>(null);
  const now = useMinuteClock();
  const isMobileLayout = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const nodes = useVisibleNodes();
  const uuids = useMemo(() => nodes.map((node) => node.uuid), [nodes]);
  const trafficQuery = useTodayTrafficStats(uuids, now);
  // 昨日批量查询：与今日同一批节点，一次 metrics 请求（旧后端回退逐节点 records），结果缓存复用。
  const yesterdayQuery = useYesterdayTrafficStats(uuids);
  // 昨日同时段（较昨日的口径）：拿不到时按昨日全天 × 时间进度折算，见 samePeriodCompare.ts。
  const samePeriodQuery = useYesterdaySamePeriodStats(uuids, now);
  const yesterdayByUuid = yesterdayQuery.data?.byUuid;
  const samePeriodByUuid = samePeriodQuery.data?.byUuid;
  const updatedAt = trafficQuery.data?.rangeEndMs ?? now;
  const details = useMemo<TrafficDetail[]>(() => {
    const stats = new Map(trafficQuery.data?.rows.map((row) => [row.uuid, row] as const));
    return nodes
      .map((node) => {
        const stat = stats.get(node.uuid) ?? {
          uuid: node.uuid,
          trafficUp: 0,
          trafficDown: 0,
          peakUp: 0,
          peakUpAt: null,
          peakDown: 0,
          peakDownAt: null,
          sampleCount: 0,
          hasSamples: false,
        };
        const yesterday = yesterdayByUuid?.[node.uuid] ?? null;
        return {
          node,
          stat,
          total: stat.trafficUp + stat.trafficDown,
          yesterday,
          yesterdayFailed: Boolean(yesterdayQuery.data?.errors?.[node.uuid]),
          // 进度按“今日统计到的时刻”算，和今日数值同一时刻，不用分钟时钟。
          baseline: resolveCompareBaseline({
            full: yesterday?.stat,
            fullIncomplete: yesterday?.incomplete ?? false,
            samePeriod: samePeriodByUuid?.[node.uuid],
            nowMs: updatedAt,
          }),
        };
      })
      .sort(
        (left, right) =>
          Number(right.stat.hasSamples) - Number(left.stat.hasSamples) ||
          right.total - left.total ||
          left.node.weight - right.node.weight,
      );
  }, [nodes, trafficQuery.data?.rows, yesterdayByUuid, yesterdayQuery.data?.errors, samePeriodByUuid, updatedAt]);
  const { sampledDetails, totalUp, totalDown, peakUp, peakDown } = useMemo(() => {
    const sampled = details.filter((detail) => detail.stat.hasSamples);
    return {
      sampledDetails: sampled,
      totalUp: sampled.reduce((sum, detail) => sum + detail.stat.trafficUp, 0),
      totalDown: sampled.reduce((sum, detail) => sum + detail.stat.trafficDown, 0),
      peakUp: sampled.reduce<TrafficDetail | null>(
        (best, detail) =>
          !best || (detail.stat.peakUp ?? -1) > (best.stat.peakUp ?? -1) ? detail : best,
        null,
      ),
      peakDown: sampled.reduce<TrafficDetail | null>(
        (best, detail) =>
          !best || (detail.stat.peakDown ?? -1) > (best.stat.peakDown ?? -1) ? detail : best,
        null,
      ),
    };
  }, [details]);
  // 昨日汇总与对比口径见 summarizeYesterday：不完整的节点计入昨日总量、不进对比；
  // 对比用每个节点的同时段基线。
  const yesterdaySummary = useMemo(
    () =>
      summarizeYesterday(
        details.map((detail) => ({
          name: detail.node.name,
          today: detail.stat,
          yesterday: detail.yesterday,
          baseline: detail.baseline,
        })),
      ),
    [details],
  );
  const summaryBasisText = describeCompareBasis(yesterdaySummary.compareBasis ?? "prorated", updatedAt);
  const tableBasisText = `${describeCompareBasis(yesterdaySummary.compareBasis ?? "prorated", updatedAt)}。昨日数据不完整的节点不作对比；00:30 前采样太少不显示。`;
  const yesterdayReady = yesterdaySummary.sampled > 0;
  const yesterdayStatus = yesterdayReady
    ? "ready"
    : yesterdayQuery.isPending
      ? "pending"
      : yesterdayQuery.isError
        ? "error"
        : "empty";
  const isRefreshing = trafficQuery.isFetching || yesterdayQuery.isFetching;
  const refetchAll = () => {
    void trafficQuery.refetch();
    void yesterdayQuery.refetch();
    void samePeriodQuery.refetch();
  };
  const toPeakPick = (detail: TrafficDetail | null, direction: "up" | "down"): PeakPick | null =>
    detail && {
      node: detail.node,
      value: direction === "up" ? detail.stat.peakUp : detail.stat.peakDown,
      timeMs: direction === "up" ? detail.stat.peakUpAt : detail.stat.peakDownAt,
    };

  return (
    <div className="traffic-page flex flex-col gap-4 py-2">
      <div className="traffic-topbar flex items-center justify-between gap-3">
        <Link to="/" className="instance-page-back">
          <ChevronLeft size={14} />
          返回
        </Link>
        {isMobileLayout ? (
          <button
            type="button"
            className={`cost-summary-action${trafficQuery.isFetching ? " is-spinning" : ""}`}
            onClick={refetchAll}
            disabled={trafficQuery.isFetching || nodes.length === 0}
            aria-busy={trafficQuery.isFetching}
            aria-label="刷新今日流量统计"
            title="刷新"
          >
            <RefreshCw size={16} />
          </button>
        ) : (
          // 桌面端：刷新按钮带文字，并把“统计至”放在旁边，用户一眼知道数据有多新、刷新刷的是什么。
          <div className="traffic-topbar-actions">
            {trafficQuery.data && (
              <span className="traffic-updated" aria-live="polite">
                统计至 {CLOCK_TIME_FORMATTER.format(updatedAt)}
              </span>
            )}
            <button
              type="button"
              className={`traffic-refresh${isRefreshing ? " is-spinning" : ""}`}
              onClick={refetchAll}
              disabled={isRefreshing || nodes.length === 0}
              aria-busy={isRefreshing}
              aria-label="刷新今日与昨日流量统计"
            >
              <RefreshCw size={14} strokeWidth={2.2} aria-hidden />
              <span>{isRefreshing ? "刷新中" : "刷新"}</span>
            </button>
          </div>
        )}
      </div>

      {nodes.length === 0 ? (
        <div className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
          <span className="text-[15px]">暂无节点数据</span>
          <span className="text-[12px]">等待后端推送或前往管理后台添加</span>
        </div>
      ) : trafficQuery.isPending ? (
        <div className="flex h-[40vh] items-center justify-center">
          <Spinner size={24} />
        </div>
      ) : trafficQuery.isError ? (
        <section className="traffic-error" role="alert">
          <strong>无法读取今日流量统计</strong>
          <span>请检查网络或历史记录配置后重试。</span>
          <button type="button" onClick={refetchAll}>
            重新加载
          </button>
        </section>
      ) : (
        <>
          {isMobileLayout ? (
          <section className="traffic-summary-grid" aria-label="今日流量汇总">
              <TodayTrafficSummaryMobile
                dayLabel={DAY_FORMATTER.format(now)}
                updatedAt={updatedAt}
                hasToday={sampledDetails.length > 0}
                totalUp={totalUp}
                totalDown={totalDown}
                yesterday={yesterdaySummary}
                basisText={summaryBasisText}
                yesterdayStatus={yesterdayStatus}
              />

            <article className="traffic-summary-card">
              <div className="traffic-summary-head">
                <span className="assets-eyebrow">今日采样峰值</span>
                <span>统计至 {CLOCK_TIME_FORMATTER.format(updatedAt)}</span>
              </div>
              <div className="traffic-summary-peak-list">
                <PeakSummaryRow direction="up" detail={peakUp} />
                <PeakSummaryRow direction="down" detail={peakDown} />
              </div>
            </article>
          </section>
          ) : (
            <section className="traffic-summary-grid is-desktop" aria-label="今日流量汇总">
              <TodayTrafficSummaryDesktop
                dayLabel={DAY_FORMATTER.format(now)}
                hasToday={sampledDetails.length > 0}
                totalUp={totalUp}
                totalDown={totalDown}
                yesterday={yesterdaySummary}
                yesterdayStatus={yesterdayStatus}
                basisText={summaryBasisText}
              />
              <PeakSummaryDesktop
                up={toPeakPick(peakUp, "up")}
                down={toPeakPick(peakDown, "down")}
                sampledCount={sampledDetails.length}
              />
            </section>
          )}

          <div className="assets-section-head">
            <span className="assets-eyebrow">节点明细</span>
            <span className="assets-count">{details.length} 台</span>
            {isMobileLayout ? (
              <span className="traffic-sample-note">峰值按历史采样计算</span>
            ) : sampledDetails.length === 0 ? (
              <span className="traffic-sample-note">今日还没有任何节点上报流量采样</span>
            ) : null}
          </div>

          {/* 桌面表格与移动卡片按 JS 媒体查询二选一渲染(与 Assets 同方案),
              避免双树同时挂载、展开时 uPlot 图表建两份。 */}
          {!isMobileLayout && (
          <div className="assets-table-wrap traffic-table-wrap" data-tip-boundary>
            <table className="assets-table traffic-table">
              {/* 固定表格布局：节点列定宽，五个数值列平分剩余宽度，操作列定宽；
                  列宽不再跟着内容长短跳，1024 宽也不出横向滚动。 */}
              <colgroup>
                <col className="traffic-col-node" />
                <col />
                <col />
                <col />
                <col />
                <col />
                <col className="traffic-col-action" />
              </colgroup>
              <thead>
                <tr>
                  <th scope="col"><span>节点</span></th>
                  <th scope="col" data-numeric><span>今日流量</span></th>
                  <th scope="col" data-numeric><span>昨日全天</span></th>
                  <th scope="col" data-numeric>
                    <span className="traffic-th-tip">
                      较昨日同时段
                      <InfoTip
                        triggerClassName="traffic-th-tip-trigger"
                        label="较昨日同时段的口径说明"
                        trigger={<Info size={12} strokeWidth={2.2} aria-hidden />}
                      >
                        {tableBasisText}
                      </InfoTip>
                    </span>
                  </th>
                  <th scope="col" data-numeric><span>上行峰值</span></th>
                  <th scope="col" data-numeric><span>下行峰值</span></th>
                  <th scope="col" data-action><span><span className="sr-only">操作</span></span></th>
                </tr>
              </thead>
              <tbody>
                {details.map(({ node, stat, total, yesterday, yesterdayFailed, baseline }) => {
                  const expanded = expandedUuid === node.uuid;
                  const detailId = `traffic-detail-${node.uuid}`;
                  const samples = trafficQuery.data?.samplesByUuid[node.uuid] ?? [];
                  return (
                    <Fragment key={node.uuid}>
                      <tr data-empty={!stat.hasSamples || undefined} data-expanded={expanded || undefined}>
                        <td className="traffic-node-cell">
                          <Link
                            to={`/instance/${encodeURIComponent(node.uuid)}`}
                            className="assets-node-link"
                            title={node.name}
                          >
                            <Flag region={node.region} size={14} />
                            <span>{node.name}</span>
                          </Link>
                        </td>
                        <td data-numeric>
                          {stat.hasSamples ? (
                            <span className="traffic-cell is-today">
                              <strong>{formatBytes(total)}</strong>
                              <UpDownLine up={stat.trafficUp} down={stat.trafficDown} />
                            </span>
                          ) : (
                            <span className="traffic-cell">
                              <strong className="traffic-no-data">无数据</strong>
                            </span>
                          )}
                        </td>
                        <td data-numeric>
                          <YesterdayVolume
                            yesterday={yesterday}
                            pending={yesterdayQuery.isPending}
                            failed={yesterdayFailed}
                          />
                        </td>
                        <td data-numeric>
                          <CompareCell stat={stat} baseline={baseline} nowMs={updatedAt} />
                        </td>
                        <td data-numeric>
                          {stat.hasSamples ? (
                            <PeakCell value={stat.peakUp} timeMs={stat.peakUpAt} />
                          ) : (
                            <span className="traffic-cell"><strong className="traffic-no-data">—</strong></span>
                          )}
                        </td>
                        <td data-numeric>
                          {stat.hasSamples ? (
                            <PeakCell value={stat.peakDown} timeMs={stat.peakDownAt} />
                          ) : (
                            <span className="traffic-cell"><strong className="traffic-no-data">—</strong></span>
                          )}
                        </td>
                        <td data-action>
                          <TrafficDetailToggle
                            expanded={expanded}
                            controlsId={detailId}
                            onClick={() => setExpandedUuid(expanded ? null : node.uuid)}
                          />
                        </td>
                      </tr>
                      {expanded && (
                        <tr className="traffic-detail-row">
                          <td colSpan={7}>
                            <TrafficSampleChart id={detailId} samples={samples} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          )}
          {isMobileLayout && (
          <div className="assets-card-list traffic-card-list">
            {details.map(({ node, stat, total, yesterday, baseline }) => {
              const expanded = expandedUuid === node.uuid;
              const detailId = `traffic-mobile-detail-${node.uuid}`;
              const yStat = yesterday?.stat;
              const samples = trafficQuery.data?.samplesByUuid[node.uuid] ?? [];
              return (
                <article className="traffic-node-card" key={node.uuid} data-empty={!stat.hasSamples || undefined}>
                  <header className="traffic-node-card-head">
                    <Link to={`/instance/${encodeURIComponent(node.uuid)}`} className="assets-node-link">
                      <Flag region={node.region} size={12} />
                      <span>{node.name}</span>
                    </Link>
                    <div className="traffic-node-card-actions">
                      <strong>{stat.hasSamples ? formatBytes(total) : "无数据"}</strong>
                      <TrafficDetailToggle
                        expanded={expanded}
                        controlsId={detailId}
                        onClick={() => setExpandedUuid(expanded ? null : node.uuid)}
                      />
                    </div>
                  </header>
                  {stat.hasSamples && (
                    <>
                      {/* 今日、昨日同一格式“↑ 上行 · ↓ 下行”，两行共用列轨对齐；涨跌比的是
                          “今日 vs 昨日”，所以放在今日那行。 */}
                      <div className="traffic-node-card-rows" data-tip-boundary>
                        <div className="traffic-node-card-row is-today">
                          <span className="traffic-node-card-row-label">今日</span>
                          <span className="traffic-node-card-row-up">↑ {formatBytes(stat.trafficUp)}</span>
                          <span className="traffic-node-card-row-down">· ↓ {formatBytes(stat.trafficDown)}</span>
                          <span className="traffic-node-card-row-end">
                            <DirectionCompare stat={stat} baseline={baseline} nowMs={updatedAt} />
                          </span>
                        </div>
                        <div className="traffic-node-card-row is-yesterday">
                          <span className="traffic-node-card-row-label">昨日</span>
                          {yStat?.hasSamples ? (
                            <>
                              <span className="traffic-node-card-row-up">↑ {formatBytes(yStat.trafficUp)}</span>
                              <span className="traffic-node-card-row-down">· ↓ {formatBytes(yStat.trafficDown)}</span>
                            </>
                          ) : (
                            <span className="traffic-node-card-row-up traffic-no-data">
                              {yesterdayQuery.isPending ? "…" : "—"}
                            </span>
                          )}
                          <span className="traffic-node-card-row-end is-start">
                            {yesterday?.incomplete && yStat?.hasSamples && (
                              <InfoTip
                                triggerClassName="traffic-incomplete-mark"
                                label="昨日数据不完整，点按查看说明"
                                trigger={<CircleAlert size={14} strokeWidth={2.2} aria-hidden />}
                              >
                                昨日数据不完整：该节点昨天有一段时间没上报，昨日数值偏小，这里的涨跌仅供参考；总览对比已排除它。
                              </InfoTip>
                            )}
                          </span>
                        </div>
                      </div>
                      <dl className="traffic-node-card-peaks">
                        <div>
                          <dt>上行峰值</dt>
                          <dd><PeakValue value={stat.peakUp} timeMs={stat.peakUpAt} /></dd>
                        </div>
                        <div>
                          <dt>下行峰值</dt>
                          <dd><PeakValue value={stat.peakDown} timeMs={stat.peakDownAt} /></dd>
                        </div>
                      </dl>
                    </>
                  )}
                  {expanded && <TrafficSampleChart id={detailId} samples={samples} />}
                </article>
              );
            })}
          </div>
          )}
        </>
      )}
    </div>
  );
}
