import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fetchPreferringEarly, hasEarlyRequest } from "@/utils/earlyRequests";

const KEY = "/api/public";

function stubEarly(response: Promise<Response>, sentAt = performance.now()) {
  const abort = vi.fn();
  vi.stubGlobal("window", { __nodoraEarly: { [KEY]: { response, sentAt, abort } } });
  return abort;
}

describe("fetchPreferringEarly", () => {
  const network = vi.fn(async () => new Response("network"));

  beforeEach(() => {
    network.mockClear();
    vi.stubGlobal("fetch", network);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("接管早发的响应，且只能取一次", async () => {
    stubEarly(Promise.resolve(new Response("early")));
    expect(hasEarlyRequest(KEY)).toBe(true);
    expect(await (await fetchPreferringEarly(KEY, KEY, {})).text()).toBe("early");
    expect(hasEarlyRequest(KEY)).toBe(false);
    expect(await (await fetchPreferringEarly(KEY, KEY, {})).text()).toBe("network");
    expect(network).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["请求失败", () => Promise.reject(new TypeError("offline"))],
    ["返回 401", () => Promise.resolve(new Response("", { status: 401 }))],
  ])("早发%s时照常请求", async (_name, makeResponse) => {
    stubEarly(makeResponse());
    expect(await (await fetchPreferringEarly(KEY, KEY, {})).text()).toBe("network");
  });

  it("过期的早发响应作废", async () => {
    const abort = stubEarly(Promise.resolve(new Response("early")), performance.now() - 60_000);
    expect(await (await fetchPreferringEarly(KEY, KEY, {})).text()).toBe("network");
    expect(abort).toHaveBeenCalledTimes(1);
  });

  it("调用方取消时一并取消早发请求", async () => {
    const abort = stubEarly(new Promise(() => undefined));
    const controller = new AbortController();
    void fetchPreferringEarly(KEY, KEY, { signal: controller.signal });
    controller.abort();
    expect(abort).toHaveBeenCalledTimes(1);
  });
});
