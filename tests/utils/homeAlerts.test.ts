import { describe, expect, it } from "vitest";
import { buildHomeAlerts, type HomeAlertNode } from "@/utils/homeAlerts";
import { EMPTY_RENEWAL_REMINDER_PREFERENCES } from "@/utils/renewalReminder";

const GIB = 1024 ** 3;
const NOW = Date.parse("2026-11-05T08:00:00Z");

function node(partial: Partial<HomeAlertNode> & { uuid: string }): HomeAlertNode {
  return {
    name: partial.uuid,
    online: true,
    trafficUp: 0,
    trafficDown: 0,
    trafficLimit: 0,
    trafficLimitType: "sum",
    ...partial,
  };
}

describe("home alerts", () => {
  it("returns nothing when everything is fine", () => {
    expect(
      buildHomeAlerts({
        nodes: [node({ uuid: "a", trafficLimit: 100 * GIB, trafficUp: 10 * GIB })],
        renewalNodes: [],
        renewalPreferences: EMPTY_RENEWAL_REMINDER_PREFERENCES,
        now: NOW,
      }),
    ).toEqual([]);
  });

  it("collects offline, near-limit and over-limit traffic, critical first", () => {
    const items = buildHomeAlerts({
      nodes: [
        node({ uuid: "near", trafficLimit: 100 * GIB, trafficUp: 60 * GIB, trafficDown: 32 * GIB }),
        node({ uuid: "down", online: false }),
        node({ uuid: "over", trafficLimit: 10 * GIB, trafficDown: 12 * GIB }),
        node({ uuid: "unknown", online: null }),
      ],
      renewalNodes: [],
      renewalPreferences: EMPTY_RENEWAL_REMINDER_PREFERENCES,
      now: NOW,
    });
    expect(items.map((item) => item.key)).toEqual(["offline:down", "traffic:over", "traffic:near"]);
    expect(items[1].detail).toContain("已超额");
    expect(items[2].detail).toContain("92%");
    expect(items[2].tone).toBe("warning");
  });

  it("includes expiring nodes but skips auto-renewing and dismissed ones", () => {
    const base = {
      weight: 0,
      price: 10,
      currency: "$",
      billing_cycle: "month",
      online: true,
    };
    const soon = new Date(NOW + 2 * 86_400_000).toISOString();
    const renewalNodes = [
      { ...base, uuid: "x", name: "X", auto_renewal: false, expired_at: soon },
      { ...base, uuid: "y", name: "Y", auto_renewal: true, expired_at: new Date(NOW + 5 * 86_400_000).toISOString() },
      { ...base, uuid: "z", name: "Z", auto_renewal: false, expired_at: soon },
    ];
    const all = buildHomeAlerts({
      nodes: [],
      renewalNodes,
      renewalPreferences: EMPTY_RENEWAL_REMINDER_PREFERENCES,
      now: NOW,
    });
    expect(all.map((item) => item.uuid)).toEqual(["x", "z"]);
    const zKey = all.find((item) => item.uuid === "z")!.key.replace(/^expiry:/, "");
    const filtered = buildHomeAlerts({
      nodes: [],
      renewalNodes,
      renewalPreferences: { dismissedCycles: [zKey], snoozedUntil: {} },
      now: NOW,
    });
    expect(filtered.map((item) => item.uuid)).toEqual(["x"]);
  });
});
