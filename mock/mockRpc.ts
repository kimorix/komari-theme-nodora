import { nodes } from "./mockNodes";
import { pingMetricPayload, pingRecords, pingTasks } from "./mockPing";
import { json, nodesFailMode, publicNodes } from "./mockResponse";
import { latestStatus, loadMetricPayload, loadRecords } from "./mockStatus";
import { isRateOnlyQuery, trafficMetricPayload } from "./mockTraffic";

interface RpcParams {
  uuid?: string;
  type?: string;
  task_id?: number;
  hours?: number;
  metric_keys?: string[];
  entity_ids?: string[];
  tags?: { task_id?: string };
  start?: string;
  end?: string;
}

/** 返回 undefined 表示方法未实现。 */
type RpcHandler = (params: RpcParams) => unknown;

/**
 * 各类 metric key 都要有响应：任何一类返回 Method not found 都会置位全局降级标志，
 * 把其余 metrics 路径一并拖下水（dev 与真实后端行为背离）。
 */
function queryMetrics(params: RpcParams) {
  const metricKeys = params.metric_keys ?? [];
  if (metricKeys.some((key) => key.startsWith("ping."))) {
    return pingMetricPayload(params);
  }
  const wantsTraffic = metricKeys.some((key) => key === "traffic.up" || key === "traffic.down");
  return wantsTraffic || isRateOnlyQuery(metricKeys)
    ? trafficMetricPayload(params)
    : loadMetricPayload(params);
}

function getRecords(params: RpcParams) {
  const isPing = params.type === "ping";
  const records = isPing
    ? pingRecords(params.uuid, params.task_id)
    : loadRecords(params.uuid ?? nodes[0].uuid);
  return { count: records.length, records, tasks: isPing ? pingTasks : [] };
}

// public:getPingMetricStats 故意不实现：接口层会用 records 本地计算，足够 dev 用。
const RPC_HANDLERS: Record<string, RpcHandler> = {
  "public:queryMetrics": queryMetrics,
  "public:getPublicPingTasks": () => pingTasks,
  // 与 /api/nodes 一起失败，RPC 回退到 HTTP 时才会真正走到“读取失败”。
  "common:getNodes": () =>
    nodesFailMode()
      ? undefined
      : Object.fromEntries(publicNodes().map((node) => [node.uuid, node])),
  "common:getNodesLatestStatus": latestStatus,
  "common:getRecords": getRecords,
};

export async function handleRpc(request: Request): Promise<Response> {
  const { id, method = "", params = {} } = (await request.json()) as {
    id?: number | string;
    method?: string;
    params?: RpcParams;
  };
  const result = RPC_HANDLERS[method]?.(params);
  // 未实现的方法返回标准错误，与真实后端一致——空对象伪装成功会让 dev 测不出接口缺失。
  return json(
    result === undefined
      ? { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } }
      : { jsonrpc: "2.0", id, result },
  );
}
