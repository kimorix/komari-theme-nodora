import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SEGMENT_GRID_REFRESH_EVENT,
  clearCachesForSegmentRefresh,
  requestSegmentGridRefresh,
  shouldRescanSegmentGrid,
} from "@/hooks/useIpProfile";
import { profileCacheKey, segmentCacheKey, segmentGridCacheKey } from "@/utils/ipProfile";

const IP = "203.0.113.9";
const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");

/** Map 做的假 localStorage：removeSegmentCache 要遍历 length/key。 */
function memoryStorage() {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    key(index: number) {
      return [...map.keys()][index] ?? null;
    },
    getItem(key: string) {
      return map.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    removeItem(key: string) {
      map.delete(key);
    },
    clear() {
      map.clear();
    },
    has(key: string) {
      return map.has(key);
    },
  };
}

describe("R1b-03 顶栏刷新不再先删网格缓存", () => {
  const dispatchEvent = vi.fn();
  const addEventListener = vi.fn();
  const removeEventListener = vi.fn();
  const localStorage = memoryStorage();

  beforeEach(() => {
    dispatchEvent.mockClear();
    addEventListener.mockClear();
    removeEventListener.mockClear();
    vi.stubGlobal("window", { dispatchEvent, addEventListener, removeEventListener, localStorage });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("顶栏刷新发窗口事件，带同段 ip", () => {
    expect(SEGMENT_GRID_REFRESH_EVENT).toBe("komaritheme:segment-grid-refresh");
    requestSegmentGridRefresh(IP);
    expect(dispatchEvent).toHaveBeenCalledTimes(1);
    const event = dispatchEvent.mock.calls[0][0] as CustomEvent<{ ip?: string }>;
    expect(event.type).toBe("komaritheme:segment-grid-refresh");
    expect(event.detail.ip).toBe(IP);
  });

  it("rescan 准入：画像区点开、且第三方开关开着时才扫", () => {
    // 画像区点开：扫
    expect(shouldRescanSegmentGrid(true, true, false)).toBe(true);
    // 画像区折叠但有缓存：不扫——走缓存捷径直接显示、零请求（R1b-01）。
    // r2 曾把这里断言为 true（“有缓存正显示就扫”），那是新引入的错误行为：
    // 旧代码在同一情形下先判缓存命中即直接显示；顶栏刷新不应触发 254 次 DoH 全量扫描。
    expect(shouldRescanSegmentGrid(false, true, true)).toBe(false);
    // 画像区折叠且无缓存：不扫（B03：不应触发 254 次 DoH 全量扫描）
    expect(shouldRescanSegmentGrid(false, true, false)).toBe(false);
    // 第三方开关关掉：不扫（不绕过 937 的门控）
    expect(shouldRescanSegmentGrid(true, false, true)).toBe(false);
    expect(shouldRescanSegmentGrid(false, false, false)).toBe(false);
  });

  it("readSegmentGrid 返回类型与 934 对齐：Array<PtrResult | undefined> | null（R1b-03 927 侧）", () => {
    const source = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
    expect(source).toContain(
      "export function readSegmentGrid(ip: string): Array<PtrResult | undefined> | null {",
    );
  });

  it("扫描中折叠不重启扫描：effect 折叠分支与清理函数都复位 forceEnabled（R1b-02）", () => {
    const source = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
    const start = source.indexOf("export function useSegmentGrid");
    expect(start).toBeGreaterThan(-1);
    const body = source.slice(start);
    // 折叠分支：!enabled 时复位并直接返回，不启动扫描。只靠清理函数复位不够：
    // 同一提交内 effect 重跑读到的还是旧的 forceEnabled=true，会先启动一轮
    // 再被 abort，而首批 DoH 请求在调用 scanSegmentGrid 的当下就已发出。
    const foldGuard = body.indexOf("if (!enabled) {");
    expect(foldGuard).toBeGreaterThan(-1);
    expect(body.slice(foldGuard, foldGuard + 200)).toContain("setForceEnabled(false)");
    // effect 里不再有“folded + forceEnabled + 有缓存就扫”的 forced 通路。
    expect(body).not.toContain("const forced = forceEnabled");
    // 清理函数：controller.abort() 之后也有复位，不只在 .then 成功分支；
    // .then 开头的 abort 判断拦不住这条路，复位必须放在清理函数里。
    const abortAt = body.indexOf("controller.abort();");
    expect(abortAt).toBeGreaterThan(-1);
    const effectEnd = body.indexOf("}, [ip, enabled, attempt, forceEnabled, thirdPartyEnabled]);", abortAt);
    expect(effectEnd).toBeGreaterThan(abortAt);
    expect(body.slice(abortAt, effectEnd)).toContain("setForceEnabled(false)");
    // 扫描完成时 .then 成功分支的复位仍在。
    expect(body).toContain("setForceEnabled(false)");
  });

  it("顶栏刷新清缓存只清画像与段摘要，网格缓存原样保留（网格没挂载时也不丢）", () => {
    localStorage.setItem(profileCacheKey(IP), "{}");
    localStorage.setItem(segmentCacheKey(IP), "{}");
    // 段摘要键带 ASN 后缀：刷新时各 ASN 的键一起清。
    localStorage.setItem(segmentCacheKey(IP, 12345), "{}");
    localStorage.setItem(segmentGridCacheKey(IP), "{}");
    clearCachesForSegmentRefresh(IP);
    expect(localStorage.has(profileCacheKey(IP))).toBe(false);
    expect(localStorage.has(segmentCacheKey(IP))).toBe(false);
    expect(localStorage.has(segmentCacheKey(IP, 12345))).toBe(false);
    expect(localStorage.has(segmentGridCacheKey(IP))).toBe(true);
  });

  it("rescan 不再先删缓存：源码断言 rescan 体内无 removeItem", () => {
    const source = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
    const start = source.indexOf("const rescan = useCallback");
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf("}, [ip, enabled, thirdPartyEnabled]);", start);
    expect(end).toBeGreaterThan(start);
    const rescanBody = source.slice(start, end);
    expect(rescanBody).not.toContain("removeItem");
    expect(rescanBody).toContain("setAttempt");
  });

  it("顶栏刷新清缓存函数不碰网格缓存键（B3：段摘要走 removeSegmentCache 清全部 ASN 后缀键）", () => {
    const source = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
    const start = source.indexOf("export function clearCachesForSegmentRefresh");
    expect(start).toBeGreaterThan(-1);
    const end = source.indexOf("\n}\n", start);
    expect(end).toBeGreaterThan(start);
    const body = source.slice(start, end);
    expect(body).toContain("profileCacheKey");
    expect(body).toContain("removeSegmentCache(ip)");
    expect(body).not.toContain("segmentGridCacheKey");
  });

  it("refresh 不先删网格缓存：只清画像与段摘要键，并派发刷新事件", () => {
    const start = hookSource.indexOf("const refresh = useCallback");
    expect(start).toBeGreaterThan(-1);
    const end = hookSource.indexOf("}, [ip, queryClient]);", start);
    expect(end).toBeGreaterThan(start);
    const refreshBody = hookSource.slice(start, end);
    // F007 的先删模式绝不能出现在 refresh 里：删了缓存再派发重扫，重扫未必发生。
    expect(refreshBody).not.toContain("segmentGridCacheKey");
    expect(refreshBody).not.toContain("removeItem(segmentGridCacheKey");
    expect(refreshBody).toContain("clearCachesForSegmentRefresh(ip)");
    expect(refreshBody).toContain("requestSegmentGridRefresh(ip)");
  });

  it("网格订阅刷新事件：同 ip 才重扫，折叠时不响应、不 bump attempt", () => {
    expect(hookSource).toContain("window.addEventListener(SEGMENT_GRID_REFRESH_EVENT, onRefresh)");
    const start = hookSource.indexOf("const onRefresh = (event: Event)");
    expect(start).toBeGreaterThan(-1);
    const listenerBody = hookSource.slice(start, start + 400);
    expect(listenerBody).toContain("detail?.ip !== ip");
    expect(listenerBody).toContain("retry()");
    // 订阅 effect 以 enabled 门控：画像区折叠时不响应，缓存原样保留，
    // 下次打开仍走缓存捷径/失败格补扫，不会因一次顶栏刷新变成全量重扫。
    const effectStart = hookSource.lastIndexOf("useEffect(() => {", start);
    expect(hookSource.slice(effectStart, start)).toContain("if (!enabled) return undefined;");
  });
});

describe("r4 B1/B2/B4/B5/B6：首击重扫、换段清理、失败格补扫、开关接线、取消扫描", () => {
  const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
  const gridSource = readFileSync(new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url), "utf8");

  it("B1 rescan 接受显式 force 参数：force 时绕过 enabled 门控，首击即重扫", () => {
    const start = hookSource.indexOf("const rescan = useCallback");
    expect(start).toBeGreaterThan(-1);
    const end = hookSource.indexOf("}, [ip, enabled, thirdPartyEnabled]);", start);
    expect(end).toBeGreaterThan(start);
    const rescanBody = hookSource.slice(start, end);
    // force 参数存在，且门控以 force || enabled 判定：按钮 onClick 里 setRequested(true)
    // 与 retry() 同批提交、闭包 enabled 仍是旧值 false 时，force=true 仍能通过门控。
    expect(rescanBody).toContain("(force = false)");
    expect(rescanBody).toContain("shouldRescanSegmentGrid(force || enabled, thirdPartyEnabled");
    expect(rescanBody).toContain("setForceEnabled(true)");
    expect(rescanBody).toContain("setAttempt");
    // force 只绕 enabled 门控：第三方开关关掉时仍被 shouldRescanSegmentGrid 拦住。
    expect(shouldRescanSegmentGrid(false, false, true)).toBe(false);
    expect(shouldRescanSegmentGrid(true, true, true)).toBe(true);
  });

  it("B1 刷新按钮首击调 retry(true)，不再调无参 retry()", () => {
    expect(gridSource).toContain("grid.retry(true)");
    expect(gridSource).not.toContain("grid.retry();");
  });

  it("B2 换段清理不复位 forceEnabled：清理函数只在折叠时复位", () => {
    const start = hookSource.indexOf("export function useSegmentGrid");
    expect(start).toBeGreaterThan(-1);
    const body = hookSource.slice(start);
    const abortAt = body.indexOf("controller.abort();");
    expect(abortAt).toBeGreaterThan(-1);
    const effectEnd = body.indexOf("}, [ip, enabled, attempt, forceEnabled, thirdPartyEnabled]);", abortAt);
    expect(effectEnd).toBeGreaterThan(abortAt);
    const cleanup = body.slice(abortAt, effectEnd);
    // 只在 enabledRef 指示折叠时复位：换段（仍打开）清理时不复位，新段扫描不被
    // 下次提交的清理 abort 后重开一轮。
    expect(cleanup).toContain("if (!enabledRef.current) setForceEnabled(false);");
    expect(cleanup).not.toContain("ipRef");
    expect(body).not.toContain("ipRef");
  });

  it("B4 缓存捷径的 done 判定把含 undefined 的格视为未查完，并只补扫失败格", () => {
    const start = hookSource.indexOf("export function useSegmentGrid");
    expect(start).toBeGreaterThan(-1);
    const body = hookSource.slice(start);
    // done 初始值：缓存全查完才 true，含失败格（undefined）时 false。
    expect(body).toContain("missingHosts(cached).length === 0");
    // 缓存捷径只在无缺失格时走。
    expect(body).toContain("if (cached && missingHosts(cached).length === 0) {");
    // 缓存命中但有失败格：只补扫失败格（onlyHosts），成功格不动。
    expect(body).toContain("onlyHosts: missing");
    expect(body).toContain("missingHosts(cached)");
    // 写缓存用 934 口径：失败格 ≥32 不写，未返回也算失败。
    expect(body).toContain("shouldCacheSegmentGrid(collected)");
    expect(body).not.toContain("failed < 32");
  });

  it("B5 SegmentGrid 把第三方开关值传给 useSegmentGrid 的第 3 参数", () => {
    // 开关值以 prop 进来（934 形态）：组件内不再读 hook，prop 默认开。
    expect(gridSource).toContain("thirdPartyEnabled = true,");
    expect(gridSource).toContain("useSegmentGrid(ip, requested, thirdPartyEnabled)");
    expect(gridSource).not.toContain("useIpProfileThirdPartyEnabled");
  });

  it("B6 useSegmentGrid 返回含 cancel，且取消按钮调 grid.cancel()", () => {
    expect(hookSource).toMatch(/return \{ results, done, retry: rescan, cancel[,}\s]/);
    const start = hookSource.indexOf("const cancel = useCallback");
    expect(start).toBeGreaterThan(-1);
    const end = hookSource.indexOf("}, []);", start);
    expect(end).toBeGreaterThan(start);
    const cancelBody = hookSource.slice(start, end);
    expect(cancelBody).toContain("cancelledRef.current = true");
    expect(cancelBody).toContain("controllerRef.current?.abort()");
    expect(cancelBody).toContain("setDone(true)");
    // 取消分支：.then 里 abort 且已取消时提交已扫部分、回到可重试状态，不写缓存。
    expect(hookSource).toContain("if (controller.signal.aborted && !cancelledRef.current) return;");
    expect(gridSource).toContain('aria-label="取消扫描"');
    expect(gridSource).toContain("grid.cancel()");
  });
});

describe("r5 B2/B5：渲染层开关门控、取消后 effect 重跑可恢复", () => {
  const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
  const gridSource = readFileSync(new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url), "utf8");

  it("B2 visible 按开关门控：无缓存且关掉时不展示待扫描网格", () => {
    // 开关值是 prop（934 形态），不是组件内读 hook。
    expect(gridSource).toContain("thirdPartyEnabled = true,");
    expect(gridSource).not.toContain("const thirdPartyEnabled = thirdParty.enabled;");
    expect(gridSource).toContain("const visible = (requested && thirdPartyEnabled) || hasCache;");
    // 渲染层读开关不只在 hook 调用点：visible 行之外另有门控引用。
    expect(gridSource).not.toContain("const visible = requested || hasCache;");
  });

  it("B2 无缓存且关掉时显示关闭提示（复用 934 文案），而不是“查看”按钮", () => {
    expect(gridSource).toContain("第三方查询已关闭，C 段反查不可用。");
    // 提示在 !visible 分支里先于“查看”按钮出现：关掉时走到提示、不走到按钮。
    const noteAt = gridSource.indexOf("第三方查询已关闭，C 段反查不可用。");
    // 按按钮全称定位：短词 "查看 C 段画像" 会先命中 onExpandRef 处的注释（:293）。
    const buttonAt = gridSource.indexOf("查看 C 段画像 · 反查 256 个地址");
    expect(noteAt).toBeGreaterThan(-1);
    expect(buttonAt).toBeGreaterThan(noteAt);
  });

  it("B2 风险表 effect 以开关门控，不只看 visible", () => {
    const loadAt = gridSource.indexOf("void loadRiskLists(");
    expect(loadAt).toBeGreaterThan(-1);
    const effectStart = gridSource.lastIndexOf("useEffect(() => {", loadAt);
    expect(effectStart).toBeGreaterThan(-1);
    const effect = gridSource.slice(effectStart, loadAt + 200);
    expect(effect).toContain("if (!visible || !thirdPartyEnabled) return undefined;");
    expect(gridSource).toContain("}, [visible, thirdPartyEnabled, riskAttempt]);");
  });

  it("B2 红线：isSegmentCellSheetOpen 与 pick 相关逻辑原样保留", () => {
    expect(gridSource).toContain("export function isSegmentCellSheetOpen()");
    expect(gridSource).toContain("const pickNow = ");
    expect(gridSource).toContain("const cancelPendingPick = () => {");
  });

  it("B5 取消分支不把本轮记为已扫完：scanFinishedRef 只在非 abort 路径置 true", () => {
    const start = hookSource.indexOf("export function useSegmentGrid");
    expect(start).toBeGreaterThan(-1);
    const body = hookSource.slice(start);
    // 934 把 .then 回调抽成具名 finish：锚点改到 "const finish = "（业务语义不变，只换测试字面量）。
    const finishAt = body.indexOf("const finish = ");
    expect(finishAt).toBeGreaterThan(-1);
    const finishBody = body.slice(finishAt);
    // 取消分支（abort）在 scanFinishedRef 置 true 之前就 return：取消后的
    // attempt 在 effect 看来仍是“没扫完”，开关重开等重跑时 guard 不拦、可恢复。
    const abortReturn = finishBody.indexOf("if (controller.signal.aborted) {");
    const finishedAt = finishBody.indexOf("scanFinishedRef.current = true;");
    expect(abortReturn).toBeGreaterThan(-1);
    expect(finishedAt).toBeGreaterThan(abortReturn);
    // 取消分支内不复位 forceEnabled：复位会触发 effect 重跑，guard 此时不拦、
    // 会立刻重扫、抵消取消；残留的 true 留待下次扫描完成或折叠时复位。
    expect(finishBody.slice(abortReturn, finishedAt)).not.toContain("setForceEnabled(false)");
    // 正常扫完仍复位 forceEnabled。
    expect(finishBody.slice(finishedAt, finishedAt + 200)).toContain("setForceEnabled(false)");
  });

  it("B5 取消仍不写缓存：写缓存只在 abort 检查通过后", () => {
    const start = hookSource.indexOf("export function useSegmentGrid");
    const body = hookSource.slice(start);
    // 934 把 .then 回调抽成具名 finish：锚点改到 "const finish = "（业务语义不变，只换测试字面量）。
    const finishAt = body.indexOf("const finish = ");
    const finishBody = body.slice(finishAt);
    const abortReturn = finishBody.indexOf("if (controller.signal.aborted) {");
    const writeAt = finishBody.indexOf("writeCached(segmentGridCacheKey(ip)");
    expect(abortReturn).toBeGreaterThan(-1);
    expect(writeAt).toBeGreaterThan(abortReturn);
    // 清理 abort（卸载/换段/重试）仍在 finish 开头直接返回，不动新轮状态。
    expect(finishBody).toContain("if (controller.signal.aborted && !cancelledRef.current) return;");
  });

  it("B5 取消后手动重扫仍能跑：guard 只拦“同 attempt 且已扫完”", () => {
    expect(hookSource).toContain(
      "if (scannedAttemptRef.current === attempt && scanFinishedRef.current) return undefined;",
    );
    // rescan / forceEnabled / scannedAttemptRef 的既有语义不动。
    expect(hookSource).toContain("const rescan = useCallback((force = false) => {");
    expect(hookSource).toContain("}, [ip, enabled, thirdPartyEnabled]);");
  });
});

describe("r7 B2：开关关 + 部分缓存时顶栏不露假进度、“重新检测”不死按钮（934 B5 同款搬到 927）", () => {
  const gridSource = readFileSync(new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url), "utf8");

  it("!done 分支按开关分流：开时显示进度与取消，关时只显示“已暂停”", () => {
    const headAt = gridSource.indexOf("{!grid.done ? (");
    expect(headAt).toBeGreaterThan(-1);
    const headBlock = gridSource.slice(headAt, headAt + 1400);
    // 进度与取消只在开态分支里：关态分支只有“已暂停”文案。
    expect(headBlock).toContain("thirdPartyEnabled ? (");
    expect(headBlock).toContain("已暂停");
    expect(headBlock).toContain("{progress.done} / {progress.total}");
    expect(headBlock).toContain('aria-label="取消扫描"');
    // 关态分支内不含进度与取消：已暂停文案之后、!done 分支结束之前无二者。
    const pausedAt = headBlock.indexOf("已暂停");
    const doneBranchAt = headBlock.indexOf(") : (", pausedAt);
    expect(doneBranchAt).toBeGreaterThan(pausedAt);
    const pausedBlock = headBlock.slice(pausedAt, doneBranchAt);
    expect(pausedBlock).not.toContain("{progress.done} / {progress.total}");
    expect(pausedBlock).not.toContain('aria-label="取消扫描"');
  });

  it("“重新检测”关态下点它无任何扫描动作：按钮置灰 + retryAll 开头即守卫返回", () => {
    // 按钮 onClick={retryAll}，守卫在 retryAll 定义体内最前（R5-30：按定义锚定，不按按钮位置切片）。
    const retryAt = gridSource.indexOf('aria-label="重新检测"');
    expect(retryAt).toBeGreaterThan(-1);
    const buttonBlock = gridSource.slice(Math.max(0, retryAt - 500), retryAt + 1100);
    expect(buttonBlock).toContain("disabled={!thirdPartyEnabled}");
    expect(buttonBlock).toContain("onClick={retryAll}");
    const defAt = gridSource.indexOf("const retryAll = () => {");
    expect(defAt).toBeGreaterThan(-1);
    const retryBody = gridSource.slice(defAt, defAt + 600);
    // 守卫在 retryAll 体内最前：先于 setSheetHost / onExpand / grid.retry(true)，
    // 关态下 onExpand 不置 requested、retry 不发请求（shouldRescanSegmentGrid 也拦开关）。
    const guardAt = retryBody.indexOf("if (!thirdPartyEnabled) return;");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(retryBody.indexOf("setSheetHost(null);"));
    expect(guardAt).toBeLessThan(retryBody.indexOf("onExpand?.();"));
    expect(guardAt).toBeLessThan(retryBody.indexOf("grid.retry(true)"));
    // 同一守卫也覆盖开关关 + 完整缓存（done=true 时按钮同样可达，r5 既有遗留一并修掉）。
    expect(shouldRescanSegmentGrid(true, false, true)).toBe(false);
  });
});

describe("r6 B3/B4：hasCache 磁盘判定、useIpSegment 门控 + 有缓存 RIPE 自动触发", () => {
  const gridSource = readFileSync(new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url), "utf8");
  const sheetSource = readFileSync(new URL("../../src/components/instance/IpProfileSheet.tsx", import.meta.url), "utf8");

  it("B3 hasCache 按缓存存在判定：开关关 + 部分缓存时显示缓存", () => {
    expect(gridSource).toContain("const hasCache = readSegmentGrid(ip) != null;");
    expect(gridSource).toContain("readSegmentGrid, SEGMENT_GRID_REFRESH_EVENT");
    // 旧判定只看 done：含失败格的部分缓存 done=false，开关关就错显示“不可用”；
    // 取消后的内存 partial 也会反向误判（done=true 且 results 恒 256）。
    expect(gridSource).not.toContain("grid.done && grid.results.length === 256");
    // 有缓存仍显示（visible 的 hasCache 分支不变），没缓存才显示不可用提示。
    expect(gridSource).toContain("const visible = (requested && thirdPartyEnabled) || hasCache;");
    expect(gridSource).toContain("第三方查询已关闭，C 段反查不可用。");
  });

  it("B4 useIpSegment 按开关门控，旧 onClickCapture 接线拆除", () => {
    expect(sheetSource).toContain("useIpProfileThirdPartyEnabled");
    expect(sheetSource).toContain("useIpSegment(profile.ip, profile.asn, requested && thirdParty.enabled)");
    expect(sheetSource).not.toContain("useIpSegment(profile.ip, profile.asn, requested)");
    expect(sheetSource).not.toContain("onClickCapture");
    // SegmentCard 把展开通知交给 SegmentGrid 的 onExpand（934/937 形态）。
    // 合并后 SegmentGrid 以多行 JSX 传 prop：开关值也经 prop 进来。
    expect(sheetSource).toContain("<SegmentGrid");
    expect(sheetSource).toContain("ip={profile.ip}");
    expect(sheetSource).toContain("thirdPartyEnabled={thirdParty.enabled}");
    expect(sheetSource).toContain("onExpand={() => setRequested(true)}");
    expect(gridSource).toContain("onExpand?: () => void;");
  });

  it("B4 “查看”与“重新检测”是展开动作：调 onExpand 通知外层查 ASN 宣告数", () => {
    // “查看 C 段画像”按钮：先 onExpand 再 setRequested（按按钮全称定位，避开注释里的同词）。
    const viewAt = gridSource.indexOf("查看 C 段画像 · 反查 256 个地址");
    expect(viewAt).toBeGreaterThan(-1);
    const viewBlock = gridSource.slice(gridSource.lastIndexOf("onClick", viewAt), viewAt + 200);
    expect(viewBlock).toContain("onExpand?.();");
    expect(viewBlock).toContain("setRequested(true);");
    // “重新检测”按钮 onClick={retryAll}：同样先 onExpand 再重扫，动作在 retryAll 定义里（R5-30）。
    const retryAt = gridSource.indexOf('aria-label="重新检测"');
    expect(retryAt).toBeGreaterThan(-1);
    const retryBlock = gridSource.slice(Math.max(0, retryAt - 500), retryAt + 1100);
    expect(retryBlock).toContain("onClick={retryAll}");
    const defAt = gridSource.indexOf("const retryAll = () => {");
    expect(defAt).toBeGreaterThan(-1);
    const retryBody = gridSource.slice(defAt, defAt + 600);
    expect(retryBody).toContain("onExpand?.();");
    expect(retryBody).toContain("grid.retry(true)");
  });

  it("B4 IPv4 有缓存 + 开关开时 AS 宣告行出现：可见即自动触发，不依赖“查看”按钮", () => {
    // 有缓存时网格直接可见、“查看”按钮不渲染：可见且开关开时 SegmentGrid
    // 自动调 onExpand 置 requested=true，RIPE 请求才有触发路径。
    expect(gridSource).toContain("if (visible && thirdPartyEnabled) onExpandRef.current?.();");
    // 触发链闭合：onExpand 置 requested（外层），门控放行后 useIpSegment 才跑，
    // prefixes 回来后“AS 宣告”行渲染。
    expect(sheetSource).toContain("onExpand={() => setRequested(true)}");
    expect(sheetSource).toContain("requested && thirdParty.enabled");
    expect(sheetSource).toContain("{prefixes && profile.asn ? (");
    expect(sheetSource).toContain("AS${profile.asn} 宣告");
    // 开关关时不自动触发：effect 以 thirdPartyEnabled 门控。
    const effectAt = gridSource.indexOf("if (visible && thirdPartyEnabled) onExpandRef.current?.();");
    const effectStart = gridSource.lastIndexOf("useEffect(() => {", effectAt);
    expect(gridSource.slice(effectStart, effectAt + 120)).toContain("}, [visible, thirdPartyEnabled]);");
  });
});
