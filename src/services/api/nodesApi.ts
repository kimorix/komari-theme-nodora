import { z } from "zod";
import {
  apiGet,
  rpcCall,
  parseArrayLenient,
  warnDegradedOnce,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { NodeInfoSchema, AdminClientSchema, type NodeInfo, type AdminClient } from "@/types/komari";
import { rethrowIfAborted } from "@/utils/abort";

// 节点列表与实时状态。

function normalizeRpcLatestStatus(
  payload: unknown,
): Record<string, unknown> {
  if (payload && typeof payload === "object" && !Array.isArray(payload)) {
    const maybeRecords = (payload as Record<string, unknown>).records;
    const wrapped = z.record(z.string(), z.unknown()).safeParse(maybeRecords);
    if (wrapped.success) {
      return wrapped.data;
    }
  }

  const direct = z.record(z.string(), z.unknown()).safeParse(payload);
  if (direct.success) {
    return direct.data;
  }

  return {};
}

export async function getNodesLatestStatus(
  uuids?: string[],
  options?: { timeout?: number; signal?: AbortSignal },
): Promise<Record<string, unknown>> {
  const payload = await rpcCall(
    "common:getNodesLatestStatus",
    uuids && uuids.length > 0 ? { uuids } : {},
    z.unknown(),
    options,
  );
  return normalizeRpcLatestStatus(payload);
}

export async function getNodes(options?: ApiCallOptions): Promise<NodeInfo[]> {
  // 走 common:getNodes（RPC2）：它按 SendIpAddrToGuest 设置下发 ipv4/ipv6（管理员全量 /
  // 访客打码），所以前端能显示 V4/V6；/api/nodes 则永远抹掉 IP，拿不到。
  try {
    const map = await rpcCall(
      "common:getNodes",
      {},
      z.record(z.string(), z.unknown()),
      options,
    );
    // 逐条解析(与 parseArrayLenient 同口径):单个坏条目只丢它自己,不让整表抛错、
    // 回退到不含 IP 的 /api/nodes(那样所有节点的 V4/V6 标签都会消失)。
    // 全部条目都坏时才当作 RPC 不可用,走下面的兜底。
    const entries = Object.values(map);
    const nodes = parseArrayLenient(NodeInfoSchema, entries) as NodeInfo[];
    if (entries.length > 0 && nodes.length === 0) {
      throw new Error("Schema mismatch on rpc:common:getNodes: no valid node entry");
    }
    return nodes;
  } catch (error) {
    rethrowIfAborted(options?.signal, error);
    // RPC 不可用时兜底回旧的 HTTP 接口（拿不到 IP，但节点列表照常加载）。
    // 提示一次：此时卡片不会有 V4/V6 标签，便于排查“标签消失”。
    warnDegradedOnce("nodes-rpc", "common:getNodes 不可用,已回退 /api/nodes(不含 IP,V4/V6 标签不显示)");
    return (await apiGet("/api/nodes", z.array(NodeInfoSchema), options)) as NodeInfo[];
  }
}

export async function getAdminClients(options?: ApiCallOptions): Promise<AdminClient[]> {
  return (await apiGet("/api/admin/client/list", z.array(AdminClientSchema), options)) as AdminClient[];
}
