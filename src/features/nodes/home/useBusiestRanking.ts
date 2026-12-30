import * as React from "react";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import {
  BUSIEST_SAMPLE_WINDOW,
  selectBusiestNodes,
  updateStableBusiest,
  type StableBusiestState,
} from "@/features/nodes/model/busiest";
import { useHomeNodeSummaries } from "@/hooks/useNode";

export interface BusiestRow {
  uuid: string;
  name: string;
  rank: number;
  netUp: number;
  netDown: number;
}

type Summary = ReturnType<typeof useHomeNodeSummaries>[number];

const CONFIRM_TICK_MS = 1000;

/** 每节点最近几个采样的均值：瞬时突发不直接决定名次。 */
function averageRates(ring: Map<string, number[]>, summaries: readonly Summary[]) {
  const present = new Set(summaries.map((node) => node.uuid));
  for (const uuid of ring.keys()) {
    if (!present.has(uuid)) {
      ring.delete(uuid);
    }
  }
  const mean = new Map<string, number>();
  for (const { uuid, netUp, netDown } of summaries) {
    const samples = [...(ring.get(uuid) ?? []), (netUp || 0) + (netDown || 0)].slice(
      -BUSIEST_SAMPLE_WINDOW,
    );
    ring.set(uuid, samples);
    mean.set(uuid, samples.reduce((sum, value) => sum + value, 0) / samples.length);
  }
  return mean;
}

/**
 * 实时最忙的前三名。名次防抖：先取每节点最近 3 个采样的均值，再进稳定状态机
 * （候选榜连续稳定 3 拍才换榜，离线立即下榜）；速率取实时值，数字照常跳动，名次不跟着跳。
 */
export function useBusiestRanking(): BusiestRow[] {
  const allSummaries = useHomeNodeSummaries();
  const visibleMeta = useVisibleNodes();
  const nameByUuid = React.useMemo(
    () => new Map(visibleMeta.map((meta) => [meta.uuid, meta.name || meta.uuid])),
    [visibleMeta],
  );
  // 与首页同一可见性口径：被隐藏的节点不能从榜单里露出名字和速率。
  const summaries = React.useMemo(
    () => allSummaries.filter((node) => nameByUuid.has(node.uuid)),
    [allSummaries, nameByUuid],
  );
  const [stable, setStable] = React.useState<StableBusiestState>({ displayed: [], pending: null });
  const ringRef = React.useRef(new Map<string, number[]>());
  const meanRef = React.useRef<ReadonlyMap<string, number>>(new Map());

  const advance = React.useCallback(() => {
    const mean = meanRef.current;
    // 全量排名（不限 3 名）：换榜的门槛要拿被挤者的均值，得看到 3 名开外的节点。
    const ranked = selectBusiestNodes(
      summaries.map(({ uuid, online }) => ({
        uuid,
        online,
        netUp: mean.get(uuid) ?? 0,
        netDown: 0,
      })),
      summaries.length,
    ).map(({ uuid, total }) => ({ uuid, mean: total }));
    const online = new Set(ranked.map(({ uuid }) => uuid));
    setStable((previous) => updateStableBusiest(previous, ranked, online));
  }, [summaries]);

  React.useEffect(() => {
    meanRef.current = averageRates(ringRef.current, summaries);
    advance();
  }, [summaries, advance]);

  // 速率稳住后不再有新数据推动，候选榜要靠定时补满确认的拍数。
  const waiting = stable.pending !== null;
  React.useEffect(() => {
    if (!waiting) {
      return undefined;
    }
    const id = window.setInterval(advance, CONFIRM_TICK_MS);
    return () => window.clearInterval(id);
  }, [waiting, advance]);

  return React.useMemo(() => {
    const live = new Map(summaries.map((node) => [node.uuid, node]));
    return stable.displayed.flatMap((uuid, index) => {
      const node = live.get(uuid);
      return node
        ? [
            {
              uuid,
              name: nameByUuid.get(uuid) ?? uuid,
              rank: index + 1,
              netUp: node.netUp,
              netDown: node.netDown,
            },
          ]
        : [];
    });
  }, [stable.displayed, summaries, nameByUuid]);
}
