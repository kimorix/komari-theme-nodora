import * as React from "react";
import { readCachedSavedAt } from "./ipProfileCache";
import {
  segmentGridCacheKey,
  segmentScanProgress,
  type SegmentGridResults,
} from "./ipProfileSegment";
import { missingHosts, readSegmentGrid } from "./segmentGridCache";
import { useSegmentGridRefresh } from "./segmentRefresh";
import { startSegmentScan } from "./segmentScan";

/** 缓存里的完整结果；没有缓存或还有失败格要补扫时返回 null。 */
function readCompleteGrid(ip: string): SegmentGridResults | null {
  const cached = readSegmentGrid(ip);
  return cached && missingHosts(cached).length === 0 ? cached : null;
}

/**
 * C 段画像：enabled 后对整段逐个反查，结果按格逐步填入（undefined = 还没返回）。
 * 命中 24 小时缓存时成功格一次给全、失败格只补扫；瞬时网络失败不会冻结一天。
 * thirdPartyEnabled 关掉时不发任何 DoH 反查（只读本机缓存），中途关掉即停；重开后补扫。
 */
export function useSegmentGrid(ip: string, enabled: boolean, thirdPartyEnabled: boolean) {
  const [results, setResults] = React.useState<SegmentGridResults>(() => readSegmentGrid(ip) ?? []);
  const [done, setDone] = React.useState(() => readCompleteGrid(ip) != null);
  /** 大于 0 表示用户主动重扫过。 */
  const [attempt, setAttempt] = React.useState(0);
  const [targets, setTargets] = React.useState(0);
  const [scanned, setScanned] = React.useState(0);
  const [lastScanAt, setLastScanAt] = React.useState(() => readCachedSavedAt(segmentGridCacheKey(ip)));
  /** 最近一次重扫的结果；每次重扫都是新对象，用来触发一次性提示。 */
  const [lastUpdate, setLastUpdate] = React.useState<{ changed: number } | null>(null);
  const scanRef = React.useRef<ReturnType<typeof startSegmentScan> | null>(null);
  /** 已扫完的轮次：开关反复切换时不重复扫同一轮。 */
  const finishedScanRef = React.useRef("");

  const rescan = React.useCallback(() => {
    if (thirdPartyEnabled) {
      setAttempt((value) => value + 1);
    }
  }, [thirdPartyEnabled]);

  const cancel = React.useCallback(() => {
    scanRef.current?.cancel();
    setDone(true);
  }, []);

  // 顶栏“重新查询”联动。画像区没点开时不响应：此时没有扫描可伴随，
  // 缓存原样保留，不让一次顶栏刷新变成 254 次反查。
  useSegmentGridRefresh(ip, enabled, rescan);

  React.useEffect(() => {
    const scanId = `${ip}#${attempt}`;
    if (!enabled || !thirdPartyEnabled || finishedScanRef.current === scanId) {
      return;
    }
    const isRescan = attempt > 0;
    const complete = isRescan ? null : readCompleteGrid(ip);
    if (complete) {
      setResults(complete);
      setDone(true);
      return;
    }
    setDone(false);
    const scan = startSegmentScan({
      ip,
      fresh: isRescan,
      onStart: setTargets,
      onProgress: (next, count) => {
        setResults(next);
        setScanned(count);
      },
      onFinish: (changed) => {
        finishedScanRef.current = scanId;
        setDone(true);
        setLastScanAt(Date.now());
        if (isRescan) {
          setLastUpdate({ changed });
        }
      },
    });
    scanRef.current = scan;
    return () => scan.dispose();
  }, [ip, enabled, attempt, thirdPartyEnabled]);

  return {
    results,
    done,
    progress: segmentScanProgress(targets, scanned),
    lastScanAt,
    lastUpdate,
    rescan,
    cancel,
  };
}
