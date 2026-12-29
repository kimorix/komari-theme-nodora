import * as React from "react";
import type { PingTask, PingTaskStats } from "@/types/komari";
import { detailSeriesColor } from "./chartColors";
import { toChartSeconds } from "./chartTime";
import { historyChartRangeSeconds, historyCoverageLabel } from "./historyRange";
import {
  alignPingSeries,
  buildLatencyData,
  buildLossData,
  shortestTaskInterval,
  type PingChartMetric,
  type TimedPingRecord,
} from "./pingChartSeries";
import { buildPingLineStats, type PingLineStats } from "./pingChartStats";
import { usePingRecords } from "./useRecords";

/** 图上的一条线路：任务 + 展示名、颜色与区间统计。 */
export interface PingLine {
  id: number;
  label: string;
  color: string;
  interval: number;
  stats: PingLineStats;
}

const NO_TASKS: PingTask[] = [];
const NO_STATS: PingTaskStats[] = [];

/** 线路名；重名时附上任务编号区分。 */
function resolveTaskLabels(tasks: PingTask[]): Map<number, string> {
  const baseLabels = tasks.map((task) => task.name || `任务 #${task.id}`);
  return new Map(
    tasks.map((task, index) => {
      const base = baseLabels[index];
      const isDuplicate = baseLabels.filter((label) => label === base).length > 1;
      return [task.id, isDuplicate ? `${base} #${task.id}` : base];
    }),
  );
}

interface PingChartDataInput {
  uuid: string;
  hours: number;
  active: boolean;
  isDark: boolean;
  metric: PingChartMetric;
  cutPeak: boolean;
}

export function usePingChartData({
  uuid,
  hours,
  active,
  isDark,
  metric,
  cutPeak,
}: PingChartDataInput) {
  const { data, isError, isFetching, isLoading, refetch } = usePingRecords(uuid, hours, active);
  // 接口顺序与后台任务权重一致，响应本身不一定包含可重排的权重。
  const tasks = data?.tasks ?? NO_TASKS;
  const serverStats = data?.stats ?? NO_STATS;

  // 只依赖 data：切换削峰等开关时不重跑解析/排序。
  const sortedRecords = React.useMemo<TimedPingRecord[]>(
    () =>
      (data?.records ?? [])
        .map((record) => ({ record, time: toChartSeconds(record.time) }))
        .filter(({ time }) => time > 0)
        .sort((left, right) => left.time - right.time),
    [data],
  );
  const lines = React.useMemo<PingLine[]>(() => {
    const labels = resolveTaskLabels(tasks);
    const stats = buildPingLineStats({
      uuid,
      tasks,
      records: sortedRecords.map(({ record }) => record),
      serverStats,
    });
    return tasks.map((task, index) => ({
      id: task.id,
      label: labels.get(task.id)!,
      color: detailSeriesColor(index, isDark),
      interval: task.interval,
      stats: stats.get(task.id)!,
    }));
  }, [isDark, serverStats, sortedRecords, tasks, uuid]);

  // 对齐结果独立缓存；仅对当前指标执行断点处理和降采样，削峰不影响丢包率。
  const aligned = React.useMemo(
    () =>
      sortedRecords.length > 0 && tasks.length > 0
        ? alignPingSeries(sortedRecords, tasks, data?.intervalSeconds)
        : null,
    [data, sortedRecords, tasks],
  );
  const chart = React.useMemo(() => {
    if (!aligned) {
      return null;
    }
    return metric === "loss" ? buildLossData(aligned) : buildLatencyData(aligned, cutPeak);
  }, [aligned, cutPeak, metric]);

  const xRange = React.useMemo(() => historyChartRangeSeconds(data), [data]);
  const coverageLabel = React.useMemo(() => {
    const times = chart?.[0];
    if (!data || !times?.length) {
      return null;
    }
    const intervalSeconds =
      data.intervalSeconds ?? shortestTaskInterval(data.tasks ?? NO_TASKS) ?? undefined;
    return historyCoverageLabel({ ...data, intervalSeconds }, times[0], times[times.length - 1]);
  }, [chart, data]);

  return {
    isError,
    isFetching,
    isLoading,
    refetch,
    hasRecords: Boolean(data?.records.length),
    lines,
    chart,
    xRange,
    coverageLabel,
  };
}
