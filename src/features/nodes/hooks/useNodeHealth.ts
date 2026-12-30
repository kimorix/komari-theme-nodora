import * as React from "react";
import { getPingItem, getPingLines, subscribeToPing } from "@/features/ping/pingOverviewStore";
import { getNodeMetricsSnapshot, subscribeToNodeMetrics } from "@/services/websocket/wsStore";
import {
  classifyNode,
  sameVerdict,
  worstLossOf,
  type HealthVerdict,
} from "@/features/nodes/model/nodeHealth";

type HealthMap = ReadonlyMap<string, HealthVerdict>;

/** 首页算好的巡检状态，卡片与列表直接取用，和筛选结果保持一致。 */
export const NodeHealthContext = React.createContext<HealthMap>(new Map());

function readHealth(uuid: string, previous: HealthVerdict | undefined): HealthVerdict {
  const metrics = getNodeMetricsSnapshot(uuid);
  if (!metrics) {
    return { state: "pending", hot: [] };
  }
  const lines = getPingLines(uuid);
  const losses = lines.length > 0 ? lines.map((line) => line.loss) : [getPingItem(uuid).loss];
  return classifyNode({ ...metrics, loss: worstLossOf(losses) }, previous);
}

function createHealthStore(uuids: readonly string[]) {
  let snapshot: HealthMap = new Map(uuids.map((uuid) => [uuid, readHealth(uuid, undefined)]));
  const refresh = (): boolean => {
    const next = new Map(uuids.map((uuid) => [uuid, readHealth(uuid, snapshot.get(uuid))]));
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
export function useNodeHealth(uuids: readonly string[]): HealthMap {
  const store = React.useMemo(() => createHealthStore(uuids), [uuids]);
  return React.useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
}
