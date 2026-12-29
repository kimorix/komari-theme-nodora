import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// index.html 首帧内联脚本必须与 appearanceStorage.readStoredAppearance 同口径:
// 先读 komaritheme: 新键,新键缺失时才读旧裸键迁移一次;旧裸键不再被写入。
const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const bootstrapMatch = /<script>\s*([\s\S]*?)<\/script>/.exec(html);
const bootstrapSource = bootstrapMatch?.[1] ?? "";

function runBootstrap(initial: Record<string, string>, prefersDark = false) {
  const store = new Map(Object.entries(initial));
  const writes: string[] = [];
  const localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key);
      store.set(key, String(value));
    },
    removeItem: (key: string) => {
      store.delete(key);
    },
  };
  const documentElement = {
    dataset: {} as Record<string, string>,
    style: {
      colorScheme: "",
      setProperty() {},
      removeProperty() {},
    },
    classList: { add() {}, remove() {} },
  };
  const document = { documentElement, querySelector: () => null };
  const window = { matchMedia: () => ({ matches: prefersDark }) };
  new Function("localStorage", "document", "window", bootstrapSource)(
    localStorage,
    document,
    window,
  );
  return { resolved: documentElement.dataset.appearance, store, writes };
}

describe("index.html first-paint appearance bootstrap (F001)", () => {
  it("finds the inline bootstrap script", () => {
    expect(bootstrapSource).toContain("komaritheme:appearance");
  });

  it("keeps the user's namespaced choice when a stale legacy key exists", () => {
    const { resolved, store } = runBootstrap({
      appearance: JSON.stringify("dark"),
      "komaritheme:appearance": JSON.stringify("light"),
    });
    expect(resolved).toBe("light");
    expect(store.get("komaritheme:appearance")).toBe(JSON.stringify("light"));
  });

  it("migrates the legacy key once when the namespaced key is missing", () => {
    const { resolved, store } = runBootstrap({
      appearance: JSON.stringify("dark"),
    });
    expect(resolved).toBe("dark");
    expect(store.get("komaritheme:appearance")).toBe(JSON.stringify("dark"));
  });

  it("never writes the legacy bare keys", () => {
    const { writes } = runBootstrap({
      appearance: "dark",
    });
    expect(writes).not.toContain("appearance");
  });

  it("没有手动选过时首帧就是深色，不跟随系统，也不受旧的默认值影响", () => {
    expect(runBootstrap({}, false).resolved).toBe("dark");
    expect(
      runBootstrap({ "komaritheme:appearance_default": JSON.stringify("light") }).resolved,
    ).toBe("dark");
  });

  it("手动选了跟随系统时按系统外观显示", () => {
    const stored = { "komaritheme:appearance": JSON.stringify("system") };
    expect(runBootstrap(stored, true).resolved).toBe("dark");
    expect(runBootstrap(stored, false).resolved).toBe("light");
  });
});
