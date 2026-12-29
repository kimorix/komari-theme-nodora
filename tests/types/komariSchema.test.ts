import { describe, expect, it } from "vitest";
import { AdminClientSchema, NodeInfoSchema, PingRecordSchema } from "@/types/komari";

describe("Komari schemas", () => {
  it("exposes transformed node fields through the schema output", () => {
    const node = NodeInfoSchema.parse({ uuid: "node-a", group: null, region: null });
    expect(node.group).toBe("");
    expect(node.region).toBe("");
  });

  it("keeps aggregate Ping fields explicit", () => {
    const record = PingRecordSchema.parse({
      task_id: 7,
      time: "2026-07-15T04:00:00Z",
      value: 35,
      count: 3,
      loss: null,
    });
    expect(record).toMatchObject({ count: 3, loss: null });
  });
});

describe("AdminClientSchema", () => {
  it("coerces group/region the same way as NodeInfoSchema", () => {
    for (const raw of [null, undefined, "", "HK", 7, 0]) {
      const admin = AdminClientSchema.parse({ uuid: "a", group: raw, region: raw });
      const node = NodeInfoSchema.parse({ uuid: "a", group: raw, region: raw });
      expect(admin.group).toBe(node.group);
      expect(admin.region).toBe(node.region);
    }
    expect(AdminClientSchema.parse({ uuid: "a", group: 7, region: null })).toMatchObject({
      group: "7",
      region: "",
      name: "",
      weight: 0,
    });
  });

  it("rejects non-string/number group values", () => {
    expect(AdminClientSchema.safeParse({ uuid: "a", group: { x: 1 } }).success).toBe(false);
    expect(AdminClientSchema.safeParse({ uuid: "a", region: true }).success).toBe(false);
  });
});
