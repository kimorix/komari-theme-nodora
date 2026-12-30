import * as React from "react";
import type { TodayTrafficSample } from "@/features/traffic/model/trafficStats";
import { MINUTE_MS } from "@/utils/time";

interface Selection {
  owner: string;
  minute: number;
  source: readonly TodayTrafficSample[];
  index: number;
}

interface RateCursor {
  selection: Selection | null;
  setSelection: React.Dispatch<React.SetStateAction<Selection | null>>;
}

const LinkedRates = React.createContext<RateCursor | null>(null);

/** 在当前面板内按真实采样分钟对齐。图表以外的节点内容不订阅指针变化。 */
export function RateCursorScope({ children }: { children: React.ReactNode }) {
  const [selection, setSelection] = React.useState<Selection | null>(null);
  const value = React.useMemo(() => ({ selection, setSelection }), [selection]);
  return <LinkedRates.Provider value={value}>{children}</LinkedRates.Provider>;
}

function minuteOf(point: TodayTrafficSample) {
  return Math.floor(point.timeMs / MINUTE_MS);
}

// 同一分钟取最后一个采样，和总览 hourlyRates 的桶一致。缺样时不跨分钟找近似值。
function indexAt(points: readonly TodayTrafficSample[], selection?: Selection | null) {
  if (!selection) {
    return -1;
  }
  if (selection.source === points) {
    return selection.index;
  }
  return points.findLastIndex((p) => minuteOf(p) === selection.minute);
}

export function useLinkedRate(points?: readonly TodayTrafficSample[]) {
  const selection = React.useContext(LinkedRates)?.selection;
  if (!selection || !points || points.length < 2) {
    return undefined;
  }
  return points[indexAt(points, selection)] ?? null;
}

export function useLinkedIndex(points: readonly TodayTrafficSample[], active: number, timed: boolean) {
  const scope = React.useContext(LinkedRates);
  const owner = React.useId();
  const setSelection = scope?.setSelection;
  const timeMs = timed && active >= 0 ? points[active].timeMs : null;
  React.useLayoutEffect(() => {
    if (!setSelection || timeMs == null) {
      return;
    }
    setSelection({ owner, minute: Math.floor(timeMs / MINUTE_MS), source: points, index: active });
    return () => setSelection((prev) => prev?.owner === owner ? null : prev);
  }, [setSelection, owner, timeMs, points, active]);
  if (!timed || active >= 0 || scope?.selection?.owner === owner) {
    return active;
  }
  return indexAt(points, scope?.selection);
}

/** 总览和详情的实时尾点也参与选取。图线与数值使用同一序列，避免同一分钟有两个点时读错。 */
export function useRateSeries(
  data: { points: TodayTrafficSample[]; end: number } | undefined,
  up: number | null,
  down: number | null,
) {
  return React.useMemo(() => {
    if (!data || data.points.length < 2 || up == null || down == null) {
      return data?.points ?? [];
    }
    return [...data.points, { timeMs: data.end, up, down }];
  }, [data, up, down]);
}
