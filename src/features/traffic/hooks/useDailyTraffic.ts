import * as React from "react";
import { useMinuteClock } from "@/hooks/useClock";
import type { TodayTrafficStat } from "../model/trafficStats";
import type { WindowTrafficResult } from "../model/yesterdayCoverage";
import { useTodayTrafficStats } from "./useTodayTrafficStats";
import { useYesterdayTrafficStats } from "./useYesterdayTrafficStats";

export interface RowTraffic {
  today: TodayTrafficStat | null;
  yesterday: WindowTrafficResult | null;
  /** 昨日批量查询里该节点失败：无数据时显示“查询失败”，与“暂无数据”区分。 */
  yesterdayFailed: boolean;
}

type TrafficLookup = (uuid: string) => RowTraffic;

const EMPTY_ROW: RowTraffic = { today: null, yesterday: null, yesterdayFailed: false };
export const DailyTrafficContext = React.createContext<TrafficLookup>(() => EMPTY_ROW);

/** 仅在首页或单张预览的入口订阅。筛选、切换风格都不改变查询的节点集合。 */
export function useDailyTraffic(uuids: string[]) {
  const now = useMinuteClock();
  const { data: today } = useTodayTrafficStats(uuids, now, "summary");
  const { data: yesterday, isError } = useYesterdayTrafficStats(uuids);
  const rows = today?.rows;
  const { todayByUuid, todayTotals } = React.useMemo(() => {
    const todayByUuid = new Map<string, TodayTrafficStat>();
    const todayTotals = new Map<string, number | null>();
    for (const row of rows ?? []) {
      todayByUuid.set(row.uuid, row);
      todayTotals.set(row.uuid, row.hasSamples ? row.trafficUp + row.trafficDown : null);
    }
    return { todayByUuid, todayTotals };
  }, [rows]);

  // 行对象只在批量结果变化时更新。列表重新排序时，未变的行可以复用。
  const trafficOf = React.useMemo<TrafficLookup>(() => {
    const byUuid = new Map<string, RowTraffic>();
    for (const uuid of uuids) {
      byUuid.set(uuid, {
        today: todayByUuid.get(uuid) ?? null,
        yesterday: yesterday?.byUuid[uuid] ?? null,
        yesterdayFailed: isError || Boolean(yesterday?.errors?.[uuid]),
      });
    }
    return (uuid) => byUuid.get(uuid) ?? EMPTY_ROW;
  }, [uuids, todayByUuid, yesterday, isError]);
  return { trafficOf, todayTotals };
}

export function useDailyTrafficLookup() {
  return React.useContext(DailyTrafficContext);
}
