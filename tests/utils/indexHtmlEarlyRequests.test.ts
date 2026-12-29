import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";

const html = readFileSync(new URL("../../index.html", import.meta.url), "utf8");
const source =
  [...html.matchAll(/<script>\s*([\s\S]*?)<\/script>/g)]
    .map((match) => match[1] ?? "")
    .find((script) => script.includes("__nodoraEarly")) ?? "";

function run(pathname: string, search = "") {
  const window: { location: object; __nodoraEarly?: Record<string, unknown> } = {
    location: { pathname, search },
  };
  const fetch = vi.fn(async () => new Response("{}"));
  new Function("window", "fetch", source)(window, fetch);
  return { keys: Object.keys(window.__nodoraEarly ?? {}), fetch };
}

describe("index.html 早发首屏请求", () => {
  it("并行发出配置、登录态、节点列表与实时状态", () => {
    const { keys, fetch } = run("/");
    // 键必须与 apiGet 的路径、rpcCall 的方法名一致，否则接管不到、变成重复请求。
    expect(keys).toEqual([
      "/api/public",
      "/api/me",
      "common:getNodes",
      "common:getNodesLatestStatus",
    ]);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it.each([
    ["/admin", ""],
    ["/admin/login", ""],
    ["/", "?mock=1"],
  ])("%s%s 不早发", (pathname, search) => {
    expect(run(pathname, search).fetch).not.toHaveBeenCalled();
  });
});
