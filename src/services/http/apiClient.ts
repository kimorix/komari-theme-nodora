import { z } from "zod";
import { getRpc2Client } from "@/services/rpc/rpc2Client";
import { fetchWithTimeout } from "@/utils/abort";
import { fetchPreferringEarly } from "@/utils/earlyRequests";

// HTTP / RPC 请求的公共底座：超时、信封解析、schema 校验、错误类型与降级提示。

const ApiEnvelope = z
  .object({
    status: z.string().optional(),
    message: z.string().optional(),
    data: z.unknown().optional(),
  })
  .loose();

// 普通 HTTP GET(/api/nodes、/api/public、load/ping 兜底)自身没有传输超时,
// 在这里统一兜底,half-open socket 能快速失败而不是无限挂住调用方。
export const DEFAULT_API_TIMEOUT_MS = 12_000;
export const JSON_CONTENT_TYPE = "application/json";
export interface ApiCallOptions {
  signal?: AbortSignal;
  timeout?: number;
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly path: string,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

/** 未登录或权限被撤销；页面据此退出管理视图，而不是提示重试。 */
export function isAuthError(error: unknown): boolean {
  return error instanceof ApiRequestError && (error.status === 401 || error.status === 403);
}

async function readApiJson(resp: Response, path: string): Promise<{ status: number; json: unknown }> {
  if (!resp.ok) {
    throw new ApiRequestError(`Request ${path} failed: ${resp.status}`, resp.status, path);
  }
  try {
    return { status: resp.status, json: await resp.json() };
  } catch (error) {
    // 只有解析失败才算坏响应；读取中途的超时/取消/断网原样抛出，保住取消语义。
    if (!(error instanceof SyntaxError)) {
      throw error;
    }
    // 空体/HTML 错误页会让 resp.json() 抛 SyntaxError：包成 ApiRequestError
    // （带状态码与 URL），否则 queryClient 的 4xx 不重试规则识别不到它，
    // 且裸 SyntaxError 会把排查引向“返回体格式”而非真正的后端错误。
    throw new ApiRequestError(
      `Request ${path} failed: invalid JSON response (${resp.status})`,
      resp.status,
      path,
    );
  }
}

export async function apiGet<T>(
  path: string,
  schema: z.ZodType<T>,
  options?: { signal?: AbortSignal; timeout?: number },
): Promise<T> {
  const { status, json } = await fetchWithTimeout(
    path,
    {
      credentials: "include",
      headers: { Accept: JSON_CONTENT_TYPE },
    },
    options?.timeout ?? DEFAULT_API_TIMEOUT_MS,
    (resp) => readApiJson(resp, path),
    options?.signal,
    (input, init) => fetchPreferringEarly(path, input, init),
  );
  const envelopeResult = ApiEnvelope.safeParse(json);
  if (envelopeResult.success) {
    const envelope = envelopeResult.data;
    if (envelope.status?.toLowerCase() === "error") {
      throw new ApiRequestError(
        envelope.message || `Request ${path} failed`,
        status,
        path,
      );
    }
    if (Object.prototype.hasOwnProperty.call(envelope, "data")) {
      const dataResult = schema.safeParse(envelope.data);
      if (dataResult.success) {
        return dataResult.data;
      }
      throw new Error(
        `Schema mismatch on ${path}: envelope=${dataResult.error.issues[0]?.message ?? ""}`,
      );
    }
  }
  const rawResult = schema.safeParse(json);
  if (rawResult.success) {
    return rawResult.data;
  }
  // 两种解析错误都抛出来:enveloped 接口看 envelope 错误,裸 array/object 接口看 raw
  // 错误,而这里无法判断接口本该返回哪种结构。
  throw new Error(
    `Schema mismatch on ${path}: envelope=${
      envelopeResult.success ? "" : envelopeResult.error.issues[0]?.message ?? ""
    }; raw=${rawResult.error.issues[0]?.message ?? ""}`,
  );
}

export async function rpcCall<T>(
  method: string,
  params: Record<string, unknown>,
  schema: z.ZodType<T>,
  options?: { timeout?: number; signal?: AbortSignal },
): Promise<T> {
  const payload = await getRpc2Client().call(method, params, options);
  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(
      `Schema mismatch on rpc:${method}: ${parsed.error.issues[0]?.message ?? ""}`,
    );
  }
  return parsed.data;
}

// 丢掉单条解析失败的记录,而不是让整个数组抛错。否则一条坏记录会让 RPC normalize
// 抛错,调用方捕获后兜底到完整 HTTP 请求 —— 一条坏数据就变成每次轮询都 RPC + HTTP
// 双重拉取。
export function parseArrayLenient<S extends z.ZodType>(schema: S, value: unknown): z.infer<S>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const out: z.infer<S>[] = [];
  for (const item of value) {
    const parsed = schema.safeParse(item);
    if (parsed.success) {
      out.push(parsed.data);
    }
  }
  return out;
}

// 降级链全程静默会让「长期走兼容路径」与「一切正常」无法区分,每类降级警告一次。
const degradeWarned = new Set<string>();
export function warnDegradedOnce(key: string, message: string) {
  if (degradeWarned.has(key)) {
    return;
  }
  degradeWarned.add(key);
  console.warn(`[Nodora] ${message}`);
}

export function requestDeadline(timeout?: number) {
  return typeof timeout === "number" && Number.isFinite(timeout)
    ? Date.now() + Math.max(0, timeout)
    : null;
}

export function remainingRequestTimeout(deadline: number | null) {
  return deadline == null ? undefined : Math.max(0, deadline - Date.now());
}
