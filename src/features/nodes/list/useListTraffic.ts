import * as React from "react";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useYesterdayTrafficStats } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import type { TodayTrafficStat } from "@/features/traffic/model/trafficStats";
import type { WindowTrafficResult } from "@/features/traffic/model/yesterdayCoverage";
import { useMinuteClock } from "@/hooks/useClock";

/** 列表视图的入参，三种风格相同。 */
export interface NodeListProps {
  uuids: string[];
  showCosts: boolean;
  /** 前台隐藏、仅登录用户可见的节点，行灰化。 */
  hiddenUuids: ReadonlySet<string>;
}

export interface RowTraffic {
  today: TodayTrafficStat | null;
  yesterday: WindowTrafficResult | null;
  /** 昨日批量查询里该节点失败：无数据时显示“查询失败”，与“暂无数据”区分。 */
  yesterdayFailed: boolean;
}

export interface NodeListRowProps extends RowTraffic {
  uuid: string;
  showCosts: boolean;
  dimmed: boolean;
}

/**
 * 今日 / 昨日流量按整张列表批量查一次（metrics 一次请求，旧后端回退逐节点 records），
 * 行组件只吃结果，避免每行各发两次请求。
 */
export function useListTraffic(uuids: string[]): (uuid: string) => RowTraffic {
  const now = useMinuteClock();
  const { data: todayData } = useTodayTrafficStats(uuids, now, "summary");
  const { data: yesterdayData } = useYesterdayTrafficStats(uuids);
  const todayRows = todayData?.rows;
  const todayByUuid = React.useMemo(
    () => new Map(todayRows?.map((row) => [row.uuid, row] as const)),
    [todayRows],
  );
  return (uuid) => ({
    today: todayByUuid.get(uuid) ?? null,
    yesterday: yesterdayData?.byUuid[uuid] ?? null,
    yesterdayFailed: Boolean(yesterdayData?.errors?.[uuid]),
  });
}
