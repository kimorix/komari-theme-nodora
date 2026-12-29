import { describe, expect, it } from "vitest";
import {
  buildOfflineDisplay,
  formatLastSeen,
  formatOfflineDuration,
  formatOfflineDurationShort,
  resolveLastSeenAt,
} from "@/utils/offlineStatus";

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("formatOfflineDuration", () => {
  it("shows 刚刚离线 under one minute, including negative or invalid input", () => {
    expect(formatOfflineDuration(0)).toBe("刚刚离线");
    expect(formatOfflineDuration(59_999)).toBe("刚刚离线");
    expect(formatOfflineDuration(-5 * MIN)).toBe("刚刚离线");
    expect(formatOfflineDuration(Number.NaN)).toBe("刚刚离线");
  });

  it("shows minutes under one hour", () => {
    expect(formatOfflineDuration(MIN)).toBe("离线 1 分");
    expect(formatOfflineDuration(59 * MIN + 59_000)).toBe("离线 59 分");
  });

  it("shows hours and minutes under one day, dropping zero minutes", () => {
    expect(formatOfflineDuration(3 * HOUR + 12 * MIN + 30_000)).toBe("离线 3 小时 12 分");
    expect(formatOfflineDuration(HOUR)).toBe("离线 1 小时");
    expect(formatOfflineDuration(23 * HOUR + 59 * MIN)).toBe("离线 23 小时 59 分");
  });

  it("shows days and hours from one day on, dropping zero hours", () => {
    expect(formatOfflineDuration(DAY)).toBe("离线 1 天");
    expect(formatOfflineDuration(2 * DAY + 4 * HOUR + 30 * MIN)).toBe("离线 2 天 4 小时");
    expect(formatOfflineDuration(40 * DAY)).toBe("离线 40 天");
  });
});

describe("formatOfflineDurationShort", () => {
  it("uses compact units", () => {
    expect(formatOfflineDurationShort(10_000)).toBe("刚刚");
    expect(formatOfflineDurationShort(12 * MIN)).toBe("12m");
    expect(formatOfflineDurationShort(3 * HOUR + 12 * MIN)).toBe("3h12m");
    expect(formatOfflineDurationShort(5 * HOUR)).toBe("5h");
    expect(formatOfflineDurationShort(2 * DAY + 4 * HOUR)).toBe("2d4h");
    expect(formatOfflineDurationShort(3 * DAY)).toBe("3d");
  });
});

describe("formatLastSeen", () => {
  it("shows only the clock on the same day", () => {
    const now = new Date(2026, 10, 3, 16, 14).getTime();
    expect(formatLastSeen(new Date(2026, 10, 3, 13, 2).getTime(), now)).toBe("13:02");
  });

  it("adds the date across days and the year across years", () => {
    const now = new Date(2026, 10, 3, 1, 0).getTime();
    expect(formatLastSeen(new Date(2026, 10, 2, 23, 5).getTime(), now)).toBe("11-02 23:05");
    const newYear = new Date(2027, 0, 1, 9, 0).getTime();
    expect(formatLastSeen(new Date(2026, 11, 31, 22, 40).getTime(), newYear)).toBe(
      "2026-12-31 22:40",
    );
  });
});

describe("buildOfflineDisplay", () => {
  it("falls back to a plain 离线 when the last report time is unknown", () => {
    expect(resolveLastSeenAt(0)).toBeNull();
    expect(resolveLastSeenAt(undefined)).toBeNull();
    const display = buildOfflineDisplay(null, Date.now());
    expect(display).toMatchObject({ known: false, badge: "离线", compactBadge: "离线", lastSeenLabel: null });
  });

  it("builds badge, compact badge and last seen label", () => {
    const now = new Date(2026, 10, 3, 16, 14).getTime();
    const lastSeen = now - (3 * HOUR + 12 * MIN);
    const display = buildOfflineDisplay(lastSeen, now);
    expect(display.badge).toBe("离线 3 小时 12 分");
    expect(display.compactBadge).toBe("离线 3h12m");
    expect(display.lastSeenLabel).toBe("13:02");
    expect(display.title).toBe("离线 3 小时 12 分 · 最后上报 13:02");
    expect(buildOfflineDisplay(now - 5_000, now).compactBadge).toBe("刚刚离线");
  });
});
