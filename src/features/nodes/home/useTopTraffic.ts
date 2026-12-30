import * as React from "react";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useYesterdayTopSnapshot } from "@/features/traffic/hooks/useYesterdayTopSnapshot";
import { useYesterdayTrafficStats } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import {
  pickTopTrafficNode,
  type DayTrafficEntry,
  type TopTrafficPick,
} from "@/features/traffic/model/trafficCompare";
import {
  SNAPSHOT_COVERAGE_THRESHOLD,
  yesterdayDateString,
} from "@/features/traffic/model/yesterdayTopSnapshot";
import { useHourlyClock } from "@/hooks/useClock";
import { formatBytes, formatTrafficDirs } from "@/utils/format";

export interface TopNodeSource {
  uuid: string;
  name: string;
  region: string;
}

export interface TopTrafficItem {
  label: string;
  node: TopNodeSource;
  total: string;
  dirs: string;
  /** 数据不完整时的说明；完整时为 null。 */
  note: string | null;
}

function incompleteNote(top: TopTrafficPick): string | null {
  if (top.incomplete) {
    return "该节点昨日采样覆盖不足一整天，数据不完整，仅供参考";
  }
  return top.othersIncomplete ? "部分节点昨日数据不完整，排名仅供参考" : null;
}

function buildItem(
  label: string,
  nodes: readonly TopNodeSource[],
  top: TopTrafficPick | null,
): TopTrafficItem | null {
  const node = nodes.find((item) => item.uuid === top?.uuid);
  return top && node
    ? {
        label,
        node,
        total: formatBytes(top.total),
        dirs: formatTrafficDirs(top.trafficUp, top.trafficDown),
        note: incompleteNote(top),
      }
    : null;
}

/** 昨日与今日用量最多的节点；没有数据的那天为 null。与流量页、卡片共用同一份查询缓存。 */
export function useTopTraffic(nodes: readonly TopNodeSource[]) {
  const uuids = React.useMemo(() => nodes.map((node) => node.uuid), [nodes]);
  const now = useHourlyClock();
  const { data: computed } = useYesterdayTrafficStats(uuids);
  const { data: snapshot } = useYesterdayTopSnapshot();
  const { data: today } = useTodayTrafficStats(uuids, now, "summary");
  const yesterdayDate = yesterdayDateString(now);

  const yesterdayItem = React.useMemo(() => {
    // 快照日期必须等于北京时间昨日；快照缺失、未生成或过期时回退现算。
    const frozen =
      snapshot?.date === yesterdayDate
        ? new Map(snapshot.nodes.map((node) => [node.uuid, node]))
        : null;
    const entries = uuids.flatMap((uuid): DayTrafficEntry | [] => {
      if (frozen) {
        const node = frozen.get(uuid);
        return node ? { ...node, incomplete: node.coverage < SNAPSHOT_COVERAGE_THRESHOLD } : [];
      }
      const result = computed?.byUuid[uuid];
      return result ? { ...result.stat, uuid, incomplete: result.incomplete } : [];
    });
    return buildItem("昨日最多", nodes, pickTopTrafficNode(entries));
  }, [computed, snapshot, yesterdayDate, uuids, nodes]);

  const todayItem = React.useMemo(
    () =>
      buildItem(
        "今日最多",
        nodes,
        pickTopTrafficNode(
          (today?.rows ?? []).map(({ uuid, trafficUp, trafficDown, hasSamples }) => ({
            uuid,
            trafficUp,
            trafficDown,
            hasSamples,
          })),
        ),
      ),
    [today, nodes],
  );
  return { yesterday: yesterdayItem, today: todayItem };
}
