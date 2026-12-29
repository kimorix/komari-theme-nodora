import { z } from "zod";
import {
  apiGet,
  rpcCall,
  DEFAULT_API_TIMEOUT_MS,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { PingTaskSchema, type PingRecordsResponse, type PingTask } from "@/types/komari";
import { waitForSharedRequest } from "@/utils/abort";

// Ping 任务列表：公开任务带 60 秒缓存与请求共享，旧后端按记录推导。

export function derivePingTasks(records: PingRecordsResponse["records"]): PingTask[] {
  return Array.from(new Set(records.map((record) => record.task_id)))
    .sort((a, b) => a - b)
    .map((id) => ({
      id,
      interval: 60,
      name: `任务 #${id}`,
      loss: 0,
      clients: [],
      type: "icmp",
      target: "",
      weight: id,
    }));
}

let publicPingTasksCache: PingTask[] | null = null;
let publicPingTasksCachedAt = 0;
let publicPingTasksRequest: Promise<PingTask[]> | null = null;

export const PUBLIC_PING_TASKS_CACHE_TTL_MS = 60_000;

export function requestPublicPingTasks(): Promise<PingTask[]> {
  // 共享请求只用自己的超时，不绑定任何调用方的 signal：先来的一取消，后来的会跟着丢任务名。
  publicPingTasksRequest ??= rpcCall(
    "public:getPublicPingTasks",
    {},
    z.array(PingTaskSchema),
    { timeout: DEFAULT_API_TIMEOUT_MS },
  )
    .then((tasks) => {
      const parsed = tasks as PingTask[];
      // 空数组也缓存 60 秒：之前空结果置 cachedAt=0，每次 Ping 查询都重新 RPC。
      publicPingTasksCache = parsed;
      publicPingTasksCachedAt = Date.now();
      return parsed;
    })
    .finally(() => {
      publicPingTasksRequest = null;
    });
  return publicPingTasksRequest;
}

export function loadPublicPingTasks(options?: ApiCallOptions) {
  if (publicPingTasksCache && Date.now() - publicPingTasksCachedAt < PUBLIC_PING_TASKS_CACHE_TTL_MS) {
    return Promise.resolve(publicPingTasksCache);
  }
  return waitForSharedRequest(requestPublicPingTasks(), options?.signal, options?.timeout);
}

export async function getAdminPingTasks(options?: ApiCallOptions): Promise<PingTask[]> {
  return (await apiGet("/api/admin/ping", z.array(PingTaskSchema), options)) as PingTask[];
}
