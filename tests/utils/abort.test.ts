import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchWithTimeout, waitForSharedRequest, withTimeoutSignal } from "@/utils/abort";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const readNothing = async () => undefined;

/** 桩一个返回 ok 的 fetch，并捕获传给它的 signal，供各用例断言信号传递。 */
function stubFetchCapturingSignal() {
  let seen: AbortSignal | undefined;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_input: unknown, init?: RequestInit) => {
      seen = init?.signal ?? undefined;
      return { ok: true } as Response;
    }),
  );
  return {
    get seen() {
      return seen;
    },
  };
}

describe("fetchWithTimeout", () => {
  it("clears the timeout the moment the request settles", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true }) as Response));

    await fetchWithTimeout("/x", undefined, 10_000, readNothing);

    expect(vi.getTimerCount()).toBe(0);
  });

  it("clears the timeout even when the request rejects", async () => {
    vi.useFakeTimers();
    vi.stubGlobal("fetch", vi.fn(async () => {
      throw new Error("network down");
    }));

    await expect(fetchWithTimeout("/x", undefined, 10_000, readNothing)).rejects.toThrow("network down");
    expect(vi.getTimerCount()).toBe(0);
  });

  it("passes an unaborted combined signal to fetch", async () => {
    const captured = stubFetchCapturingSignal();

    await fetchWithTimeout("/x", undefined, 10_000, readNothing);
    expect(captured.seen).toBeInstanceOf(AbortSignal);
    expect(captured.seen?.aborted).toBe(false);
  });

  it("propagates an already-aborted upstream signal to fetch", async () => {
    const upstream = new AbortController();
    upstream.abort();
    const captured = stubFetchCapturingSignal();

    await fetchWithTimeout("/x", undefined, 10_000, readNothing, upstream.signal);
    expect(captured.seen?.aborted).toBe(true);
  });

  it("同一上游 signal 中断时，所有并发请求的托管 signal 都中断（不只第一路）", async () => {
    const upstream = new AbortController();
    // 桩 fetch：监听传进来的托管 signal，中断即 reject，模拟真实 fetch。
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
    const pending = Array.from({ length: 8 }, () =>
      fetchWithTimeout("/x", undefined, 10_000, readNothing, upstream.signal),
    );
    const settled = Promise.allSettled(pending);
    upstream.abort();
    const results = await settled;
    expect(results).toHaveLength(8);
    for (const result of results) expect(result.status).toBe("rejected");
  });

  it("preserves the signal supplied through RequestInit", async () => {
    const request = new AbortController();
    const captured = stubFetchCapturingSignal();

    request.abort("cancelled");
    await fetchWithTimeout("/x", { signal: request.signal }, 10_000, readNothing);
    expect(captured.seen?.aborted).toBe(true);
    expect(captured.seen?.reason).toBe("cancelled");
  });

  it("combines explicit and RequestInit cancellation sources", async () => {
    const explicit = new AbortController();
    const request = new AbortController();
    const captured = stubFetchCapturingSignal();

    explicit.abort("explicit");
    await fetchWithTimeout("/x", { signal: request.signal }, 10_000, readNothing, explicit.signal);
    expect(captured.seen?.aborted).toBe(true);
    expect(captured.seen?.reason).toBe("explicit");
  });

  it("preserves cancellation from a Request input", async () => {
    const requestController = new AbortController();
    const request = new Request("https://example.test/x", {
      signal: requestController.signal,
    });
    const captured = stubFetchCapturingSignal();

    requestController.abort("request");
    await fetchWithTimeout(request, undefined, 10_000, readNothing);
    expect(captured.seen?.aborted).toBe(true);
    expect(captured.seen?.reason).toBe("request");
  });

  it("lets RequestInit.signal override the signal on a Request input", async () => {
    const requestController = new AbortController();
    const initController = new AbortController();
    const request = new Request("https://example.test/x", {
      signal: requestController.signal,
    });
    requestController.abort("request");
    const captured = stubFetchCapturingSignal();

    await fetchWithTimeout(request, { signal: initController.signal }, 10_000, readNothing);
    expect(captured.seen?.aborted).toBe(false);
  });
});

describe("fetchWithTimeout 读取响应体", () => {
  it("响应头已到但响应体卡住时，同样按超时拒绝", async () => {
    vi.useFakeTimers();
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: unknown, init?: RequestInit) => ({
        ok: true,
        json: () =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener("abort", () => reject(init.signal?.reason));
          }),
      })),
    );
    const pending = fetchWithTimeout("/x", undefined, 5_000, (response) => response.json());
    const check = expect(pending).rejects.toMatchObject({ name: "AbortError" });
    await vi.advanceTimersByTimeAsync(5_000);
    await check;
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("waitForSharedRequest", () => {
  it("自己取消或超时只结束自己的等待，不影响其他等待者", async () => {
    vi.useFakeTimers();
    let resolveShared: (value: string) => void = () => undefined;
    const shared = new Promise<string>((resolve) => {
      resolveShared = resolve;
    });
    const controller = new AbortController();
    const cancelled = expect(waitForSharedRequest(shared, controller.signal)).rejects.toBe("left");
    const timedOut = expect(waitForSharedRequest(shared, undefined, 100)).rejects.toMatchObject({
      name: "TimeoutError",
    });
    const waiting = waitForSharedRequest(shared, new AbortController().signal, 10_000);
    controller.abort("left");
    await vi.advanceTimersByTimeAsync(100);
    await cancelled;
    await timedOut;
    resolveShared("ok");
    await expect(waiting).resolves.toBe("ok");
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe("withTimeoutSignal", () => {
  it("cleans its timer as soon as the operation settles", async () => {
    vi.useFakeTimers();

    await expect(
      withTimeoutSignal(async (signal) => {
        expect(signal.aborted).toBe(false);
        return "ok";
      }, 5_000),
    ).resolves.toBe("ok");

    expect(vi.getTimerCount()).toBe(0);
  });

  it("removes the upstream listener after an early rejection", async () => {
    vi.useFakeTimers();
    const upstream = new AbortController();
    const removeEventListener = vi.spyOn(upstream.signal, "removeEventListener");

    await expect(
      withTimeoutSignal(
        async () => {
          throw new Error("failed early");
        },
        5_000,
        upstream.signal,
      ),
    ).rejects.toThrow("failed early");

    expect(removeEventListener).toHaveBeenCalledWith("abort", expect.any(Function));
    expect(vi.getTimerCount()).toBe(0);
  });
});
