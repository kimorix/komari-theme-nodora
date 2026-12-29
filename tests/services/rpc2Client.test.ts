import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_RECONNECT_ATTEMPTS, RPC2Client } from "@/services/rpc2Client";

type WsHandler = (event?: unknown) => void;

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  url: string;
  onmessage: unknown = null;
  onclose: (() => void) | null = null;
  private handlers = new Map<string, WsHandler>();

  constructor(url: string) {
    this.url = url;
    MockWebSocket.instances.push(this);
  }

  addEventListener(event: string, handler: WsHandler) {
    this.handlers.set(event, handler);
  }

  removeEventListener(event: string) {
    this.handlers.delete(event);
  }

  fire(event: string) {
    this.handlers.get(event)?.();
  }

  send() {}

  close() {}
}

function fakeDocument() {
  const listeners = new Map<string, Array<() => void>>();
  return {
    hidden: false,
    listeners,
    addEventListener(event: string, handler: () => void) {
      const list = listeners.get(event) ?? [];
      list.push(handler);
      listeners.set(event, list);
    },
    removeEventListener(event: string, handler: () => void) {
      const list = listeners.get(event) ?? [];
      listeners.set(
        event,
        list.filter((item) => item !== handler),
      );
    },
    dispatchVisibility() {
      for (const handler of listeners.get("visibilitychange") ?? []) handler();
    },
  };
}

describe("RPC2Client reconnect limits (F074)", () => {
  let doc: ReturnType<typeof fakeDocument>;

  beforeEach(() => {
    vi.useFakeTimers();
    MockWebSocket.instances = [];
    doc = fakeDocument();
    vi.stubGlobal("document", doc);
    vi.stubGlobal("WebSocket", MockWebSocket);
    vi.stubGlobal("window", {
      location: { protocol: "http:", host: "localhost" },
      setTimeout: globalThis.setTimeout,
      clearTimeout: globalThis.clearTimeout,
      setInterval: globalThis.setInterval,
      clearInterval: globalThis.clearInterval,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  function failLatestSocket() {
    const socket = MockWebSocket.instances.at(-1);
    expect(socket).toBeDefined();
    socket!.fire("error");
    // 真实浏览器握手失败时 error 之后必然跟一个 close。
    socket!.onclose?.();
  }

  it("握手失败后等待退避期间，轮询调用只走 HTTP，不再每次都新建 socket", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({ ok: true, json: async () => ({ jsonrpc: "2.0", id: 1, result: "ok" }) })),
    );
    const client = new RPC2Client();
    failLatestSocket();
    expect(client.getState()).toBe("reconnecting");

    await expect(client.call("demo")).resolves.toBe("ok");
    await expect(client.call("demo")).resolves.toBe("ok");
    expect(MockWebSocket.instances).toHaveLength(1);

    await vi.advanceTimersByTimeAsync(3_000);
    expect(MockWebSocket.instances).toHaveLength(2);
    client.close();
  });

  it("重连耗尽后，切回页面或网络恢复会自动重连", async () => {
    const client = new RPC2Client();
    for (let attempt = 0; attempt < MAX_RECONNECT_ATTEMPTS; attempt += 1) {
      failLatestSocket();
      await vi.advanceTimersByTimeAsync(30_000);
    }
    failLatestSocket();
    expect(client.getState()).toBe("exhausted");
    const exhaustedCount = MockWebSocket.instances.length;
    await vi.advanceTimersByTimeAsync(0);

    doc.dispatchVisibility();
    expect(MockWebSocket.instances).toHaveLength(exhaustedCount + 1);
    // 恢复监听只触发一次：连接中再切换页面不会重复建连。
    doc.dispatchVisibility();
    expect(MockWebSocket.instances).toHaveLength(exhaustedCount + 1);
    client.close();
  });

  it("stops auto-reconnecting after the max attempts and allows manual reconnect", async () => {
    const client = new RPC2Client();
    expect(MockWebSocket.instances).toHaveLength(1);

    // 每次建连都失败:指数退避 3s/6s/12s/24s/30s……,10 次重试后耗尽。
    // 第 10 次重试建连后(共 11 个 socket)再失败一次,才达到上限。
    const delays = [3_000, 6_000, 12_000, 24_000, 30_000, 30_000, 30_000, 30_000, 30_000, 30_000];
    for (const delay of delays) {
      failLatestSocket();
      await vi.advanceTimersByTimeAsync(delay);
    }
    expect(MockWebSocket.instances).toHaveLength(MAX_RECONNECT_ATTEMPTS + 1);
    failLatestSocket();
    expect(client.getState()).toBe("exhausted");
    expect(MockWebSocket.instances).toHaveLength(MAX_RECONNECT_ATTEMPTS + 1);

    // 耗尽后再等也不会建新连接。
    await vi.advanceTimersByTimeAsync(120_000);
    expect(MockWebSocket.instances).toHaveLength(MAX_RECONNECT_ATTEMPTS + 1);
    expect(client.getState()).toBe("exhausted");

    // 手动重连清零计数、重新建连;建连成功后状态回到 connected。
    client.reconnect();
    expect(MockWebSocket.instances).toHaveLength(MAX_RECONNECT_ATTEMPTS + 2);
    MockWebSocket.instances.at(-1)!.fire("open");
    expect(client.getState()).toBe("connected");
    client.close();
  });

  it("does not start the reconnect timer while the page is hidden", async () => {
    doc.hidden = true;
    const client = new RPC2Client();
    expect(MockWebSocket.instances).toHaveLength(1);

    failLatestSocket();
    await vi.advanceTimersByTimeAsync(120_000);
    // 不可见时不启动计时、也不建连。
    expect(MockWebSocket.instances).toHaveLength(1);
    expect(client.getState()).toBe("reconnecting");

    // 切回可见后才继续重连计时、建连。
    doc.hidden = false;
    doc.dispatchVisibility();
    await vi.advanceTimersByTimeAsync(3_000);
    expect(MockWebSocket.instances).toHaveLength(2);
    client.close();
  });
});
