import { z } from "zod";

/**
 * vnstat 真累计汇总（面板服务器定时生成，挂到面板域名同源提供）。
 *
 * 主题用相对地址 /fleet-traffic-total.json 读取（与面板同源，无跨域问题）。
 * up 是上行（出站），down 是下行（入站），单位字节；total 是两者之和。
 * 有 vnstat 的节点走 vnstat + 安装时刻偏移量，其余走 Komari 计数器，
 * source 标明该台的来源。
 * 读不到或解析失败时调用方回退到 agent 计数器，不要崩。
 */

const FleetCumulativeNodeSchema = z.looseObject({
  up: z.number().nonnegative(),
  down: z.number().nonnegative(),
  total: z.number().nonnegative(),
});

const FleetCumulativeSchema = z.looseObject({
  fleet: z.looseObject({
    up: z.number().nonnegative(),
    down: z.number().nonnegative(),
    total: z.number().nonnegative(),
  }),
  nodes: z.record(z.string(), FleetCumulativeNodeSchema),
});

export interface FleetCumulativeTotals {
  up: number;
  down: number;
  total: number;
}

export interface FleetCumulativeData {
  fleet: FleetCumulativeTotals;
  nodes: Record<string, FleetCumulativeTotals>;
}

/** 解析汇总 json；形状不对返回 null（调用方回退，不抛错）。 */
export function parseFleetCumulative(data: unknown): FleetCumulativeData | null {
  const parsed = FleetCumulativeSchema.safeParse(data);
  if (!parsed.success) {
    return null;
  }
  const nodes: Record<string, FleetCumulativeTotals> = {};
  for (const [uuid, node] of Object.entries(parsed.data.nodes)) {
    nodes[uuid] = { up: node.up, down: node.down, total: node.total };
  }
  const fleet = parsed.data.fleet;
  return {
    fleet: { up: fleet.up, down: fleet.down, total: fleet.total },
    nodes,
  };
}

/**
 * 取一台的真累计：汇总里有就用汇总的，没有（新节点、汇总未覆盖）
 * 就回退到 agent 计数器（调用方传 metrics.trafficUp/trafficDown）。
 */
export function resolveNodeCumulative(
  uuid: string,
  data: FleetCumulativeData | null | undefined,
  fallbackUp: number,
  fallbackDown: number,
): { up: number; down: number } {
  const entry = data?.nodes[uuid];
  if (entry) {
    return { up: entry.up, down: entry.down };
  }
  return { up: fallbackUp, down: fallbackDown };
}

/**
 * 总览“累计流量”卡的求和口径：汇总在就用 fleet.up/down
 *（全舰队真累计，不再对各卡当期值求和）；读不到汇总时回退到可见节点
 * 的 agent 计数器原始值之和（rawNodes 是 useHomeNodeSummaries 的原始值，
 * 不是 visibleNodes 里已换算成当期的值）。
 */
export function resolveOverviewCumulative(
  fleet: FleetCumulativeTotals | null | undefined,
  visibleUuids: ReadonlySet<string>,
  rawNodes: ReadonlyArray<{ uuid: string; trafficUp: number; trafficDown: number }>,
): { up: number; down: number } {
  if (fleet) {
    return { up: fleet.up, down: fleet.down };
  }
  let up = 0;
  let down = 0;
  for (const node of rawNodes) {
    if (!visibleUuids.has(node.uuid)) {
      continue;
    }
    up += node.trafficUp;
    down += node.trafficDown;
  }
  return { up, down };
}
