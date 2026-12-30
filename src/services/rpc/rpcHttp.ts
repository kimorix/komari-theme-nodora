import { fetchWithTimeout } from "@/utils/abort";
import { fetchPreferringEarly } from "@/utils/earlyRequests";
import {
  DEFAULT_TIMEOUT_MS,
  hasNoParams,
  toRpcError,
  type JsonRpcId,
  type JsonRpcRequest,
  type JsonRpcResponse,
  type RpcCallOptions,
} from "./rpcProtocol";

/** 用 HTTP 发一次 RPC：WebSocket 没连上或传输失败时的兜底通道。 */
export async function callRpcViaHttp<TParams, TResult>(
  url: string,
  id: JsonRpcId,
  method: string,
  params?: TParams,
  options: RpcCallOptions = {},
): Promise<TResult> {
  const payload = await fetchWithTimeout(
    url,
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
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params } satisfies JsonRpcRequest<TParams>),
    },
    options.timeout ?? DEFAULT_TIMEOUT_MS,
    async (response) => {
      if (!response.ok) {
        throw new Error(`Request ${url} failed: ${response.status}`);
      }
      return (await response.json()) as JsonRpcResponse<TResult>;
    },
    options.signal,
    hasNoParams(params) ? (input, init) => fetchPreferringEarly(method, input, init) : undefined,
  );

  if ("error" in payload) {
    throw toRpcError(payload);
  }
  return payload.result;
}
