import { getLoadRecords } from "@/services/api";
import type { LoadRecordsResponse } from "@/types/komari";

/** records 回退路径的并发分批上限：今日 / 昨日两条回退链共用。 */
const RECORDS_FALLBACK_CONCURRENCY = 8;

interface BatchedLoadRecordResult {
  uuid: string;
  result: PromiseSettledResult<LoadRecordsResponse>;
}

/**
 * 逐节点 records 回退拉取：按并发上限分批、每批 allSettled，单节点失败不中断整批。
 * 只负责拉取与分批；失败占位/跳过、全军覆没抛错由调用方按各自语义处理。
 * 中止检查也不在此处统一：今日回退抛 AbortError、昨日回退抛原 metrics 错误，
 * 调用方通过 onBatchSettled 在每批结束后按自己的语义检查。
 */
export async function fetchBatchedLoadRecords(
  uuids: readonly string[],
  rangeHours: number,
  options: {
    signal: AbortSignal;
    timeout: number;
    onBatchSettled?: () => void;
  },
): Promise<BatchedLoadRecordResult[]> {
  const out: BatchedLoadRecordResult[] = [];
  for (let index = 0; index < uuids.length; index += RECORDS_FALLBACK_CONCURRENCY) {
    const batch = uuids.slice(index, index + RECORDS_FALLBACK_CONCURRENCY);
    const settled = await Promise.allSettled(
      batch.map((uuid) =>
        getLoadRecords(uuid, rangeHours, {
          signal: options.signal,
          timeout: options.timeout,
          // 聚合接口刚刚失败过，兼容路径直接读 records，避免每台节点重复探测。
          skipMetricQuery: true,
        }),
      ),
    );
    settled.forEach((result, offset) => {
      const uuid = batch[offset];
      if (uuid) {
        out.push({ uuid, result });
      }
    });
    options.onBatchSettled?.();
  }
  return out;
}
