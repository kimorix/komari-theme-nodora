import { z } from "zod";

// 旧版 records 接口的公共部分：响应结构、条数上限与记录提取，负载和 Ping 共用。

export const RpcRecordsSchema = z
  .object({
    count: z.number().default(0),
    records: z.unknown().optional(),
    tasks: z.unknown().optional(),
  })
  .loose();

export const MAX_RPC_RECORDS = 20_000;

// RPC 方法名：getRecords 三处调用共用（getNodesLatestStatus/getNodes 各 1 次，不提）。
export const RPC_METHOD_GET_RECORDS = "common:getRecords";

export interface RpcRecordsPayload {
  count?: number;
  records?: unknown;
  tasks?: unknown;
}

// RPC 返回的 count 不可信（缺失/非数/<=0 时用实际条数兜底）：load 与 ping 两路归一化共用。
export function resolveRpcRecordCount(payload: RpcRecordsPayload, records: readonly unknown[]): number {
  const count = payload.count;
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? count : records.length;
}

export function getRecordsMaxCount(hours: number, recordsPerHour: number) {
  const safeHours = Number.isFinite(hours) && hours > 0 ? hours : 1;
  return Math.min(
    MAX_RPC_RECORDS,
    Math.max(recordsPerHour, Math.ceil(safeHours * recordsPerHour)),
  );
}

export function extractRpcRecords(payload: RpcRecordsPayload, key?: string): unknown[] {
  if (Array.isArray(payload.records)) {
    return payload.records;
  }
  if (!payload.records || typeof payload.records !== "object") {
    return [];
  }

  const recordsByKey = payload.records as Record<string, unknown>;
  if (key && Array.isArray(recordsByKey[key])) {
    return recordsByKey[key];
  }

  return Object.values(recordsByKey).flatMap((value) =>
    Array.isArray(value) ? value : [],
  );
}
