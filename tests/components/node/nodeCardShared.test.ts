import { describe, expect, it } from "vitest";
import type { PingOverviewBucket } from "@/types/komari";
import {
  expireBadgeLabel,
  formatPercentValue,
  healthBarInteractionModel,
  healthBarSlotModel,
} from "@/components/node/nodeCardShared";

function bucket(value: number | null, loss: number | null = 0): PingOverviewBucket {
  return {
    index: 0,
    value,
    loss,
    total: value == null ? 0 : 1,
    lost: 0,
    startAt: null,
    endAt: null,
  };
}

describe("healthBarSlotModel", () => {
  it("keeps every valid latency bucket at one height while color carries severity", () => {
    const values = [0, 20, 55, 88.5, 151, 400];
    const slots = values.map((value) => healthBarSlotModel(bucket(value), "latency"));

    expect(slots.every((slot) => slot.active)).toBe(true);
    expect(new Set(slots.map((slot) => slot.heightFraction))).toEqual(new Set([0.84]));
    expect(slots.map((slot) => slot.color)).toEqual([
      "var(--latency-excellent)",
      "var(--latency-excellent)",
      "var(--latency-excellent)",
      "var(--latency-good)",
      "var(--latency-moderate)",
      "var(--latency-critical)",
    ]);
  });

  it("renders missing latency as a short neutral gap", () => {
    expect(healthBarSlotModel(bucket(null, null), "latency")).toMatchObject({
      active: false,
      heightFraction: 0.25,
      color: "var(--progress-bg)",
    });
  });

  it("keeps loss buckets on the same fixed-height visual language", () => {
    expect(healthBarSlotModel(bucket(20), "latency")).toMatchObject({
      active: true,
      heightFraction: 0.84,
      alpha: 0.94,
    });
    expect(healthBarSlotModel(bucket(20, 12.5), "loss")).toMatchObject({
      active: true,
      heightFraction: 0.84,
      alpha: 0.94,
    });
  });

  it("uses the shared hover lift and sibling fade for canvas renderers", () => {
    const slot = healthBarSlotModel(bucket(55), "latency");

    expect(healthBarInteractionModel(slot, true, 1)).toMatchObject({
      heightFraction: 1,
      alpha: 1,
    });
    expect(healthBarInteractionModel(slot, false, 1).alpha).toBeCloseTo(slot.alpha * 0.54);
    expect(healthBarInteractionModel(slot, true, 0)).toMatchObject({
      heightFraction: slot.heightFraction,
      alpha: slot.alpha,
    });
  });
});

describe("formatPercentValue", () => {
  it("uses one decimal below 10 and rounds at or above 10", () => {
    expect(formatPercentValue(0.01)).toBe("0");
    expect(formatPercentValue(9.56)).toBe("9.6");
    expect(formatPercentValue(10)).toBe("10");
    expect(formatPercentValue(36.4)).toBe("36");
  });
  it("treats non-finite and non-positive values as 0", () => {
    expect(formatPercentValue(Number.NaN)).toBe("0");
    expect(formatPercentValue(-3)).toBe("0");
  });
});

describe("expireBadgeLabel", () => {
  it("shows only within 30 days, today, or expired", () => {
    expect(expireBadgeLabel({ value: "31", unit: "天" })).toBeNull();
    expect(expireBadgeLabel({ value: "30", unit: "天" })).toBe("30天后到期");
    expect(expireBadgeLabel({ value: "3", unit: "天" })).toBe("3天后到期");
    expect(expireBadgeLabel({ value: "今日", unit: "" })).toBe("今日到期");
    expect(expireBadgeLabel({ value: "已过期", unit: "" })).toBe("已过期");
    expect(expireBadgeLabel({ value: "长期", unit: "" })).toBeNull();
    expect(expireBadgeLabel({ value: "—", unit: "" })).toBeNull();
  });
});
