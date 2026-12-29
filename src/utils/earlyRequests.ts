/**
 * index.html 的内联脚本在 JS 还没下载完时就发出的首屏请求，这里负责接管。
 * 键的约定：GET 用路径，RPC 用方法名（只有不带参数的调用才会命中）。
 */
interface EarlyRequest {
  response: Promise<Response>;
  sentAt: number;
  abort: () => void;
}

declare global {
  interface Window {
    __nodoraEarly?: Record<string, EarlyRequest | undefined>;
  }
}

/** 超过这个时长还没被取走就作废：数据可能已经旧了，重新请求更稳妥。 */
const EARLY_REQUEST_MAX_AGE_MS = 15_000;

export function hasEarlyRequest(key: string): boolean {
  return typeof window !== "undefined" && window.__nodoraEarly?.[key] !== undefined;
}

/** 每个早发请求只能取一次；没有或已过期返回 null。 */
function takeEarlyRequest(key: string): EarlyRequest | null {
  if (typeof window === "undefined") {
    return null;
  }
  const early = window.__nodoraEarly?.[key];
  if (!early) {
    return null;
  }
  delete window.__nodoraEarly?.[key];
  if (performance.now() - early.sentAt <= EARLY_REQUEST_MAX_AGE_MS) {
    return early;
  }
  early.abort();
  return null;
}

/** 有早发的响应就用它，否则（含早发失败、非 2xx）照常请求，错误处理由正常路径负责。 */
export async function fetchPreferringEarly(
  key: string,
  input: RequestInfo | URL,
  init: RequestInit,
): Promise<Response> {
  const early = takeEarlyRequest(key);
  if (early) {
    const { signal } = init;
    if (signal?.aborted) {
      early.abort();
    }
    signal?.addEventListener("abort", early.abort, { once: true });
    const response = await early.response.catch(() => null);
    if (response?.ok) {
      return response;
    }
  }
  return fetch(input, init);
}
