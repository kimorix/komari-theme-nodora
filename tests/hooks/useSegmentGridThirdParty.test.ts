import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  IP_PROFILE_THIRD_PARTY_KEY,
  readIpProfileThirdPartyEnabled,
  writeIpProfileThirdPartyEnabled,
} from "@/utils/ipProfile";

const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");
const gridSource = readFileSync(
  new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url),
  "utf8",
);
const sheetSource = readFileSync(
  new URL("../../src/components/instance/IpProfileSheet.tsx", import.meta.url),
  "utf8",
);

/** Map 做的假 localStorage：读写开关只用 getItem/setItem，其余字段补齐 Storage 形态。 */
function fakeStore() {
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
  };
}

describe("B5 thirdPartyEnabled 接线（934 侧）", () => {
  it("开关读写与 937 同键同默认：未设置默认开，0/false 关，1 开", () => {
    expect(IP_PROFILE_THIRD_PARTY_KEY).toBe("komaritheme:ip-profile:third-party");
    const store = fakeStore();
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
    writeIpProfileThirdPartyEnabled(false, store);
    expect(readIpProfileThirdPartyEnabled(store)).toBe(false);
    writeIpProfileThirdPartyEnabled(true, store);
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
    store.setItem(IP_PROFILE_THIRD_PARTY_KEY, "false");
    expect(readIpProfileThirdPartyEnabled(store)).toBe(false);
    store.setItem(IP_PROFILE_THIRD_PARTY_KEY, "0");
    expect(readIpProfileThirdPartyEnabled(store)).toBe(false);
  });

  it("useSegmentGrid 有第 3 参数 thirdPartyEnabled（默认开），扫描 effect 以它门控", () => {
    expect(hookSource).toContain(
      "export function useSegmentGrid(ip: string, enabled: boolean, thirdPartyEnabled = true)",
    );
    expect(hookSource).toContain("if (!enabled || !thirdPartyEnabled || !ip) return undefined;");
    // 开关中途关掉要 abort 在途扫描、重开后重扫：依赖里必须有它。
    // R5-17：合并后 effect 依赖含 forceEnabled（927 的折叠复位/首击重扫）与 attempt。
    expect(hookSource).toContain("}, [ip, enabled, attempt, forceEnabled, thirdPartyEnabled]);");
  });

  it("开关状态 hook 与 937 同名同事件：跨标签页/抽屉改动同步", () => {
    expect(hookSource).toContain(
      'export const IP_PROFILE_CONSENT_EVENT = "komaritheme:ip-profile-consent-changed";',
    );
    expect(hookSource).toContain("export function useIpProfileThirdPartyEnabled()");
    expect(hookSource).toContain("readIpProfileThirdPartyEnabled()");
    expect(hookSource).toContain("writeIpProfileThirdPartyEnabled(next)");
  });

  it("SegmentGrid 接 prop：开关关时不把 requested 传给 hook，有缓存仍显示", () => {
    expect(gridSource).toContain("thirdPartyEnabled = true,");
    // B7：合并后 SegmentGrid 以 3 参调用（两参折叠会使 hook 内第 3 参恒为默认 true、开关门控失效）。
    expect(gridSource).toContain("useSegmentGrid(ip, requested, thirdPartyEnabled)");
    expect(gridSource).toContain("const visible = (requested && thirdPartyEnabled) || hasCache;");
    expect(gridSource).toContain("第三方查询已关闭，C 段反查不可用。");
  });

  it("IpProfileSheet 的 SegmentCard 读开关并传给 SegmentGrid：RIPE 与网格都按开关门控", () => {
    expect(sheetSource).toContain("useIpProfileThirdPartyEnabled");
    expect(sheetSource).toContain("const thirdParty = useIpProfileThirdPartyEnabled();");
    // B1(b)：useIpSegment 按开关门控（937 同形态），IPv6 打开画像不再无条件发 RIPE 请求。
    expect(sheetSource).toContain(
      "const segment = useIpSegment(profile.ip, profile.asn, requested && thirdParty.enabled);",
    );
    expect(sheetSource).toContain("thirdPartyEnabled={thirdParty.enabled}");
    // B1(b)：外层 onClickCapture div 已拆掉，改走 onExpand（937 同结构）：点“不可用”提示
    // 不再触发 setRequested(true)，只有“查看 C 段画像”/“重新检测”才通知外层。
    expect(sheetSource).toContain("onExpand={() => setRequested(true)}");
    expect(sheetSource).not.toContain("onClickCapture");
  });
});

describe("B1 风险表 effect 与重试按开关门控（934 侧）", () => {
  it("风险表 effect 守卫含 thirdPartyEnabled，依赖里有它（937 同形态）", () => {
    expect(gridSource).toContain("if (!visible || !thirdPartyEnabled) return undefined;");
    expect(gridSource).toContain("}, [visible, thirdPartyEnabled, riskAttempt]);");
  });

  it("retryAll 与“重试风险名单”在开关关时不 bump、不重拉", () => {
    const retryAllAt = gridSource.indexOf("const retryAll = () => {");
    expect(retryAllAt).toBeGreaterThan(-1);
    const retryAllBlock = gridSource.slice(retryAllAt, retryAllAt + 600);
    expect(retryAllBlock).toContain("if (!thirdPartyEnabled) return;");
    expect(retryAllBlock).toContain("onExpand?.();");
    expect(retryAllBlock).toContain("setRiskAttempt((value) => value + 1);");
    // “重试风险名单”按钮：从按钮独有的类名定位，关态下 onClick 直接返回、不 bump。
    const riskRetryAt = gridSource.indexOf("ip-seg-risk-retry");
    expect(riskRetryAt).toBeGreaterThan(-1);
    const riskRetryBlock = gridSource.slice(riskRetryAt, riskRetryAt + 800);
    expect(riskRetryBlock).toContain("if (!thirdPartyEnabled) return;");
    expect(riskRetryBlock).toContain("setRiskAttempt((value) => value + 1);");
  });

  it("风险表逐维度渐进加载形态保留：riskReady、onProgress 回调、AbortSignal、riskAttempt", () => {
    expect(gridSource).toContain("riskReady");
    expect(gridSource).toContain("loadRiskLists(controller.signal, (kind, data) => {");
    expect(gridSource).toContain("new AbortController()");
    expect(gridSource).toContain("riskAttempt");
    expect(gridSource).toContain("重试风险名单");
  });
});

describe("B3 部分缓存（持有失败格）在开关关时仍显示缓存", () => {
  it("hasCache 按缓存存在判定，不按 done：readSegmentGrid(ip) != null", () => {
    expect(gridSource).toContain("const hasCache = readSegmentGrid(ip) != null;");
    // 合并后 import 还带 SEGMENT_GRID_REFRESH_EVENT（927 的刷新事件接线）。
    expect(gridSource).toContain("readSegmentGrid, SEGMENT_GRID_REFRESH_EVENT, useSegmentGrid");
    // 旧判定只看 done：缓存含失败格时 done=false，开关关就错显示“不可用”。
    expect(gridSource).not.toContain("grid.done && grid.results.length === 256");
    // 有缓存仍显示（visible 的 hasCache 分支不变），没缓存才显示不可用提示。
    expect(gridSource).toContain("const visible = (requested && thirdPartyEnabled) || hasCache;");
    expect(gridSource).toContain("第三方查询已关闭，C 段反查不可用。");
  });
});

describe("B4 取消后不写缓存（取消/清理 abort 区分）", () => {
  it("finish 写缓存有 abort 守卫：取消后不写缓存", () => {
    expect(hookSource).toContain(
      "if (!controller.signal.aborted && !result?.timedOut && shouldCacheSegmentGrid(collected)) {",
    );
  });

  it("cancelledRef 区分用户取消与 effect 清理 abort", () => {
    // effect 启动时复位：清理（卸载/换段/重试）触发的 abort 不走取消分支。
    expect(hookSource).toContain("cancelledRef.current = false;");
    // finish 遇 abort 时只在“非用户取消”时直接返回，别动新一轮的状态。
    expect(hookSource).toContain("if (controller.signal.aborted && !cancelledRef.current) return;");
    // cancel：先置取消标记再 abort，最后回到可重试状态（done=true 显示重试按钮）。
    const cancelAt = hookSource.indexOf("const cancel = useCallback(() => {");
    expect(cancelAt).toBeGreaterThan(-1);
    const cancelBlock = hookSource.slice(cancelAt, cancelAt + 300);
    const markAt = cancelBlock.indexOf("cancelledRef.current = true;");
    const abortAt = cancelBlock.indexOf("controllerRef.current?.abort();");
    const doneAt = cancelBlock.indexOf("setDone(true);");
    expect(markAt).toBeGreaterThan(-1);
    expect(abortAt).toBeGreaterThan(markAt);
    expect(doneAt).toBeGreaterThan(abortAt);
  });
});

describe("B1 IPv4 有缓存时 RIPE 宣告数自动触发（934 侧）", () => {
  it("SegmentCard：有缓存且开关开时自动置 requested，不依赖“查看”按钮", () => {
    expect(sheetSource).toContain(
      "readSegmentGrid, useIpProfile, useIpProfileThirdPartyEnabled, useIpSegment",
    );
    expect(sheetSource).toContain("const hasGridCache = readSegmentGrid(profile.ip) != null;");
    expect(sheetSource).toContain(
      "if (isV4 && hasGridCache && thirdParty.enabled) setRequested(true);",
    );
    // 仍按开关门控：开关关时不发 RIPE 请求（requested 已置 true 也不发）。
    expect(sheetSource).toContain(
      "const segment = useIpSegment(profile.ip, profile.asn, requested && thirdParty.enabled);",
    );
    // “查看”按钮与 retryAll 的 onExpand 调用点保留：无缓存时仍靠点开触发。
    expect(sheetSource).toContain("onExpand={() => setRequested(true)}");
  });
});

describe("B5 开关关 + 部分缓存时顶栏不显示未运行扫描的进度与取消（934 侧）", () => {
  it("!done 分支按开关分流：开时显示进度与取消，关时只显示“已暂停”", () => {
    const headAt = gridSource.indexOf("{!grid.done ? (");
    expect(headAt).toBeGreaterThan(-1);
    const headBlock = gridSource.slice(headAt, headAt + 1400);
    // 进度与取消只在开态分支里：关态分支只有“已暂停”文案。
    expect(headBlock).toContain("thirdPartyEnabled ? (");
    expect(headBlock).toContain("已暂停");
    expect(headBlock).toContain("{progress.done} / {progress.total}");
    expect(headBlock).toContain('aria-label="取消扫描"');
  });

  it("“重新检测”按钮在开关关时置灰（disabled），retryAll 守卫本身未动", () => {
    const retryAt = gridSource.indexOf('aria-label="重新检测"');
    expect(retryAt).toBeGreaterThan(-1);
    const buttonBlock = gridSource.slice(Math.max(0, retryAt - 500), retryAt + 100);
    expect(buttonBlock).toContain("disabled={!thirdPartyEnabled}");
    const retryAllAt = gridSource.indexOf("const retryAll = () => {");
    expect(gridSource.slice(retryAllAt, retryAllAt + 600)).toContain(
      "if (!thirdPartyEnabled) return;",
    );
  });

  it("“重试风险名单”按钮在开关关时置灰（disabled），与“重新检测”同款", () => {
    // B3（r7）：r6 B5 只置灰了“重新检测”，漏了同一顶栏 done 分支里的“重试风险名单”——
    // 关态下两者并排，一个置灰、一个可点，点击后 onClick 开头即返回、静默空操作。
    const riskRetryAt = gridSource.indexOf("ip-seg-risk-retry");
    expect(riskRetryAt).toBeGreaterThan(-1);
    // 窗口只覆盖本按钮自身（</button> 在相对偏移 512 处）：+800 会溢出到下一个
    // “重新检测”按钮（其 aria-label 在 725 处），其 disabled 会让断言在未修复基线
    // 上也成立（fail-open）。+500 含全部 3 条子句且不含邻按钮。
    const buttonBlock = gridSource.slice(riskRetryAt, riskRetryAt + 500);
    expect(buttonBlock).toContain("disabled={!thirdPartyEnabled}");
    // onClick 开头的关态守卫保留：disabled 是外观层，守卫是行为层，两层都要有。
    expect(buttonBlock).toContain("if (!thirdPartyEnabled) return;");
    expect(buttonBlock).toContain("setRiskAttempt((value) => value + 1);");
  });
});

describe("B6 返回形态含 cancel，取消按钮链路完整（934 侧核对）", () => {
  it("useSegmentGrid 返回 { results, done, retry, cancel, progress, lastScanAt, lastUpdate }", () => {
    // 合并后返回是 927 B6 形态：retry 字段挂 rescan（带 force 参数的首击重扫），
    // 934 的 bump-only retry 另存为内部 retry、由订阅 effect 调用。
    // 1.8.950 加了重扫反馈三项：进度（x/256）、上次检测时间、本次变化格数。
    expect(hookSource).toContain("return { results, done, retry: rescan, cancel, progress, lastScanAt, lastUpdate };");
    expect(hookSource).toContain("const cancel = useCallback(() => {");
    expect(hookSource).toContain("controllerRef.current?.abort();");
  });

  it("取消扫描按钮调 grid.cancel()，只在扫描中（!done）出现", () => {
    expect(gridSource).toContain("onClick={() => grid.cancel()}");
    expect(gridSource).toContain('aria-label="取消扫描"');
    const buttonAt = gridSource.indexOf('aria-label="取消扫描"');
    expect(buttonAt).toBeGreaterThan(-1);
    // 按钮在 !grid.done 分支里：扫完不显示，扫描中才可取消。
    const headAt = gridSource.lastIndexOf("{!grid.done ?", buttonAt);
    expect(headAt).toBeGreaterThan(-1);
    expect(headAt).toBeLessThan(buttonAt);
  });
});
