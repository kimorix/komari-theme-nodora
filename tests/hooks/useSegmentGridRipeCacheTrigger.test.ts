import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sheetSource = readFileSync(
  new URL("../../src/components/instance/IpProfileSheet.tsx", import.meta.url),
  "utf8",
);

/** B1（r7）：937 的 SegmentCard 补 934 同款 hasGridCache effect，IPv4 有缓存时 RIPE 自动触发。 */
describe("B1 IPv4 有缓存时 RIPE 宣告数自动触发（937 侧，与 934 同款）", () => {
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
