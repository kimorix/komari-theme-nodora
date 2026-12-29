import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const gridSource = readFileSync(
  new URL("../../src/components/instance/SegmentGrid.tsx", import.meta.url),
  "utf8",
);
const hookSource = readFileSync(new URL("../../src/hooks/useIpProfile.ts", import.meta.url), "utf8");

/** B2（R3b-02）：937 的“重新检测”与 934 的 retryAll 同款关态守卫。 */
describe("B2 “重新检测”关态守卫（937 侧，与 934 retryAll 同款）", () => {
  it("开关关 + 部分缓存时点“重新检测”不删缓存：守卫在一切副作用之前", () => {
    // 合成形态：按钮走 934 的 retryAll（非 937 的内联 onClick），断言改指 retryAll 定义处（R5-30 同款重锚）；
    // 守卫仍须在 setSheetHost / onExpand / grid.retry(true) 之前：关态下点按钮什么都不做。
    const retryAllAt = gridSource.indexOf("const retryAll = () => {");
    expect(retryAllAt).toBeGreaterThan(-1);
    const block = gridSource.slice(retryAllAt, retryAllAt + 800);
    const guardAt = block.indexOf("if (!thirdPartyEnabled) return;");
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(block.indexOf("setSheetHost(null);"));
    expect(guardAt).toBeLessThan(block.indexOf("onExpand?.();"));
    expect(guardAt).toBeLessThan(block.indexOf("grid.retry(true);"));
  });

  it("分工说明：hook 的 retry 不删缓存（F007 合成形态），守卫在 retryAll/按钮层", () => {
    // 937 的 retry 无条件删缓存（`removeItem(segmentGridCacheKey(ip))`）在合成时已被 934 形态取代：
    // retry 不先删缓存（F007 的 bug 模式就是 retry 先删缓存），旧缓存保留到新扫描成功写回；
    // 删缓存只发生在扫描成功写回时，关态重扫由按钮层 retryAll 的守卫拦住。
    expect(hookSource).not.toContain("window.localStorage.removeItem(segmentGridCacheKey(ip));");
    const retryAllAt = gridSource.indexOf("const retryAll = () => {");
    expect(retryAllAt).toBeGreaterThan(-1);
    const retryAllBlock = gridSource.slice(retryAllAt, retryAllAt + 600);
    expect(retryAllBlock).toContain("if (!thirdPartyEnabled) return;");
  });
});
