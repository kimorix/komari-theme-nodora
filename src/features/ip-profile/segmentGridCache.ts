// C 段网格的本地缓存：编解码、读写，以及哪些格子需要补扫。

import { isRecord } from "@/utils/guards";
import { readCached, writeCached } from "./ipProfileCache";
import {
  isReservedHost,
  segmentGridCacheKey,
  type PtrResult,
  type SegmentGridResults,
} from "./ipProfileSegment";

const SEGMENT_SIZE = 256;

/**
 * 网格缓存：cells 只存成功格的 PTR（字符串 / null 无记录），failed 列出失败主机位。
 * 失败格不冻结成“查询失败”：下次打开只补扫 failed 里的格子，成功格直接显示。
 */
interface SegmentGridCache {
  cells: Array<string | null>;
  failed: number[];
}

/** 还没查到结论的可用主机位（.0/.255 保留地址除外）：失败格与未返回格都要补扫。 */
export function missingHosts(results: SegmentGridResults): number[] {
  return Array.from({ length: SEGMENT_SIZE }, (_, host) => host).filter(
    (host) => !isReservedHost(host) && !results[host]?.ok,
  );
}

/**
 * 扫完写缓存的失败格上限：失败格 ≥32 说明整段大面积不可达，
 * 写缓存会把大面积失败态冻结 24h，下次打开直接读到、不补扫。
 */
export const SEGMENT_GRID_CACHE_MAX_FAILED = 32;

/** 本轮扫描结果是否值得写缓存：未返回也算失败。 */
export function shouldCacheSegmentGrid(results: SegmentGridResults): boolean {
  return missingHosts(results).length < SEGMENT_GRID_CACHE_MAX_FAILED;
}

export function encodeSegmentGrid(results: SegmentGridResults): SegmentGridCache {
  return {
    cells: Array.from({ length: SEGMENT_SIZE }, (_, host) => {
      const result = results[host];
      return !isReservedHost(host) && result?.ok ? result.ptr : null;
    }),
    failed: missingHosts(results),
  };
}

/** 旧格式数组（PTR 字符串 / null / 0 查询失败）换成新格式。 */
function upgradeLegacyCells(cells: unknown[]): { cells: unknown[]; failed: unknown[] } {
  return {
    cells: cells.map((item) => (item === 0 ? null : item)),
    failed: [...cells.keys()].filter((host) => cells[host] === 0),
  };
}

function isHostNumber(value: unknown): value is number {
  return Number.isInteger(value) && Number(value) >= 0 && Number(value) < SEGMENT_SIZE;
}

/**
 * 解码缓存；数量不对或出现非法类型说明缓存已损坏，返回 null 触发重扫，
 * 不静默当成“无 PTR”。失败格解码成 undefined（未查询），由调用方补扫。
 */
export function decodeSegmentGrid(cache: unknown): Array<PtrResult | undefined> | null {
  const source = Array.isArray(cache) ? upgradeLegacyCells(cache) : cache;
  if (!isRecord(source) || !Array.isArray(source.cells) || !Array.isArray(source.failed)) {
    return null;
  }
  const cells: unknown[] = source.cells;
  const isValid =
    cells.length === SEGMENT_SIZE &&
    cells.every((item) => item === null || typeof item === "string") &&
    source.failed.every(isHostNumber);
  if (!isValid) {
    return null;
  }
  const failed = new Set(source.failed);
  return (cells as Array<string | null>).map((ptr, host) =>
    failed.has(host) ? undefined : { ok: true, ptr },
  );
}

/** 读本机缓存里的整段结果；没有或过期返回 null。 */
export function readSegmentGrid(ip: string): Array<PtrResult | undefined> | null {
  return decodeSegmentGrid(readCached<unknown>(segmentGridCacheKey(ip)));
}

/** 有缓存但还有失败格：打开画像时要接着补扫。 */
export function hasPartialSegmentGrid(ip: string): boolean {
  const cached = readSegmentGrid(ip);
  return cached != null && missingHosts(cached).length > 0;
}

export function writeSegmentGrid(ip: string, results: SegmentGridResults) {
  writeCached(segmentGridCacheKey(ip), encodeSegmentGrid(results));
}
