import * as React from "react";
import { useDailyTrafficLookup } from "@/features/traffic/hooks/useDailyTraffic";
import {
  pickTopTrafficNode,
  type DayTrafficEntry,
  type TopTrafficPick,
} from "@/features/traffic/model/trafficCompare";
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
  const trafficOf = useDailyTrafficLookup();
  return React.useMemo(() => {
    const todayEntries: DayTrafficEntry[] = [];
    const yesterdayEntries: DayTrafficEntry[] = [];
    let missingYesterday = false;
    for (const { uuid } of nodes) {
      const { today, yesterday, yesterdayFailed } = trafficOf(uuid);
      missingYesterday ||= yesterdayFailed;
      if (today) {
        todayEntries.push(today);
      }
      // 批量加载器已按日期校验快照，并为缺失的节点补查。
      if (yesterday) {
        yesterdayEntries.push({ ...yesterday.stat, incomplete: yesterday.incomplete });
      }
    }
    const yesterday = pickTopTrafficNode(yesterdayEntries);
    if (yesterday && missingYesterday) {
      yesterday.othersIncomplete = true;
    }
    return {
      yesterday: buildItem("昨日最多", nodes, yesterday),
      today: buildItem("今日最多", nodes, pickTopTrafficNode(todayEntries)),
    };
  }, [nodes, trafficOf]);
}
