import * as React from "react";
import { usePingRecords } from "@/features/charts/useRecords";
import { useMinuteClock } from "@/hooks/useClock";
import { computeUptimeSummary } from "@/features/nodes/model/uptimeSummary";
import {
  sameUptimeSummary,
  UPTIME_WINDOW_HOURS,
  type UptimeSummary,
} from "@/features/nodes/model/uptime";

/**
 * 24h 可用率:复用详情页 Ping 图的 usePingRecords(同一个 react-query key,staleTime 5 分钟,
 * 不轮询、不随窗口聚焦刷新)。enabled 由卡片在“进入视口”后才打开,首页只为看得到的节点请求。
 * 没有绑定 ping 任务或无记录时返回 null,角标不渲染。
 *
 * 返回值引用稳定:分钟时钟每分钟都会触发重算,但只要展示上没变(多数分钟如此)就沿用上一次的
 * 对象,memo 的角标和打开着的弹层不会因此重渲染、格子也不会被重建。
 */
export function useUptimeSummary(
  uuid: string,
  enabled: boolean,
  offlineSince: number | null,
): UptimeSummary | null {
  const { data } = usePingRecords(uuid, UPTIME_WINDOW_HOURS, enabled);
  // 格子按分钟前移即可;数据本身 5 分钟才可能更新。
  const now = useMinuteClock(enabled && data != null);
  const next = React.useMemo(() => {
    if (!data || data.records.length === 0) {
      return null;
    }
    return computeUptimeSummary(data.records, {
      now,
      intervalSeconds: data.intervalSeconds,
      offlineSince,
    });
  }, [data, now, offlineSince]);
  // 渲染期按“上一次的值”派生(React 官方的 setState-during-render 写法):结构相同就继续用旧引用。
  const [stable, setStable] = React.useState(next);
  if (stable !== next && !sameUptimeSummary(stable, next)) {
    setStable(next);
    return next;
  }
  return stable;
}
