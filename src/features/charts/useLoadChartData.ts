import * as React from "react";
import { useNodeMeta, useNodeMetrics } from "@/hooks/useNode";
import { formatChartCoverageTime, toChartSeconds } from "./chartTime";
import { historyChartRangeSeconds, historyCoverageLabel } from "./historyRange";
import {
  buildHistoryPoints,
  getHistoryRenderLimit,
  mergeRealtimePoints,
  pointFromNode,
  REALTIME_SAMPLE_LIMIT,
  snapshotFromNode,
  snapshotFromRecord,
  type ChartPoint,
  type TimedLoadRecord,
} from "./loadChartModel";
import type { NodeMetrics } from "@/types/komari";
import { useLoadRecords } from "./useRecords";

/** 实时模式下把节点推送累积成曲线点；切换节点或区间时清空。 */
function useRealtimePoints(node: NodeMetrics | undefined, resetKey: string) {
  const [points, setPoints] = React.useState<ChartPoint[]>([]);

  React.useEffect(() => {
    if (!node) {
      return;
    }
    const point = pointFromNode(node);
    setPoints((prev) => {
      const last = prev[prev.length - 1];
      return last && Math.abs(last.time - point.time) < 1
        ? prev
        : [...prev, point].slice(-REALTIME_SAMPLE_LIMIT);
    });
  }, [node]);

  React.useEffect(() => {
    setPoints([]);
  }, [resetKey]);

  return points;
}

/** 覆盖范围文字：优先“覆盖完整/实际覆盖”，接口没给请求区间时退回起止时间。 */
function describeCoverage(points: ChartPoint[], label: string | null) {
  if (points.length === 0) {
    return { title: "—", text: "覆盖 —" };
  }
  const start = formatChartCoverageTime(points[0].time);
  const end = formatChartCoverageTime(points[points.length - 1].time);
  return { title: `${start} - ${end}`, text: label ?? `覆盖 ${start} - ${end}` };
}

/** 负载图所需的全部数据；hours 为 0 表示实时。 */
export function useLoadChartData(uuid: string, hours: number, active: boolean) {
  const isRealtime = hours === 0;
  const { data, isError, isFetching, isLoading, refetch } = useLoadRecords(
    uuid,
    isRealtime ? 1 : hours,
    active,
  );
  const node = useNodeMetrics(uuid, isRealtime && active);
  const meta = useNodeMeta(uuid);
  const totalFallbacks = React.useMemo(
    () => ({
      ramTotal: meta?.mem_total,
      swapTotal: meta?.swap_total,
      diskTotal: meta?.disk_total,
    }),
    [meta?.disk_total, meta?.mem_total, meta?.swap_total],
  );
  const liveNode = isRealtime && active ? node : undefined;
  const realtimePoints = useRealtimePoints(liveNode, `${uuid}:${hours}`);

  // 接口各回退路径不保证返回顺序，最新值必须取自按时间排好序的记录。
  const records = React.useMemo<TimedLoadRecord[]>(
    () =>
      (data?.records ?? [])
        .map((record) => ({ record, time: toChartSeconds(record.time) }))
        .filter(({ time }) => time > 0)
        .sort((left, right) => left.time - right.time),
    [data],
  );
  const historyPoints = React.useMemo(
    () => buildHistoryPoints(records, hours, totalFallbacks),
    [records, hours, totalFallbacks],
  );
  const points = React.useMemo(
    () => (isRealtime ? mergeRealtimePoints(historyPoints, realtimePoints) : historyPoints),
    [historyPoints, isRealtime, realtimePoints],
  );
  const rangeMeta = isRealtime ? null : data;
  const xRange = React.useMemo(() => historyChartRangeSeconds(rangeMeta), [rangeMeta]);

  const lastPoint = points[points.length - 1];
  const lastRecord = records[records.length - 1]?.record;
  const recordSnapshot = lastRecord ? snapshotFromRecord(lastRecord, totalFallbacks) : null;
  const wasDownsampled = !isRealtime && records.length > getHistoryRenderLimit(hours);

  return {
    isError,
    isFetching,
    isLoading,
    refetch,
    points,
    xRange,
    cpuPct: liveNode?.cpuPct ?? lastPoint?.cpu ?? 0,
    snapshot: liveNode ? snapshotFromNode(liveNode) : recordSnapshot,
    sampleSummary: wasDownsampled
      ? `${points.length} / ${records.length} 个点`
      : `${points.length} 个点`,
    coverage: describeCoverage(
      points,
      historyCoverageLabel(rangeMeta, points[0]?.time, lastPoint?.time),
    ),
  };
}
