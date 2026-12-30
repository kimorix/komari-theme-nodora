import type { ReactNode } from "react";
import { CircleAlert } from "lucide-react";
import {
  describeCompareBasis,
  type CompareBaseline,
} from "@/features/traffic/model/samePeriodCompare";
import { TrafficCompareBadge } from "@/features/traffic/TrafficCompareBadge";
import { formatByteRateLabel, formatBytes } from "@/utils/format";
import { formatPeakTime, peakOf, type Direction, type TrafficDetail } from "./trafficPageModel";

const INCOMPLETE_TITLE = "昨日采样覆盖不足一整天，数据不完整，仅供参考";
const TOO_EARLY_TITLE = "刚过 0 点，采样太少，00:30 后再显示较昨日同时段的涨跌";

function NoDataCell({ title, children = "—" }: { title?: string; children?: ReactNode }) {
  return (
    <span className="traffic-cell">
      <strong className="traffic-no-data" title={title}>
        {children}
      </strong>
    </span>
  );
}

/** 次要行“↑ 上行  ↓ 下行”：两段用间距分开，不用“·”，窄屏省宽度、各行对齐更整齐。 */
function UpDownLine({ up, down }: { up: number; down: number }) {
  return (
    <small className="traffic-cell-dirs">
      <span>↑ {formatBytes(up)}</span>
      <span>↓ {formatBytes(down)}</span>
    </small>
  );
}

export function TodayCell({ stat, total }: TrafficDetail) {
  if (!stat.hasSamples) {
    return <NoDataCell>无数据</NoDataCell>;
  }
  return (
    <span className="traffic-cell is-today">
      <strong>{formatBytes(total)}</strong>
      <UpDownLine up={stat.trafficUp} down={stat.trafficDown} />
    </span>
  );
}

/** 昨日全天：总量 + ↑↓ 小字；不完整时带小图标；查询失败与“暂无数据”区分显示。 */
export function YesterdayCell({ detail, pending }: { detail: TrafficDetail; pending: boolean }) {
  const { yesterday, yesterdayFailed } = detail;
  if (pending) {
    return <NoDataCell>…</NoDataCell>;
  }
  if (!yesterday?.stat.hasSamples) {
    return yesterdayFailed ? (
      <NoDataCell title="昨日流量查询失败，不是该节点无流量">查询失败</NoDataCell>
    ) : (
      <NoDataCell />
    );
  }
  const { trafficUp, trafficDown } = yesterday.stat;
  return (
    <span className="traffic-cell is-yesterday">
      <strong>
        {yesterday.incomplete && (
          // 可聚焦：键盘用户 Tab 到这里也能读到说明，不只靠鼠标悬停的 title。
          <span
            className="traffic-incomplete-mark"
            title={INCOMPLETE_TITLE}
            aria-label={INCOMPLETE_TITLE}
            role="img"
            tabIndex={0}
          >
            <CircleAlert size={11} strokeWidth={2.4} aria-hidden />
          </span>
        )}
        {formatBytes(trafficUp + trafficDown)}
      </strong>
      <UpDownLine up={trafficUp} down={trafficDown} />
    </span>
  );
}

/** 桌面表格的峰值单元：速率 / 时间两行，与其他数值列同结构。峰值未知显示 —，不与 0 混同。 */
export function PeakCell({ detail, direction }: { detail: TrafficDetail; direction: Direction }) {
  if (!detail.stat.hasSamples) {
    return <NoDataCell />;
  }
  return (
    <span className="traffic-cell">
      <PeakReading detail={detail} direction={direction} />
    </span>
  );
}

export function PeakReading({ detail, direction }: { detail: TrafficDetail; direction: Direction }) {
  const { value, timeMs } = peakOf(detail, direction);
  return (
    <>
      <strong>{value == null ? "—" : formatByteRateLabel(value)}</strong>
      <small>{formatPeakTime(timeMs, value)}</small>
    </>
  );
}

interface CompareProps {
  detail: TrafficDetail;
  nowMs: number;
}

const NO_COMPARE_TITLE: Record<Extract<CompareBaseline, { status: "none" }>["reason"], string> = {
  missing: "暂无可比数据",
  incomplete: "昨日数据不完整，不作对比",
  "too-early": TOO_EARLY_TITLE,
};

/**
 * 桌面表格“较昨日同时段”：首行上下行合计的涨跌，次行 ↑ / ↓ 分方向，
 * 与“今日流量”列同一结构，两行基线和其他数值列对齐。
 */
export function CompareCell({ detail, nowMs }: CompareProps) {
  const { stat, baseline } = detail;
  if (!stat.hasSamples || baseline.status === "none") {
    const reason = baseline.status === "none" ? baseline.reason : "missing";
    return <NoDataCell title={NO_COMPARE_TITLE[reason]} />;
  }
  const basis = describeCompareBasis(baseline.basis, nowMs);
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
        <TrafficCompareBadge
          label="↑"
          today={stat.trafficUp}
          yesterday={baseline.up}
          basis={basis}
          className="is-plain is-mini"
        />
        <TrafficCompareBadge
          label="↓"
          today={stat.trafficDown}
          yesterday={baseline.down}
          basis={basis}
          className="is-plain is-mini"
        />
      </small>
    </span>
  );
}

/** 手机卡片的较昨日同时段：↑ / ↓ 各一枚对比胶囊；昨日不完整时胶囊固定显示 —，title 说明原因。 */
export function DirectionCompare({ detail, nowMs }: CompareProps) {
  const { stat, baseline } = detail;
  const incomplete = baseline.status === "none" && baseline.reason === "incomplete";
  if (baseline.status === "none" && !incomplete) {
    return (
      <span
        className="traffic-no-data"
        title={baseline.reason === "too-early" ? TOO_EARLY_TITLE : undefined}
      >
        —
      </span>
    );
  }
  const base = baseline.status === "ok" ? baseline : null;
  const basis = base ? describeCompareBasis(base.basis, nowMs) : undefined;
  return (
    <span className="traffic-compare-group">
      <TrafficCompareBadge
        label="↑"
        today={stat.trafficUp}
        yesterday={base?.up ?? null}
        incomplete={incomplete}
        basis={basis}
      />
      <TrafficCompareBadge
        label="↓"
        today={stat.trafficDown}
        yesterday={base?.down ?? null}
        incomplete={incomplete}
        basis={basis}
      />
    </span>
  );
}
