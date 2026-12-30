import * as React from "react";
import { getPingLines, subscribeToPing } from "@/features/ping/pingOverviewStore";
import { getNodeMetricsSnapshot, subscribeToNodeMetrics } from "@/services/websocket/wsStore";
import { recentLineLosses } from "@/features/nodes/model/healthSignals";
import {
  classifyNode,
  PENDING_VERDICT,
  sameVerdict,
  type HealthVerdict,
} from "@/features/nodes/model/nodeHealth";
import { recentCpuOf, type RateHistoryQuery } from "./useDashboard";

type HealthMap = ReadonlyMap<string, HealthVerdict>;

/** 算好的巡检状态，状态文字直接取用，首页、筛选与详情页说同一件事。 */
export const NodeHealthContext = React.createContext<HealthMap>(new Map());

/** 每台节点最近一次的判定。进详情页或 CPU 数据更新后接着用，解除线才不会丢。 */
const lastVerdicts = new Map<string, HealthVerdict>();

function readHealth(
  uuid: string,
  cpuAvg: number | undefined,
  previous: HealthVerdict | undefined,
): HealthVerdict {
  const metrics = getNodeMetricsSnapshot(uuid);
  if (!metrics) {
    return PENDING_VERDICT;
  }
  const { online, ramPct, diskPct } = metrics;
  const lineLosses = recentLineLosses(getPingLines(uuid), Date.now());
  return classifyNode({ online, cpuAvg: cpuAvg ?? null, ramPct, diskPct, lineLosses }, previous);
}

function createHealthStore(uuids: readonly string[], cpu: Readonly<Record<string, number>>) {
  const readAll = (previous: HealthMap): HealthMap =>
    new Map(uuids.map((uuid) => [uuid, readHealth(uuid, cpu[uuid], previous.get(uuid))]));
  let snapshot = readAll(lastVerdicts);
  const refresh = (): boolean => {
    const next = readAll(snapshot);
    next.forEach((verdict, uuid) => lastVerdicts.set(uuid, verdict));
    const changed = uuids.some((uuid) => !sameVerdict(next.get(uuid), snapshot.get(uuid)));
    snapshot = changed ? next : snapshot;
    return changed;
  };
  return {
    getSnapshot: () => snapshot,
    subscribe(notify: () => void) {
      let queued = false;
      // 一次推送会更新很多台，合并到同一个微任务里只算一遍。
      const schedule = () => {
        if (queued) {
          return;
        }
        queued = true;
        queueMicrotask(() => {
          queued = false;
          if (refresh()) {
            notify();
          }
        });
      };
      const stops = uuids.flatMap((uuid) => [
        subscribeToNodeMetrics(uuid, schedule),
        subscribeToPing(uuid, schedule),
      ]);
      schedule();
      return () => stops.forEach((stop) => stop());
    },
  };
}

/** 每台节点的巡检状态。指标每 2 秒跳动，只有判定真的变了才返回新的 Map。 */
export function useNodeHealth(uuids: readonly string[], history: RateHistoryQuery): HealthMap {
  const cpu = recentCpuOf(history);
  const store = React.useMemo(() => createHealthStore(uuids, cpu), [uuids, cpu]);
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
