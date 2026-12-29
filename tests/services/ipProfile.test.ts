import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchIpProfile, lookupPtr, scanSegmentGrid } from "@/services/ipProfile";

// 928（parseDohPtr 返回码区分）与 943（429 退避 + 扫描总超时）两份测试拼进一个文件
// （S5-08-10：两分支新建了同一文件，合并时拼内容；本文件在两个分支上保持一致）。
// 扫描用例：928×934 合并取 934 的 4 参版签名
// （rawIp, onResult, signal?, options?: ScanSegmentGridOptions）=> Promise<{ timedOut: boolean }>，
// 934 的两项无门控用例直接跑；927 的门控版重复用例已删（同断言），
// 合并树上扫描用例 0 跳过（见 qa-process/step2-r6-w3.md 门控激活记录）。


function dohResponse(status: number, ptr?: string) {
  const payload =
    ptr != null
      ? { Status: status, Answer: [{ name: "x.in-addr.arpa", type: 12, TTL: 3600, data: `${ptr}.` }] }
      : { Status: status };
  return vi.fn(async () => new Response(JSON.stringify(payload)));
}

describe("lookupPtr", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("SERVFAIL / REFUSED 返回查询失败，不当成无 PTR", async () => {
    for (const status of [2, 5]) {
      vi.stubGlobal("fetch", dohResponse(status));
      await expect(lookupPtr("203.0.113.37")).resolves.toEqual({ ok: false, ptr: null });
    }
  });

  it("NXDOMAIN 是确实无记录，NOERROR 有答案取 PTR", async () => {
    vi.stubGlobal("fetch", dohResponse(3));
    await expect(lookupPtr("203.0.113.37")).resolves.toEqual({ ok: true, ptr: null });
    vi.stubGlobal("fetch", dohResponse(0, "one.one.one.one"));
    await expect(lookupPtr("203.0.113.37")).resolves.toEqual({ ok: true, ptr: "one.one.one.one" });
  });

  it("请求抛错返回查询失败", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));
    await expect(lookupPtr("203.0.113.37")).resolves.toEqual({ ok: false, ptr: null });
  });
});

describe("fetchIpProfile 429 退避", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("源返回 429 时按 Retry-After 退避后重试一次，重试成功即算该源可用", async () => {
    let ipinfoCalls = 0;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url.includes("ipinfo.io")) {
          ipinfoCalls += 1;
          if (ipinfoCalls === 1) {
            return Promise.resolve(
              new Response("rate limited", {
                status: 429,
                headers: { "retry-after": "0" },
              }),
            );
          }
          return Promise.resolve(
            new Response(
              JSON.stringify({
                country: "AU",
                city: "Brisbane",
                org: "AS13335 Cloudflare, Inc.",
                hostname: "one.one.one.one",
              }),
            ),
          );
        }
        return Promise.resolve(new Response("not found", { status: 404 }));
      }),
    );
    const profile = await fetchIpProfile("1.1.1.1");
    expect(ipinfoCalls).toBe(2);
    expect(profile.sources.find((source) => source.id === "ipinfo")?.ok).toBe(true);
    expect(profile.org).toBe("Cloudflare, Inc.");
  });

  it("重试后仍 429 时该源记失败、其余源不受影响", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        if (url.includes("ipinfo.io")) {
          return Promise.resolve(
            new Response("rate limited", {
              status: 429,
              headers: { "retry-after": "0" },
            }),
          );
        }
        return Promise.resolve(new Response("not found", { status: 404 }));
      }),
    );
    const profile = await fetchIpProfile("1.1.1.1");
    expect(profile.sources.find((source) => source.id === "ipinfo")?.ok).toBe(false);
    expect(profile.sources.every((source) => !source.ok)).toBe(true);
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("scanSegmentGrid 合成签名（S5-08-29：onlyHosts + totalTimeoutMs）", () => {
  it("onlyHosts 只补扫指定主机位，其余格不回调、不超时", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            Status: 0,
            Answer: [{ name: "x.in-addr.arpa", type: 12, TTL: 3600, data: "x.example." }],
          }),
        ),
      ),
    );
    const seen: number[] = [];
    const result = await scanSegmentGrid(
      "203.0.113.9",
      (host) => {
        seen.push(host);
      },
      undefined,
      { onlyHosts: [5, 6], totalTimeoutMs: 5_000 },
    );
    expect(result).toEqual({ timedOut: false });
    expect(seen.sort((a, b) => a - b)).toEqual([5, 6]);
  });

  it("总超时一到即停、返回 timedOut，已扫部分照常回调、不无限跑", async () => {
    // 桩 fetch：除非 signal 中断，否则永不返回，模拟 DoH 全网挂住。
    vi.stubGlobal(
      "fetch",
      vi.fn((_input: unknown, init?: RequestInit) => {
        const signal = init?.signal;
        return new Promise((_resolve, reject) => {
          if (signal?.aborted) {
            reject(new DOMException("aborted", "AbortError"));
            return;
          }
          signal?.addEventListener(
            "abort",
            () => reject(new DOMException("aborted", "AbortError")),
            { once: true },
          );
        });
      }),
    );
    const onResult = vi.fn();
    const startedAt = Date.now();
    const result = await scanSegmentGrid("203.0.113.9", onResult, undefined, {
      totalTimeoutMs: 50,
    });
    expect(result.timedOut).toBe(true);
    expect(onResult).not.toHaveBeenCalled();
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });
});
