import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import { fetchIpProfile, fetchSegmentProfile, scanSegmentGrid } from "./ipProfileApi";
import {
  IP_PROFILE_FAILURE_TTL_MS,
  IP_PROFILE_PARTIAL_TTL_MS,
  IP_PROFILE_TTL_MS,
  isCompleteIpProfile,
  profileCacheKey,
  profileFailureCacheKey,
  readFailureCached,
  decodeSegmentGrid,
  encodeSegmentGrid,
  readCached,
  readCachedSavedAt,
  readIpProfileThirdPartyEnabled,
  removeSegmentCache,
  restoreProfileFromCache,
  sanitizeProfileForCache,
  sanitizeSegmentForCache,
  segmentCacheKey,
  segmentGridCacheKey,
  shouldCacheSegmentGrid,
  writeCached,
  writeIpProfileThirdPartyEnabled,
  type IpProfile,
  type SegmentProfile,
} from "./ipProfileModel";
import { countSegmentChanges, segmentScanProgress } from "./ipProfileSegment";

/** 顶栏“重新查询”要联动 C 段网格重新扫描：画像 hook 与网格 hook 不共享组件状态，
 * 用窗口事件把刷新请求递给网格（带 ip，只有同段的网格响应）。 */
export const SEGMENT_GRID_REFRESH_EVENT = "komaritheme:segment-grid-refresh";
export function requestSegmentGridRefresh(ip: string) {
  window.dispatchEvent(new CustomEvent(SEGMENT_GRID_REFRESH_EVENT, { detail: { ip } }));
}

/**
 * 顶栏刷新清掉的缓存：画像缓存 + 段摘要缓存（前缀段缓存键带 ASN 后缀，各 ASN 的键一起清）。
 * 网格缓存不在这里删——删缓存必须伴随一次新的扫描；网格没挂载时没有扫描可伴随，
 * 缓存原样保留；网格挂载时由刷新事件触发重扫，重扫不先删缓存，旧缓存保留到新扫描成功写回。
 */
export function clearCachesForSegmentRefresh(ip: string) {
  try {
    window.localStorage.removeItem(profileCacheKey(ip));
    // 失败标记也清掉：否则 refresh 后失败标记仍在，queryFn 直接返回旧的全失败画像、不重查。
    window.localStorage.removeItem(profileFailureCacheKey(ip));
  } catch {
    // ignore
  }
  removeSegmentCache(ip);
}

/** 第三方查询开关被别的标签页/抽屉改动时同步。 */
export const IP_PROFILE_CONSENT_EVENT = "komaritheme:ip-profile-consent-changed";

/** 画像抽屉里的第三方查询开关：默认开，状态存 localStorage（键见 utils/ipProfile 的 IP_PROFILE_THIRD_PARTY_KEY）。 */
export function useIpProfileThirdPartyEnabled() {
  const [enabled, setEnabledState] = useState(readIpProfileThirdPartyEnabled);
  useEffect(() => {
    const sync = () => setEnabledState(readIpProfileThirdPartyEnabled());
    window.addEventListener("storage", sync);
    window.addEventListener(IP_PROFILE_CONSENT_EVENT, sync);
    return () => {
      window.removeEventListener("storage", sync);
      window.removeEventListener(IP_PROFILE_CONSENT_EVENT, sync);
    };
  }, []);
  const setEnabled = useCallback((next: boolean) => {
    writeIpProfileThirdPartyEnabled(next);
    setEnabledState(next);
    window.dispatchEvent(new Event(IP_PROFILE_CONSENT_EVENT));
  }, []);
  return { enabled, setEnabled };
}

// 画像/网段两路查询共用同一缓存策略：与本机缓存同 TTL、1 小时回收、不重试、不随窗口聚焦重查。
const IP_PROFILE_QUERY_OPTIONS = {
  staleTime: IP_PROFILE_TTL_MS,
  gcTime: 60 * 60_000,
  retry: false,
  refetchOnWindowFocus: false,
} as const;

/** 打开画像时才查询；本机缓存：完整画像 24 小时，部分成功只缓存 1 小时
 * （缺失的源 1 小时后重查，不把残缺画像冻结一天），命中缓存不发任何请求。
 * staleTime 取短的 1 小时：过期后重查先读 localStorage，完整画像仍命中缓存不发请求。
 * 组合顺序：缓存命中 → restore → 失败标记读 → 开关门控 → fetch →
 * 写缓存用 sanitize + ttlMs → 全失败写失败标记（sanitize 后写，读出须 restore）。 */
export function useIpProfile(ip: string, enabled: boolean) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ["ip-profile", ip],
    queryFn: async ({ signal }) => {
      const cached = readCached<IpProfile>(profileCacheKey(ip));
      // 本机缓存是本地已有数据，开关关掉也能显示；只有没缓存又要现查时才受开关门控。
      if (cached) {
        return restoreProfileFromCache(cached, ip);
      }
      // 全源失败的 5 分钟标记还在：直接返回上次的全失败画像，不再重发多源请求。
      // 会话内 React Query 自身的 staleTime/gcTime 本来就会复用，标记主要挡
      // 刷新页面后的重复拉取；5 分钟一过标记失效，下次打开重新尝试。
      const failed = readFailureCached<IpProfile>(profileFailureCacheKey(ip));
      if (failed) {
        return restoreProfileFromCache(failed, ip);
      }
      if (!readIpProfileThirdPartyEnabled()) {
        throw new Error("ip-profile-third-party-disabled");
      }
      const profile = await fetchIpProfile(ip, signal);
      // 任一源成功才写画像缓存（完整 24 小时、部分 1 小时），写入前把 ip 换成哈希；
      // 全部源都失败时记 5 分钟失败标记（同样 sanitize 后写，不存明文 IP）。
      if (profile.sources.some((source) => source.ok)) {
        writeCached(
          profileCacheKey(ip),
          sanitizeProfileForCache(profile),
          Date.now(),
          undefined,
          isCompleteIpProfile(profile) ? IP_PROFILE_TTL_MS : IP_PROFILE_PARTIAL_TTL_MS,
        );
      } else {
        writeCached(
          profileFailureCacheKey(ip),
          sanitizeProfileForCache(profile),
          Date.now(),
          undefined,
          IP_PROFILE_FAILURE_TTL_MS,
        );
      }
      return profile;
    },
    enabled: enabled && Boolean(ip),
    ...IP_PROFILE_QUERY_OPTIONS,
    staleTime: IP_PROFILE_PARTIAL_TTL_MS,
  });

  const refresh = useCallback(() => {
    // 只清画像与段摘要键，网格缓存保留：顶栏刷新先删网格缓存的话，之后用户关闭/失败，
    // 旧缓存已丢，网格什么都显示不了。
    // 网格没挂载时缓存原样保留；挂载时由刷新事件触发重扫，重扫不先删缓存。
    clearCachesForSegmentRefresh(ip);
    // 发刷新事件，让已挂载的网格自己重扫（重扫不先删缓存，旧缓存保留到新扫描成功写回）。
    queryClient.removeQueries({ queryKey: ["ip-segment", ip] });
    void queryClient.refetchQueries({ queryKey: ["ip-profile", ip], exact: true });
    requestSegmentGridRefresh(ip);
    // 前缀段也显式重查：useIpSegment 的 key 是 ["ip-segment", ip, asn]（带 asn 第三段），
    // 这里不用 exact 才能按前缀匹配到它；只靠 removeQueries 的隐式重查不写在代码里等于没保证。
    void queryClient.refetchQueries({ queryKey: ["ip-segment", ip] });
  }, [ip, queryClient]);

  return { ...query, refresh };
}

/** 前缀段摘要（ASN 宣告数）只在用户打开 C 段时才查。 */
export function useIpSegment(ip: string, asn: number | null, enabled: boolean) {
  return useQuery({
    queryKey: ["ip-segment", ip, asn],
    queryFn: async ({ signal }) => {
      const cached = readCached<SegmentProfile>(segmentCacheKey(ip, asn));
      if (cached) {
        return cached;
      }
      if (!readIpProfileThirdPartyEnabled()) {
        throw new Error("ip-profile-third-party-disabled");
      }
      const segment = await fetchSegmentProfile(ip, asn, signal);
      if (segment.samples.some((sample) => sample.ok) || segment.asnPrefixes) {
        writeCached(segmentCacheKey(ip, asn), sanitizeSegmentForCache(segment));
      }
      return segment;
    },
    enabled: enabled && Boolean(ip),
    ...IP_PROFILE_QUERY_OPTIONS,
  });
}

type PtrResult = { ok: boolean; ptr: string | null };

/** 读本机缓存里的整段结果；没有或过期返回 null。失败格解码成 undefined（未查询），由调用方补扫。 */
export function readSegmentGrid(ip: string): Array<PtrResult | undefined> | null {
  return decodeSegmentGrid(readCached<unknown>(segmentGridCacheKey(ip)));
}

/** 缓存里还没查到的可用主机位（.0/.255 保留地址除外）：失败格与未返回格都要补扫。 */
function missingHosts(results: Array<PtrResult | undefined>): number[] {
  const missing: number[] = [];
  for (let host = 1; host < 255; host += 1) {
    if (!results[host]) {
      missing.push(host);
    }
  }
  return missing;
}

/**
 * 顶栏刷新/重试是否值得启动一次重扫：第三方开关关掉时不扫；画像区没点开
 * （enabled 为 false）时不扫——折叠状态下顶栏刷新不应触发 254 次 DoH 全量扫描，
 * 有缓存时走缓存捷径直接显示、零请求（先判缓存命中即直接显示）。
 * hasCachedGrid 保留在签名里（调用点兼容），不再作为重扫的授权：
 * 缓存命中只说明“有东西可显示”，不说明“用户要刷新它”。
 */
export function shouldRescanSegmentGrid(enabled: boolean, thirdPartyEnabled: boolean, _hasCachedGrid: boolean): boolean {
  // _hasCachedGrid 刻意不用：签名保留只为调用点兼容，见上。
  void _hasCachedGrid;
  if (!thirdPartyEnabled) {
    return false;
  }
  return enabled;
}

/**
 * C 段画像：enabled 后对整段逐个反查，结果按格逐步填入（undefined = 还没返回）。
 * 命中 24 小时缓存时成功格一次给全、失败格只补扫，不发全量请求；查完写缓存，
 * 成功格进缓存、失败格只记待重试，下次打开自动补扫，瞬时网络失败不会冻结一天。
 * 重扫（rescan）不先删缓存：旧缓存保留到新扫描成功写回，中途关闭/失败仍可用，
 * 重扫期间旧结果占位显示；retry 不删旧缓存。
 * thirdPartyEnabled 关掉时不发任何 DoH 反查（只读本机缓存）；开关重开后 effect
 * 重新跑，失败格按补扫路径继续。
 */
export function useSegmentGrid(ip: string, enabled: boolean, thirdPartyEnabled = true) {
  const [results, setResults] = useState<Array<PtrResult | undefined>>(() => readSegmentGrid(ip) ?? []);
  // 缓存捷径的 done 判定：只有缓存里 1–254 位全查到才算查完；含 undefined（失败格）
  // 时 done=false，effect 会只补扫失败格——否则失败格以 pending 灰态永久残留。
  const [done, setDone] = useState(() => {
    const cached = readSegmentGrid(ip);
    return cached != null && missingHosts(cached).length === 0;
  });
  const [attempt, setAttempt] = useState(0);
  // 顶栏刷新/重试把 forceEnabled 置 true、随 attempt+1 一起发：扫描完成即复位为
  // false，不再长期置位。画像区没点开时 rescan 直接忽略，forceEnabled
  // 只在打开态才会被置位；中途折叠时清理函数与 effect 折叠分支都会复位它，
  // 残留的 true 不会再让折叠的网格重开全量扫描。
  const [forceEnabled, setForceEnabled] = useState(false);
  // 本轮 attempt 是否已扫完：forceEnabled 复位会触发 effect 重跑，用它挡住重复扫描；
  // 扫描中途被 abort（卸载/换段/折叠/重扫）时清掉，下次条件满足可重新扫。
  const scannedAttemptRef = useRef(-1);
  const scanFinishedRef = useRef(true);
  // 跟踪最新的 enabled，供清理函数判断本次 abort 是“折叠”（须复位 forceEnabled）
  // 还是“重扫 bump / 换段”（须保留，见清理函数注释）。渲染期直接赋值：
  // 清理函数在提交阶段跑在被动 effect 之前，effect 里更新就晚了。
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  // 进行中的扫描控制器与“用户点取消”标志：只有用户取消才置 true，
  // effect 清理（卸载/换段/重试）触发的 abort 不走取消分支，避免旧扫描的收尾
  // 把新一轮的状态改掉。
  const controllerRef = useRef<AbortController | null>(null);
  const cancelledRef = useRef(false);
  // 重扫反馈：重扫时旧结果占位显示、格子几乎不变，原来的进度又按“还在 pending 的格子”算，
  // 一上来就是 254/254，界面看不出在干活。改成按本轮实际返回的格子计数，再记下检测时间与变化格数。
  const [scanTargets, setScanTargets] = useState(0);
  const [scanned, setScanned] = useState(0);
  const [lastScanAt, setLastScanAt] = useState<number | null>(() =>
    readCachedSavedAt(segmentGridCacheKey(ip)),
  );
  const [lastUpdate, setLastUpdate] = useState<{ changed: number; seq: number } | null>(null);

  // 重扫：不先删缓存，只 attempt+1，旧缓存保留到新扫描成功写回（先删的话中途关闭/失败就什么都没了）。
  // 画像区没点开时直接忽略——折叠+有缓存也不扫，走缓存捷径显示、零请求；
  // 第三方开关关掉时也忽略（不绕过第三方查询开关的门控）。
  // force=true（网格内“重新检测”按钮）：按钮 onClick 里 setRequested(true) 与 retry()
  // 同批提交，闭包里的 enabled 仍是旧值 false；force 绕过 enabled 门控（仍受第三方
  // 开关门控），首击即重扫，不用等第二次点击。
  const rescan = useCallback((force = false) => {
    if (!shouldRescanSegmentGrid(force || enabled, thirdPartyEnabled, readSegmentGrid(ip) != null)) {
      return;
    }
    setForceEnabled(true);
    setAttempt((value) => value + 1);
  }, [ip, enabled, thirdPartyEnabled]);

  /** 取消进行中的扫描：真正 abort，回到可重试状态（done=true 显示重试按钮），不卡在半扫状态。 */
  const cancel = useCallback(() => {
    cancelledRef.current = true;
    controllerRef.current?.abort();
    setDone(true);
  }, []);

  // 顶栏刷新只 bump attempt、不删缓存（理由同 rescan）。
  const retry = useCallback(() => {
    // 不先删缓存：旧缓存保留到新扫描成功写回，中途关闭/失败仍可用。
    setAttempt((value) => value + 1);
  }, []);

  // 顶栏“重新查询”的联动：只响应同 ip 的刷新请求。画像区折叠（enabled 为 false）时
  // 不响应——此时没有扫描可伴随，网格缓存原样保留，下次打开仍走缓存捷径/失败格补扫，
  // 不会因为一次顶栏刷新就把下次打开变成全量重扫。
  useEffect(() => {
    if (!enabled) {
      return undefined;
    }
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<{ ip?: string }>).detail?.ip !== ip) {
        return;
      }
      retry();
    };
    window.addEventListener(SEGMENT_GRID_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(SEGMENT_GRID_REFRESH_EVENT, onRefresh);
  }, [ip, enabled, retry]);

  useEffect(() => {
    // 画像区折叠/关闭时不扫描：forceEnabled 是顶栏刷新时留下的残留，这里直接复位
    // 并返回——只靠清理函数复位不够：同一提交内 effect 重跑读到的还是旧的
    // forceEnabled=true，会先启动一轮再被 abort，而首批 8 路 DoH 请求在调用
    // scanSegmentGrid 的当下就已经发出去了。
    if (!enabled) {
      if (forceEnabled) {
        setForceEnabled(false);
      }
      return undefined;
    }
    if (!enabled || !thirdPartyEnabled || !ip) {
      return undefined;
    }
    if (scannedAttemptRef.current === attempt && scanFinishedRef.current) {
      return undefined;
    }
    // attempt>0（重扫）时跳过缓存捷径、重新扫描，但旧缓存仍留在 localStorage 里：
    // 扫描中途关闭/失败不写回，下次打开还能用旧缓存，不用全量重扫。
    const cached = attempt === 0 ? readSegmentGrid(ip) : null;
    // 缓存全查完才走捷径：含 undefined（失败格）时不算查完，继续往下补扫失败格。
    if (cached && missingHosts(cached).length === 0) {
      setResults(cached);
      setDone(true);
      return undefined;
    }
    // 用户主动重扫（attempt>0）绕过浏览器 HTTP 缓存，否则一小时内拿到的都是旧应答。
    const fresh = attempt > 0;
    // 重扫期间旧结果占位显示，新扫描成功后才覆盖；缓存命中但有失败格时，
    // 成功格留作占位、只补扫失败格（onlyHosts），不发全量请求。
    const stale = cached ?? readSegmentGrid(ip);
    const collected: Array<PtrResult | undefined> = new Array(256).fill(undefined);
    // 重扫前的快照：扫完与新结果逐格比，得出“N 格有变化”。
    const before = fresh && stale ? stale.slice() : null;
    let scannedLocal = 0;
    setScanned(0);
    setScanTargets(0);
    if (stale) {
      for (let host = 0; host < 256; host += 1) {
        collected[host] = stale[host];
      }
      setResults(stale);
    } else {
      setResults([]);
    }
    setDone(false);
    const controller = new AbortController();
    controllerRef.current = controller;
    cancelledRef.current = false;
    let frame = 0;
    let frames = 0;
    // 每 2 帧提交一次：8 并发下 2~4 秒扫描可产生数十帧，全量提交会反复触发
    // 256 格 kinds/letters 重算与 DOM diff；隔帧提交把渲染量减半，收尾时强制提交一次不丢格。
    const flush = (force = false) => {
      frame = 0;
      frames += 1;
      if (!force && frames % 2 === 1) {
        return;
      }
      setResults(collected.slice());
      setScanned(scannedLocal);
    };
    const scheduleFlush = () => {
      if (!frame) {
        frame = window.requestAnimationFrame(() => flush());
      }
    };
    const finish = (result?: { timedOut: boolean }) => {
      // 清理触发的 abort（卸载/换段/重试）直接返回，别动新一轮的状态；
      // 用户取消则把已扫的部分提交出来并回到可重试状态。
      if (controller.signal.aborted && !cancelledRef.current) {
        return;
      }
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      flush(true);
      setDone(true);
      // 用户取消：只提交已扫的部分（上两行已提交）、回到可重试状态，不写缓存；
      // 本轮不记为“已扫完”（scanFinishedRef 保持 false），也不复位 forceEnabled：
      // 复位会触发 effect 重跑、立刻重扫、抵消取消。
      if (controller.signal.aborted) {
        return;
      }
      // 扫描完成：本轮记为已扫完，下次 effect 重跑不再无故扫描，同时复位 forceEnabled。
      scanFinishedRef.current = true;
      setForceEnabled(false);
      // 总超时只提交已扫部分展示，不写缓存：没扫完不是“查完且失败不多”，
      // 下次打开应重扫而不是直接读半份缓存。
      // 失败格 ≥32 也不写缓存：一次扫出大面积失败格的网格被缓存 24h，
      // 下次打开直接读到大面积失败态、不补扫。
      if (!controller.signal.aborted && !result?.timedOut && shouldCacheSegmentGrid(collected)) {
        writeCached(segmentGridCacheKey(ip), encodeSegmentGrid(collected));
      }
      setLastScanAt(Date.now());
      if (fresh) {
        setLastUpdate((prev) => ({ changed: countSegmentChanges(before, collected), seq: (prev?.seq ?? 0) + 1 }));
      }
    };
    // 本轮 attempt 标记：放在扫描分发前，缓存捷径已提前返回、此处一定是真扫描。
    scannedAttemptRef.current = attempt;
    scanFinishedRef.current = false;
    if (cached) {
      const missing = missingHosts(cached);
      // 缓存命中但有失败格：只补扫失败格，成功格不动。
      void scanSegmentGrid(
        ip,
        (host, result) => {
          collected[host] = result;
          scannedLocal += 1;
          scheduleFlush();
        },
        controller.signal,
        { onlyHosts: missing, fresh, onStart: setScanTargets },
      ).then(finish);
    } else {
      void scanSegmentGrid(
        ip,
        (host, result) => {
          collected[host] = result;
          scannedLocal += 1;
          scheduleFlush();
        },
        controller.signal,
        { fresh, onStart: setScanTargets },
      ).then(finish);
    }
    return () => {
      controller.abort();
      if (frame) {
        window.cancelAnimationFrame(frame);
      }
      // 扫描没跑完就被清理掉（卸载/换段/折叠/重扫），本轮 attempt 作废，下次条件满足可重新扫。
      if (!scanFinishedRef.current) {
        scannedAttemptRef.current = -1;
      }
      // abort 时也复位 forceEnabled：只在 .then 成功分支复位时，
      // 中途折叠 abort 后残留的 true 会让 effect 重跑再启动全量扫描；
      // .then 开头的 abort 判断拦不住这条路，复位必须放在清理函数里。
      // 但只在折叠时复位：换段清理时复位会多一次提交，清理函数会 abort
      // 掉新段刚启动的扫描再重开一轮，白白多一次 254 次 DoH 扫描；
      // 重扫 bump（同段、仍打开）同样不复位，新扫描完成时 .then 会复位。
      if (!enabledRef.current) {
        setForceEnabled(false);
      }
    };
  }, [ip, enabled, attempt, forceEnabled, thirdPartyEnabled]);

  // 返回的 retry 是 rescan（带 force 的门控重扫，供网格“重新检测”按钮首击即扫）；
  // 内部的 bump-only retry 只供顶栏刷新订阅 effect 用（折叠门控、不碰 forceEnabled）。
  const progress = done ? null : segmentScanProgress(scanTargets, scanned);
  return { results, done, retry: rescan, cancel, progress, lastScanAt, lastUpdate };
}
