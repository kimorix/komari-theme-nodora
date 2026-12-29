// JSON-RPC 2.0 的消息结构与错误，WebSocket 与 HTTP 两条通道共用。

export type JsonRpcId = number | string;

export interface JsonRpcRequest<TParams = unknown> {
  jsonrpc: "2.0";
  method: string;
  params?: TParams;
  id?: JsonRpcId;
}

export interface JsonRpcSuccess<TResult = unknown> {
  jsonrpc?: string;
  id?: JsonRpcId;
  result: TResult;
}

export interface JsonRpcFailure {
  jsonrpc?: string;
  id?: JsonRpcId;
  error: {
    code?: number;
    message?: string;
    data?: unknown;
  };
}

export type JsonRpcResponse<TResult = unknown> =
  | JsonRpcSuccess<TResult>
  | JsonRpcFailure;

export type RpcCallOptions = {
  timeout?: number;
  signal?: AbortSignal;
};

export const DEFAULT_TIMEOUT_MS = 30_000;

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

export function toRpcError({ error }: JsonRpcFailure): RpcResponseError {
  return new RpcResponseError(
    error.message || `RPC Error ${error.code ?? "unknown"}`,
    error.code,
  );
}

/** 早发请求都不带参数，只有同样不带参数的调用才能接管。 */
export function hasNoParams(params: unknown): boolean {
  return params == null || Object.keys(params).length === 0;
}
