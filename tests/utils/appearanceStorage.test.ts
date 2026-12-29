import { describe, expect, it } from "vitest";
import {
  APPEARANCE_STORAGE_KEY,
  LEGACY_APPEARANCE_STORAGE_KEY,
  persistAppearance,
  readStoredAppearance,
} from "@/utils/appearanceStorage";

function fakeStorage(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

describe("appearance storage namespaced keys (F057)", () => {
  it("reads the new namespaced key first", () => {
    const storage = fakeStorage({
      [APPEARANCE_STORAGE_KEY]: JSON.stringify("dark"),
      [LEGACY_APPEARANCE_STORAGE_KEY]: JSON.stringify("light"),
    });
    expect(readStoredAppearance(storage)).toEqual({
      appearance: "dark",
      hasExplicitPreference: true,
      migratedFromLegacy: false,
    });
  });

  it("migrates a legacy bare key to the new key on read", () => {
    const storage = fakeStorage({
      [LEGACY_APPEARANCE_STORAGE_KEY]: JSON.stringify("light"),
    });
    expect(readStoredAppearance(storage)).toEqual({
      appearance: "light",
      hasExplicitPreference: true,
      migratedFromLegacy: true,
    });
    // 写回了新键,旧键保留供旧版回退读取。
    expect(storage.store.get(APPEARANCE_STORAGE_KEY)).toBe(JSON.stringify("light"));
    expect(storage.store.get(LEGACY_APPEARANCE_STORAGE_KEY)).toBe(
      JSON.stringify("light"),
    );
    // 迁移后再次读取走新键,不再标记为迁移。
    expect(readStoredAppearance(storage).migratedFromLegacy).toBe(false);
  });

  it("accepts a bare (non-JSON) legacy value", () => {
    const storage = fakeStorage({ [LEGACY_APPEARANCE_STORAGE_KEY]: "dark" });
    expect(readStoredAppearance(storage).appearance).toBe("dark");
    expect(storage.store.get(APPEARANCE_STORAGE_KEY)).toBe(JSON.stringify("dark"));
  });

  it("没有手动选过外观时默认深色", () => {
    expect(readStoredAppearance(fakeStorage())).toEqual({
      appearance: "dark",
      hasExplicitPreference: false,
      migratedFromLegacy: false,
    });
  });

  it("ignores invalid stored values", () => {
    const storage = fakeStorage({
      [APPEARANCE_STORAGE_KEY]: JSON.stringify("blue"),
      [LEGACY_APPEARANCE_STORAGE_KEY]: "not-an-appearance",
    });
    expect(readStoredAppearance(storage).appearance).toBe("dark");
  });

  it("writes only the new namespaced keys", () => {
    const storage = fakeStorage();
    persistAppearance(storage, "dark");
    expect(storage.store.get(APPEARANCE_STORAGE_KEY)).toBe(JSON.stringify("dark"));
    expect(storage.store.has(LEGACY_APPEARANCE_STORAGE_KEY)).toBe(false);
  });
});
