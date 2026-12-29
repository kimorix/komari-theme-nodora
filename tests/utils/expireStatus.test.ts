import { describe, expect, it } from "vitest";
import { getExpireTextColor } from "@/utils/expireStatus";

const DAY_MS = 86_400_000;
const NOW = Date.UTC(2026, 10, 8, 0, 0, 0);

function inDays(days: number) {
  // 加半天,避免 Math.floor 落在边界的另一侧。
  return new Date(NOW + days * DAY_MS + DAY_MS / 2).toISOString();
}

describe("getExpireTextColor", () => {
  it("uses the tertiary text colour when there is no real expiry", () => {
    expect(getExpireTextColor(null, NOW)).toBe("var(--text-tertiary)");
    expect(getExpireTextColor(undefined, NOW)).toBe("var(--text-tertiary)");
    expect(getExpireTextColor("", NOW)).toBe("var(--text-tertiary)");
  });

  it("treats long-term (100+ years) expiry as ok ink", () => {
    expect(getExpireTextColor(inDays(40_000), NOW)).toBe("var(--ink-ok)");
  });

  it("is critical ink once expired and through the last week", () => {
    expect(getExpireTextColor(inDays(-3), NOW)).toBe("var(--ink-crit)");
    expect(getExpireTextColor(inDays(0), NOW)).toBe("var(--ink-crit)");
    expect(getExpireTextColor(inDays(7), NOW)).toBe("var(--ink-crit)");
  });

  it("is warning ink between 8 and 30 days", () => {
    expect(getExpireTextColor(inDays(8), NOW)).toBe("var(--ink-warn)");
    expect(getExpireTextColor(inDays(30), NOW)).toBe("var(--ink-warn)");
  });

  it("falls back to secondary text beyond 30 days", () => {
    expect(getExpireTextColor(inDays(31), NOW)).toBe("var(--text-secondary)");
    expect(getExpireTextColor(inDays(3_000), NOW)).toBe("var(--text-secondary)");
  });

  it("never returns a graphic heat colour as text", () => {
    for (const days of [-1, 0, 3, 15, 60, 400]) {
      expect(getExpireTextColor(inDays(days), NOW)).toMatch(/^var\(--(ink|text)-/);
    }
  });
});
