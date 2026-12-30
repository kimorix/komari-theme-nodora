import { scanSegmentGrid } from "./ipProfileApi";
import { countSegmentChanges, type PtrResult, type SegmentGridResults } from "./ipProfileSegment";
import {
  missingHosts,
  readSegmentGrid,
  shouldCacheSegmentGrid,
  writeSegmentGrid,
} from "./segmentGridCache";

interface SegmentScanOptions {
  ip: string;
  /** 用户主动重扫：全段重查并绕过浏览器 HTTP 缓存；否则只补扫缓存里缺的格子。 */
  fresh: boolean;
  onStart: (targets: number) => void;
  /** 陆续返回结果；scanned 为本轮已返回的格子数。 */
  onProgress: (results: SegmentGridResults, scanned: number) => void;
  /** 扫完（含总超时）；changed 为与扫描前相比有变化的格子数。被取消时不调用。 */
  onFinish: (changed: number) => void;
}

/**
 * 启动一轮 C 段反查。旧结果留作占位，缓存只在扫完且失败不多时才写回：
 * 中途取消、卸载或超时都不动旧缓存，下次打开仍可用。
 */
export function startSegmentScan({
  ip,
  fresh,
  onStart,
  onProgress,
  onFinish,
}: SegmentScanOptions) {
  const previous = readSegmentGrid(ip);
  const collected: Array<PtrResult | undefined> = previous?.slice() ?? new Array(256).fill(undefined);
  const controller = new AbortController();
  let scanned = 0;
  let frame = 0;
  let skipFrame = true;

  const report = () => onProgress(collected.slice(), scanned);

  // 每 2 帧提交一次：8 并发下几秒的扫描可产生数十帧，全量提交会反复触发 256 格重算与 DOM diff。
  const handleFrame = () => {
    frame = 0;
    if (!skipFrame) {
      report();
    }
    skipFrame = !skipFrame;
  };
  const stop = () => {
    controller.abort();
    window.cancelAnimationFrame(frame);
  };

  report();
  void scanSegmentGrid(
    ip,
    (host, result) => {
      collected[host] = result;
      scanned += 1;
      frame ||= window.requestAnimationFrame(handleFrame);
    },
    controller.signal,
    { fresh, onStart, onlyHosts: previous && !fresh ? missingHosts(previous) : undefined },
  ).then(({ timedOut }) => {
    if (controller.signal.aborted) {
      return;
    }
    window.cancelAnimationFrame(frame);
    report();
    // 总超时没扫完、或大面积失败时不写缓存，下次打开重扫而不是直接读半份结果。
    if (!timedOut && shouldCacheSegmentGrid(collected)) {
      writeSegmentGrid(ip, collected);
    }
    onFinish(countSegmentChanges(previous, collected));
  });

  return {
    /** 静默停止（卸载、换段、重扫）：不再回调。 */
    dispose: stop,
    /** 用户取消：停下来，把已扫到的部分交出去。 */
    cancel: () => {
      stop();
      report();
    },
  };
}
