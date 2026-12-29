import { fetchWithTimeout } from "@/utils/abort";
import { fetchPreferringEarly, hasEarlyRequest } from "@/utils/earlyRequests";

type JsonRpcId = number | string;

interface JsonRpcRequest<TParams = unknown> {
  jsonrpc: "2.0";
  method: string;
  params?: TParams;
  id?: JsonRpcId;
}

interface JsonRpcSuccess<TResult = unknown> {
  jsonrpc?: string;
  id?: JsonRpcId;
  result: TResult;
}

interface JsonRpcFailure {
  jsonrpc?: string;
  id?: JsonRpcId;
  error: {
    code?: number;
    message?: string;
    data?: unknown;
  };
}

type JsonRpcResponse<TResult = unknown> =
  | JsonRpcSuccess<TResult>
  | JsonRpcFailure;

type PendingRequest = {
  resolve: (value: unknown) => void;
  reject: (reason?: unknown) => void;
  timeout: number;
};

type RpcCallOptions = {
  timeout?: number;
  signal?: AbortSignal;
};

const DEFAULT_TIMEOUT_MS = 30_000;
const HEARTBEAT_INTERVAL_MS = 15_000;
const RECONNECT_INTERVAL_MS = 3_000;
const MAX_RECONNECT_INTERVAL_MS = 30_000;
/**
 * WS 重连上限:最多 10 次、总计不超过 10 分钟,到上限后停止定时重连(state 变为
 * "exhausted"),直到页面切回前台或网络恢复再试一轮。以前封顶 30s 后永久每 30s 重试,
 * 后端长期不可用时心跳+重连永不停。
 */
export const MAX_RECONNECT_ATTEMPTS = 10;
const MAX_RECONNECT_TOTAL_MS = 10 * 60_000;

// RPC 连接状态机：字面量集中于此，字段类型由它们派生，避免同文件 14 处散落字符串。
const RPC_STATE_DISCONNECTED = "disconnected" as const;
const RPC_STATE_CONNECTING = "connecting" as const;
const RPC_STATE_CONNECTED = "connected" as const;
const RPC_STATE_RECONNECTING = "reconnecting" as const;
const RPC_STATE_ERROR = "error" as const;
const RPC_STATE_EXHAUSTED = "exhausted" as const;
type RpcConnectionState =
  | typeof RPC_STATE_DISCONNECTED
  | typeof RPC_STATE_CONNECTING
  | typeof RPC_STATE_CONNECTED
  | typeof RPC_STATE_RECONNECTING
  | typeof RPC_STATE_ERROR
  | typeof RPC_STATE_EXHAUSTED;

// 服务端 RPC 错误不可再用 HTTP 重试，否则可能重复处理请求。
// 注意:WS 超时(结果未知)也会自动用 HTTP 重放同一调用,因此本客户端只可用于幂等的只读方法。
export class RpcResponseError extends Error {
  constructor(
    message: string,
    public readonly code?: number,
  ) {
    super(message);
    this.name = "RpcResponseError";
  }
}

/** 早发请求都不带参数，只有同样不带参数的调用才能接管。 */
function hasNoParams(params: unknown): boolean {
  return params == null || Object.keys(params).length === 0;
}

export class RPC2Client {
  private ws: WebSocket | null = null;
  private requestId = 0;
  private pending = new Map<JsonRpcId, PendingRequest>();
  private reconnectAttempts = 0;
  private reconnectStartedAt: number | null = null;
  private reconnectPendingWhileHidden = false;
  private connectPromise: Promise<void> | null = null;
  private reconnectTimer: number | null = null;
  private heartbeatTimer: number | null = null;
  private closed = false;
  private state: RpcConnectionState = RPC_STATE_DISCONNECTED;

  constructor(private readonly baseUrl = "/api/rpc2") {
    this.autoConnect();
  }

  async call<TParams = Record<string, unknown>, TResult = unknown>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    if (this.state === RPC_STATE_DISCONNECTED) {
      this.autoConnect();
    }

    // 早发的响应走的是 HTTP，即使此刻 WebSocket 已连上也先用它，不再多跑一趟。
    const early = hasNoParams(params) && hasEarlyRequest(method);
    if (this.state === RPC_STATE_CONNECTED && !early) {
      try {
        return await this.callViaWebSocket<TParams, TResult>(method, params, options);
      } catch (error) {
        // 服务端已拒绝的 RPC 不能再用 HTTP 重试。
        if (error instanceof RpcResponseError) {
          throw error;
        }
        if (options.signal?.aborted) {
          throw error;
        }
        return await this.callViaHttp<TParams, TResult>(method, params, options);
      }
    }

    return await this.callViaHttp<TParams, TResult>(method, params, options);
  }

  private autoConnect() {
    if (this.closed) {
      return;
    }
    void this.connect().catch(() => {
      // socket 不可用时仍可走 HTTP 兜底。
    });
  }

  /** 当前连接状态;重连耗尽时为 "exhausted"。 */
  getState() {
    return this.state;
  }

  /**
   * 重连耗尽("exhausted")后重新开始:计数与计时清零后再次自动连接。
   * 连接正常时调用是空操作。
   */
  reconnect() {
    if (this.closed || this.state === "connected" || this.state === "connecting") {
      return;
    }
    this.stopExhaustedRecovery();
    this.reconnectAttempts = 0;
    this.reconnectStartedAt = null;
    this.reconnectPendingWhileHidden = false;
    if (typeof document !== "undefined") {
      document.removeEventListener(
        "visibilitychange",
        this.handleVisibilityForReconnect,
      );
    }
    this.state = "disconnected";
    this.autoConnect();
  }

  close() {
    this.closed = true;
    this.stopHeartbeat();
    this.stopExhaustedRecovery();
    this.reconnectPendingWhileHidden = false;
    if (typeof document !== "undefined") {
      document.removeEventListener(
        "visibilitychange",
        this.handleVisibilityForReconnect,
      );
    }
    if (this.reconnectTimer != null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this.rejectPendingRequests(new Error("RPC2 client closed"));
    if (this.ws) {
      this.ws.onclose = null;
      try {
        this.ws.close();
      } catch {
        // close() 在 socket 已关闭时可能抛错，忽略即可，下面统一置 null 并标记断开。
      }
      this.ws = null;
    }
    this.state = RPC_STATE_DISCONNECTED;
  }

  private async connect(): Promise<void> {
    if (this.state === RPC_STATE_CONNECTED) {
      return;
    }
    if (this.connectPromise) {
      return this.connectPromise;
    }

    this.state =
      this.state === RPC_STATE_RECONNECTING
        ? RPC_STATE_RECONNECTING
        : RPC_STATE_CONNECTING;
    this.connectPromise = new Promise<void>((resolve, reject) => {
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const url = `${protocol}//${window.location.host}${this.baseUrl}`;
      const ws = new WebSocket(url);
      this.ws = ws;

      const timeout = window.setTimeout(() => {
        cleanup();
        this.state = RPC_STATE_ERROR;
        try {
          ws.close();
        } catch {
          // 超时清理时 socket 可能已关闭，close 抛错忽略，下面照常 reject 超时错误。
        }
        reject(new Error("RPC2 WebSocket connection timed out"));
      }, 10_000);

      const cleanup = () => {
        window.clearTimeout(timeout);
        ws.removeEventListener("open", handleOpen);
        ws.removeEventListener("error", handleError);
        ws.removeEventListener("close", handleConnectClose);
      };

      const handleOpen = () => {
        cleanup();
        if (this.closed) {
          this.state = RPC_STATE_DISCONNECTED;
          try {
            ws.close();
          } catch {
            // 连接刚建立即已关闭：close 抛错忽略，下面照常 reject。
          }
          reject(new Error("RPC2 client closed during connect"));
          return;
        }
        this.state = RPC_STATE_CONNECTED;
        this.reconnectAttempts = 0;
        this.reconnectStartedAt = null;
        this.reconnectPendingWhileHidden = false;
        this.startHeartbeat();
        resolve();
      };

      const handleError = () => {
        cleanup();
        this.state = RPC_STATE_ERROR;
        this.scheduleReconnect();
        reject(new Error("RPC2 WebSocket connection failed"));
      };

      // 握手关闭可能没有 error 事件，需立即结算 promise 以允许重连。
      const handleConnectClose = () => {
        cleanup();
        this.state = RPC_STATE_ERROR;
        reject(new Error("RPC2 WebSocket closed during connect"));
      };

      ws.addEventListener("open", handleOpen, { once: true });
      ws.addEventListener("error", handleError, { once: true });
      ws.addEventListener("close", handleConnectClose, { once: true });
      this.attachSocketHandlers(ws);
    }).finally(() => {
      this.connectPromise = null;
    });

    return this.connectPromise;
  }

  private attachSocketHandlers(ws: WebSocket) {
    ws.onmessage = (event) => {
      if (this.ws !== ws) {
        return;
      }
      try {
        const payload = JSON.parse(String(event.data)) as JsonRpcResponse;
        this.handleMessage(payload);
      } catch {
        // 忽略传输层的非法帧。
      }
    };

    ws.onclose = () => {
      if (this.ws !== ws) {
        return;
      }
      this.stopHeartbeat();
      this.ws = null;
      this.state = RPC_STATE_DISCONNECTED;
      this.rejectPendingRequests(new Error("RPC2 WebSocket disconnected"));
      this.scheduleReconnect();
    };

    // 握手后的传输错误由 close 事件统一处理。
  }

  private handleMessage(payload: JsonRpcResponse) {
    if (payload.id == null) {
      return;
    }

    const pending = this.pending.get(payload.id);
    if (!pending) {
      return;
    }

    this.pending.delete(payload.id);
    window.clearTimeout(pending.timeout);

    if ("error" in payload) {
      pending.reject(
        new RpcResponseError(
          payload.error.message || `RPC Error ${payload.error.code ?? "unknown"}`,
          payload.error.code,
        ),
      );
      return;
    }

    pending.resolve(payload.result);
  }

  private async callViaWebSocket<TParams, TResult>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
      throw new Error("RPC2 WebSocket is not connected");
    }

    const { signal } = options;
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }

    const id = ++this.requestId;
    const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS;
    const request: JsonRpcRequest<TParams> = {
      jsonrpc: "2.0",
      method,
      params,
      id,
    };

    return await new Promise<TResult>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        cleanup();
        this.pending.delete(id);
        reject(new Error(`RPC2 request timed out: ${method}`));
      }, timeoutMs);

      const onAbort = () => {
        cleanup();
        this.pending.delete(id);
        reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      };

      const cleanup = () => {
        window.clearTimeout(timeout);
        signal?.removeEventListener("abort", onAbort);
      };

      signal?.addEventListener("abort", onAbort, { once: true });

      this.pending.set(id, {
        resolve: (value) => {
          cleanup();
          resolve(value as TResult);
        },
        reject: (reason) => {
          cleanup();
          reject(reason);
        },
        timeout,
      });

      try {
        this.ws?.send(JSON.stringify(request));
      } catch (error) {
        cleanup();
        this.pending.delete(id);
        reject(error);
      }
    });
  }

  private async callViaHttp<TParams, TResult>(
    method: string,
    params?: TParams,
    options: RpcCallOptions = {},
  ): Promise<TResult> {
    const id = ++this.requestId;
    const timeoutMs = options.timeout ?? DEFAULT_TIMEOUT_MS;
    const payload = await fetchWithTimeout(
      this.baseUrl,
      {
        method: "POST",
        credentials: "include",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          // 自定义头让请求变成非简单请求、触发 CORS 预检,跨站表单无法伪造;
          // 同源请求不走 CORS 预检,Komari 后端忽略该头,不影响 RPC 兜底调用。
          "X-Requested-With": "XMLHttpRequest",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id,
          method,
          params,
        } satisfies JsonRpcRequest<TParams>),
      },
      timeoutMs,
      async (response) => {
        if (!response.ok) {
          throw new Error(`Request ${this.baseUrl} failed: ${response.status}`);
        }
        return (await response.json()) as JsonRpcResponse<TResult>;
      },
      options.signal,
      hasNoParams(params)
        ? (input, init) => fetchPreferringEarly(method, input, init)
        : undefined,
    );

    if ("error" in payload) {
      throw new RpcResponseError(
        payload.error.message || `RPC Error ${payload.error.code ?? "unknown"}`,
        payload.error.code,
      );
    }

    return payload.result;
  }

  private startHeartbeat() {
    this.stopHeartbeat();
    this.heartbeatTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
        return;
      }
      try {
        this.ws.send(
          JSON.stringify({
            jsonrpc: "2.0",
            method: "rpc.ping",
            params: { timestamp: Date.now() },
          } satisfies JsonRpcRequest<{ timestamp: number }>),
        );
      } catch {
        // 心跳发送时 socket 可能正在关闭，抛错忽略，下次心跳重试。
      }
    }, HEARTBEAT_INTERVAL_MS);
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer) {
      window.clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
  }

  // 页面从不可见切回可见时继续重连:计时已跑完、但切回前一直没建连的,在这里补上。
  private handleVisibilityForReconnect = () => {
    if (!this.reconnectPendingWhileHidden || this.closed) {
      return;
    }
    if (document.hidden) {
      return;
    }
    this.reconnectPendingWhileHidden = false;
    this.scheduleReconnect();
  };

  private exhaustReconnect() {
    // 重连次数/总时限到上限:停止自动重连,不再建新计时器;调用方仍可走 HTTP 兜底。
    this.reconnectTimer = null;
    this.reconnectPendingWhileHidden = false;
    this.state = RPC_STATE_EXHAUSTED;
    document.addEventListener("visibilitychange", this.handleExhaustedRecovery);
    window.addEventListener("online", this.handleExhaustedRecovery);
  }

  // 耗尽后不必等用户刷新页面：切回前台或网络恢复就再试一轮（同样受次数上限约束）。
  private handleExhaustedRecovery = () => {
    if (document.hidden) {
      return;
    }
    this.reconnect();
  };

  private stopExhaustedRecovery() {
    document.removeEventListener("visibilitychange", this.handleExhaustedRecovery);
    window.removeEventListener("online", this.handleExhaustedRecovery);
  }

  private scheduleReconnect() {
    if (this.closed) {
      return;
    }
    if (this.reconnectTimer || this.reconnectPendingWhileHidden) {
      // 握手失败会先后触发 error 与 close：重连已排上时状态必须停在 reconnecting，
      // 留在 disconnected 会让每次 call() 都立即重新建连，绕过指数退避。
      this.state = RPC_STATE_RECONNECTING;
      return;
    }

    // 页面不可见时不启动重连计时,切回可见再继续,避免后台页空转重连。
    if (typeof document !== "undefined" && document.hidden) {
      this.reconnectPendingWhileHidden = true;
      this.state = "reconnecting";
      document.addEventListener(
        "visibilitychange",
        this.handleVisibilityForReconnect,
      );
      return;
    }

    if (this.reconnectAttempts >= MAX_RECONNECT_ATTEMPTS) {
      this.exhaustReconnect();
      return;
    }
    if (this.reconnectStartedAt == null) {
      this.reconnectStartedAt = Date.now();
    } else if (Date.now() - this.reconnectStartedAt > MAX_RECONNECT_TOTAL_MS) {
      this.exhaustReconnect();
      return;
    }

    // 指数退避并持续重试，连接成功后归零。
    this.state = RPC_STATE_RECONNECTING;
    const delay = Math.min(
      RECONNECT_INTERVAL_MS * 2 ** this.reconnectAttempts,
      MAX_RECONNECT_INTERVAL_MS,
    );
    this.reconnectAttempts += 1;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      // 计时跑完时页面不可见:不建连,等切回可见再继续(不消耗额外重试次数)。
      if (typeof document !== "undefined" && document.hidden) {
        this.reconnectPendingWhileHidden = true;
        document.addEventListener(
          "visibilitychange",
          this.handleVisibilityForReconnect,
        );
        return;
      }
      this.autoConnect();
    }, delay);
  }

  private rejectPendingRequests(error: Error) {
    for (const [id, pending] of this.pending) {
      window.clearTimeout(pending.timeout);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}

let rpc2Client: RPC2Client | null = null;

export function getRpc2Client() {
  if (!rpc2Client) {
    rpc2Client = new RPC2Client();
  }
  return rpc2Client;
}

function disposeRpc2Client() {
  if (rpc2Client) {
    rpc2Client.close();
    rpc2Client = null;
  }
}

if (import.meta.hot) {
  import.meta.hot.dispose(() => {
    disposeRpc2Client();
  });
}
