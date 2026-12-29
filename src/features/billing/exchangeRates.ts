import { fetchWithTimeout } from "@/utils/abort";
import { isRecord } from "@/utils/guards";
import { isFiniteNumber, isPositiveNumber } from "@/utils/numbers";
import { HOUR_MS } from "@/utils/time";

const COST_TARGET_CURRENCY = "CNY";
export const DEFAULT_COST_RATE_API_URL = "https://api.frankfurter.dev/v2/rates?base=USD";
const RATE_CACHE_TTL_MS = HOUR_MS;
// Legacy key retained so existing users keep their cached exchange rates after the rename.
const RATE_CACHE_KEY_PREFIX = "komaritheme:cost-rates:";
const RATE_REQUEST_TIMEOUT_MS = 10_000;

const CURRENCY_ALIASES: Record<string, string> = {
  "$": "USD",
  "US$": "USD",
  "$US": "USD",
  "USD$": "USD",
  "$USD": "USD",
  USD: "USD",
  "美元": "USD",
  "美金": "USD",
  "€": "EUR",
  EUR: "EUR",
  "欧元": "EUR",
  "￥": "CNY",
  "¥": "CNY",
  CNY: "CNY",
  RMB: "CNY",
  "CN¥": "CNY",
  "人民币": "CNY",
  "元": "CNY",
  "HK$": "HKD",
  HKD: "HKD",
  "港币": "HKD",
  "港元": "HKD",
  "NT$": "TWD",
  TWD: "TWD",
  "台币": "TWD",
  "新台币": "TWD",
  JPY: "JPY",
  "JP¥": "JPY",
  "日元": "JPY",
  "円": "JPY",
  "£": "GBP",
  GBP: "GBP",
  "英镑": "GBP",
  "S$": "SGD",
  SGD: "SGD",
  "新币": "SGD",
  "新加坡元": "SGD",
  "A$": "AUD",
  "AU$": "AUD",
  AUD: "AUD",
  "澳元": "AUD",
  "C$": "CAD",
  "CA$": "CAD",
  CAD: "CAD",
  "加元": "CAD",
};

interface ExchangeRateData {
  rates: Record<string, number>;
  time: number;
}

export function isCostRateApiUrlValid(value: string): boolean {
  try {
    const { protocol } = new URL(value);
    return protocol === "http:" || protocol === "https:";
  } catch {
    return false;
  }
}

export function normalizeCostRateApiUrl(value: unknown): string {
  const raw = typeof value === "string" ? value.trim() : "";
  // 空值或非 http(s) 时回退到默认端点,免得坏掉的持久化设置进到 fetch()(那样每个周期都会抛错)。
  return raw && isCostRateApiUrlValid(raw) ? raw : DEFAULT_COST_RATE_API_URL;
}

function currencyCode(value: unknown) {
  const raw = String(value ?? "").trim();
  // 未设置的货币默认按运营者的目标货币(CNY)算,而不是 USD——默认成 USD 会让没填货币、按 CNY 定价的
  // 节点在总额和剩余价值里被悄悄乘上 USD 汇率(约 7 倍)。
  if (!raw) {
    return COST_TARGET_CURRENCY;
  }

  const key = raw.toUpperCase().replace(/\s+/g, "").replace("＄", "$");
  return CURRENCY_ALIASES[key] || (/^[A-Z]{3}$/.test(key) ? key : "");
}

/**
 * 汇率缓存键只拼域名+路径:完整 URL 可能含查询参数/凭证(如 ?token=…),
 * 拼进键名会以明文进 localStorage 键名并随每次请求发出。改键后旧缓存读不
 * 到是可接受的(重查一次);同域名+路径、不同查询参数的 URL 会共用一个缓存
 * 项,有效期只有 1 小时,且同一时间只生效一个配置 URL,影响有限。
 */
function rateCacheKey(rateApiUrl: string): string {
  try {
    const { origin, pathname } = new URL(rateApiUrl);
    return `${RATE_CACHE_KEY_PREFIX}${origin}${pathname}`;
  } catch {
    // 非法 URL 走不到这里(normalize 已回退默认),兜底拼原文。
    return `${RATE_CACHE_KEY_PREFIX}${rateApiUrl}`;
  }
}

/** 缓存条目距今多久；结构损坏或时间在未来时返回 null。 */
function rateCacheAge(cached: unknown, now = Date.now()): number | null {
  if (!isRecord(cached) || !isFiniteNumber(cached.time)) {
    return null;
  }
  const age = now - cached.time;
  return age >= 0 ? age : null;
}

function parseRateCacheEntry(raw: string | null): unknown {
  try {
    return JSON.parse(raw || "null") as unknown;
  } catch {
    // 损坏的缓存按“没有缓存”处理，调用方会重新请求并覆盖它。
    return null;
  }
}

/** 该条目是否已过期/损坏（写缓存时顺手清扫同前缀旧条目用）。 */
function isExpiredRateCacheEntry(raw: string | null): boolean {
  const age = rateCacheAge(parseRateCacheEntry(raw));
  return age == null || age >= RATE_CACHE_TTL_MS;
}

function readRateCache(cacheKey: string, allowExpired = false): ExchangeRateData | null {
  try {
    const raw = localStorage.getItem(cacheKey);
    if (raw == null) {
      return null;
    }
    const cached = parseRateCacheEntry(raw);
    const usable = allowExpired ? rateCacheAge(cached) != null : !isExpiredRateCacheEntry(raw);
    if (!usable) {
      // 过期/无效条目不残留（allowExpired 的兜底读不删，调用方还指望它救急）。
      if (!allowExpired) {
        removeRateCacheEntry(cacheKey);
      }
      return null;
    }
    const record = cached as Record<string, unknown> & { time: number };
    return { ...parseRatePayload(record), time: record.time };
  } catch {
    // localStorage 不可用或缓存缺目标货币：当作没有缓存，走网络。
    return null;
  }
}

/** 删单条汇率缓存；localStorage 不可用或 mock 缺该方法时静默跳过。 */
function removeRateCacheEntry(cacheKey: string) {
  try {
    localStorage.removeItem(cacheKey);
  } catch {
    // 删不掉也不影响本次返回
  }
}

/** 清掉同前缀里已过期的其他条目，避免站长一改汇率源、旧键永久残留。 */
function sweepExpiredRateCache(currentKey: string) {
  if (typeof localStorage.length !== "number" || typeof localStorage.key !== "function") {
    return;
  }
  for (let index = localStorage.length - 1; index >= 0; index -= 1) {
    const key = localStorage.key(index);
    const isOther = key != null && key.startsWith(RATE_CACHE_KEY_PREFIX) && key !== currentKey;
    if (isOther && isExpiredRateCacheEntry(localStorage.getItem(key))) {
      removeRateCacheEntry(key);
    }
  }
}

function writeRateCache(cacheKey: string, data: ExchangeRateData) {
  try {
    sweepExpiredRateCache(cacheKey);
    localStorage.setItem(cacheKey, JSON.stringify(data));
  } catch {
    // React Query 在当前页面会话里仍把最新值留在内存中。
  }
}

/** 汇率接口的两种返回：`[{ quote, rate }]` 列表，或 `{ rates: { CNY: 7.1 } }`。 */
function listRatePairs(payload: unknown): Array<readonly [unknown, unknown]> {
  if (Array.isArray(payload)) {
    return payload.filter(isRecord).map((item) => [item.quote, item.rate] as const);
  }
  return isRecord(payload) && isRecord(payload.rates) ? Object.entries(payload.rates) : [];
}

function parseRatePayload(payload: unknown): Pick<ExchangeRateData, "rates"> {
  const rates: Record<string, number> = { USD: 1 };
  for (const [quote, value] of listRatePairs(payload)) {
    const rate = Number(value);
    if (typeof quote === "string" && isPositiveNumber(rate)) {
      rates[quote.toUpperCase()] = rate;
    }
  }
  if (!rates[COST_TARGET_CURRENCY]) {
    throw new Error("target rate missing");
  }
  return { rates };
}

interface ExchangeRateRequestOptions {
  signal?: AbortSignal;
  ignoreCache?: boolean;
}

export async function getExchangeRates(
  rateApiUrl: string,
  options: ExchangeRateRequestOptions = {},
): Promise<ExchangeRateData> {
  const cacheKey = rateCacheKey(rateApiUrl);
  const cached = options.ignoreCache ? null : readRateCache(cacheKey);
  if (cached) {
    return cached;
  }

  try {
    const payload = await fetchWithTimeout(
      rateApiUrl,
      { cache: "no-store", signal: options.signal },
      RATE_REQUEST_TIMEOUT_MS,
      async (response): Promise<unknown> => {
        if (!response.ok) {
          throw new Error(`rate http ${response.status}`);
        }
        return response.json();
      },
    );

    const parsed = parseRatePayload(payload);
    const data: ExchangeRateData = {
      ...parsed,
      time: Date.now(),
    };
    writeRateCache(cacheKey, data);
    return data;
  } catch (error) {
    if (options.signal?.aborted) {
      throw error;
    }
    const old = readRateCache(cacheKey, true);
    if (old) {
      return old;
    }
    throw error;
  }
}

export function convertToCny(
  amount: number,
  currency: unknown,
  rates: Record<string, number>,
) {
  const code = currencyCode(currency);
  if (!code) {
    return null;
  }
  if (code === COST_TARGET_CURRENCY) {
    return amount;
  }
  if (!rates[code] || !rates[COST_TARGET_CURRENCY]) {
    return null;
  }
  return (amount / rates[code]) * rates[COST_TARGET_CURRENCY];
}

