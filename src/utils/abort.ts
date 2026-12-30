interface ManagedTimeoutSignal {
  signal: AbortSignal;
  cleanup: () => void;
}

function createTimeoutSignal(
  sources: readonly (AbortSignal | null | undefined)[],
  ms: number,
): ManagedTimeoutSignal {
  const controller = new AbortController();
  const upstreams = [...new Set(sources.filter((source): source is AbortSignal => Boolean(source)))];
  const delay = Math.max(0, Number.isFinite(ms) ? ms : 0);
  let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
  let cleaned = false;
  // 上游监听器按 signal 存一份：removeEventListener 必须传当初注册的同一函数引用。
  const listeners = new Map<AbortSignal, () => void>();

  const cleanup = () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    if (timer !== undefined) {
      globalThis.clearTimeout(timer);
    }
    for (const [upstream, listener] of listeners) {
      upstream.removeEventListener("abort", listener);
    }
    listeners.clear();
  };

  function onUpstreamAbort(upstream: AbortSignal) {
    cleanup();
    if (!controller.signal.aborted) {
      controller.abort(upstream.reason);
    }
  }

  const abortedSource = upstreams.find((upstream) => upstream.aborted);
  if (abortedSource) {
    controller.abort(abortedSource.reason);
  } else {
    timer = globalThis.setTimeout(() => {
      cleanup();
      if (!controller.signal.aborted) {
        controller.abort();
      }
    }, delay);
    for (const upstream of upstreams) {
      // 不要用 event.currentTarget 取上游 signal：同一 signal 上挂多个
      // { once: true } 监听器时，只有第一个回调能读到 currentTarget，
      // 其余回调读到 null 再取 .reason 就抛错，且该路托管 signal 永远收不到
      // abort（C 段扫描总超时 8 路并发 abort 时实测挂住）。直接闭包捕获。
      const listener = () => onUpstreamAbort(upstream);
      listeners.set(upstream, listener);
      upstream.addEventListener("abort", listener, { once: true });
    }
  }

  return { signal: controller.signal, cleanup };
}

export async function withTimeoutSignal<T>(
  operation: (signal: AbortSignal) => Promise<T>,
  ms: number,
  upstream?: AbortSignal,
): Promise<T> {
  const managed = createTimeoutSignal([upstream], ms);
  try {
    return await operation(managed.signal);
  } finally {
    managed.cleanup();
  }
}

/**
 * 带超时的 fetch。响应体必须在 read 里读完：响应头到了、体卡住也算超时。
 * 之前拿到响应头就撤掉定时器，半开连接会让 response.json() 永远不返回，轮询随之停摆。
 */
export async function fetchWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  ms: number,
  read: (response: Response) => Promise<T>,
  upstream?: AbortSignal,
  /** 怎么发这次请求；首屏接口用它换成接管早发的响应。 */
  send: (input: RequestInfo | URL, init: RequestInit) => Promise<Response> = fetch,
): Promise<T> {
  const requestSignal =
    typeof Request !== "undefined" && input instanceof Request ? input.signal : undefined;
  const effectiveRequestSignal =
    init?.signal !== undefined ? init.signal : requestSignal;
  const { signal, cleanup } = createTimeoutSignal([upstream, effectiveRequestSignal], ms);
  try {
    return await read(await send(input, { ...init, signal }));
  } finally {
    cleanup();
  }
}

function createTimeoutError(): DOMException {
  return new DOMException("Request timed out", "TimeoutError");
}

export function abortRejectionReason(signal?: AbortSignal): unknown {
  return signal?.reason ?? new DOMException("Aborted", "AbortError");
}

/**
 * 等一个多方共享的在途请求：自己取消或超时只结束自己的等待，不取消共享请求本身，
 * 否则先来的调用方一离开，后来的全部跟着失败。
 */
export function waitForSharedRequest<T>(
  request: Promise<T>,
  signal?: AbortSignal,
  timeout?: number,
): Promise<T> {
  if (!signal && timeout === undefined) {
    return request;
  }
  const expired = timeout !== undefined && timeout <= 0;
  if (signal?.aborted || expired) {
    // 自己不等了，但共享请求可能只有这一个消费者：接住它的失败，避免未处理的拒绝。
    request.catch(() => undefined);
    return Promise.reject(signal?.aborted ? abortRejectionReason(signal) : createTimeoutError());
  }

  return new Promise<T>((resolve, reject) => {
    let timer: ReturnType<typeof globalThis.setTimeout> | undefined;
    const cleanup = () => {
      if (timer !== undefined) {
        globalThis.clearTimeout(timer);
      }
      signal?.removeEventListener("abort", onAbort);
    };
    const onAbort = () => {
      cleanup();
      reject(abortRejectionReason(signal));
    };

    signal?.addEventListener("abort", onAbort, { once: true });
    if (timeout !== undefined) {
      timer = globalThis.setTimeout(() => {
        cleanup();
        reject(createTimeoutError());
      }, timeout);
    }
    request.then(
      (value) => {
        cleanup();
        resolve(value);
      },
      (error) => {
        cleanup();
        reject(error);
      },
    );
  });
}

/** 已取消时原样重抛捕获到的错误，不让取消落进各处的降级/兜底分支。 */
export function rethrowIfAborted(signal: AbortSignal | undefined, error: unknown): void {
  if (signal?.aborted) {
    throw error;
  }
}
