// 各公开数据源（RIPEstat / ipinfo / ipwho.is / ipapi.co / DoH）响应的解析：字段缺失或类型不对一律当作没有。

import { isRecord } from "@/utils/guards";
import type { AnnouncedPrefix, GeoReading } from "./ipProfileModel";

function toRecord(value: unknown): Record<string, unknown> | null {
  return isRecord(value) ? value : null;
}

function str(value: unknown): string | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return String(value);
  }
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function countryCode(value: unknown): string | null {
  const code = str(value)?.toUpperCase() ?? null;
  return code && /^[A-Z]{2}$/.test(code) && code !== "ZZ" && code !== "EU" ? code : null;
}

function asnNumber(value: unknown): number | null {
  const match = /(\d{1,10})/.exec(String(value ?? ""));
  if (!match) {
    return null;
  }
  const number = Number(match[1]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

/** “AS13335 Cloudflare, Inc.” → “Cloudflare, Inc.” */
function stripAsPrefix(value: string | null): string | null {
  if (!value) {
    return null;
  }
  return value.replace(/^AS\d+\s+/i, "").trim() || null;
}

const RIR_RE = /\b(APNIC|ARIN|RIPE(?:\s*NCC)?|LACNIC|AFRINIC)\b/i;

export function parseRir(text: string | null | undefined): string | null {
  const match = RIR_RE.exec(String(text ?? ""));
  if (!match) {
    return null;
  }
  const rir = match[1].toUpperCase().replace(/\s+/g, " ");
  return rir.startsWith("RIPE") ? "RIPE NCC" : rir;
}

export interface RipePrefixOverview extends AnnouncedPrefix {
  asn: number | null;
  holder: string | null;
}

/** RIPEstat 信封：payload.data 必须是对象才取用；三处 RIPE 解析共用。 */
function ripeData(payload: unknown): Record<string, unknown> | null {
  return toRecord(toRecord(payload)?.data);
}

export function parseRipePrefixOverview(payload: unknown): RipePrefixOverview | null {
  const data = ripeData(payload);
  if (!data) {
    return null;
  }
  const asns = Array.isArray(data.asns) ? data.asns.map(toRecord).filter(Boolean) : [];
  const first = asns[0] ?? null;
  const block = toRecord(data.block);
  return {
    asn: first ? asnNumber(first.asn) : null,
    holder: first ? str(first.holder) : null,
    prefix: str(data.resource),
    announced: typeof data.announced === "boolean" ? data.announced : null,
    rir: parseRir(str(block?.desc)) ?? parseRir(str(block?.name)),
  };
}

/** RIPEstat located_resources 条目;rir 国家与 maxmind 定位共用同一取法。 */
function ripeLocatedResources(payload: unknown): unknown[] {
  const data = ripeData(payload);
  return Array.isArray(data?.located_resources) ? data.located_resources : [];
}

export function parseRipeRirCountry(payload: unknown): string | null {
  for (const entry of ripeLocatedResources(payload)) {
    const code = countryCode(toRecord(entry)?.location);
    if (code) {
      return code;
    }
  }
  return null;
}

export function parseRipeMaxmind(payload: unknown): GeoReading | null {
  for (const entry of ripeLocatedResources(payload)) {
    const locations = toRecord(entry)?.locations;
    if (!Array.isArray(locations)) {
      continue;
    }
    // 取覆盖比例最大的那条
    const best = locations
      .map(toRecord)
      .filter((item): item is Record<string, unknown> => Boolean(item))
      .sort((a, b) => Number(b.covered_percentage ?? 0) - Number(a.covered_percentage ?? 0))[0];
    if (!best) {
      continue;
    }
    const code = countryCode(best.country);
    if (!code) {
      return { source: "maxmind", countryCode: null, country: null, region: null, city: null };
    }
    return { source: "maxmind", countryCode: code, country: null, region: null, city: str(best.city) };
  }
  return null;
}

/** 各数据源解析结果共有的地理 + 组织 + ASN 三字段。 */
interface ParsedIpGeo {
  geo: GeoReading;
  org: string | null;
  asn: number | null;
}

export interface IpinfoParsed extends ParsedIpGeo {
  hostname: string | null;
  anycast: boolean;
}

export function parseIpinfo(payload: unknown): IpinfoParsed | null {
  const data = toRecord(payload);
  if (!data || data.bogon === true || data.error) {
    return null;
  }
  const org = str(data.org);
  return {
    geo: {
      source: "ipinfo",
      countryCode: countryCode(data.country),
      country: null,
      region: str(data.region),
      city: str(data.city),
    },
    org: stripAsPrefix(org),
    asn: org && /^AS\d+/i.test(org) ? asnNumber(org) : null,
    hostname: str(data.hostname),
    anycast: data.anycast === true,
  };
}

export interface IpwhoisParsed extends ParsedIpGeo {
  isp: string | null;
  domain: string | null;
}

export function parseIpwhois(payload: unknown): IpwhoisParsed | null {
  const data = toRecord(payload);
  if (!data || data.success === false) {
    return null;
  }
  const connection = toRecord(data.connection);
  return {
    geo: {
      source: "ipwhois",
      countryCode: countryCode(data.country_code),
      country: str(data.country),
      region: str(data.region),
      city: str(data.city),
    },
    isp: str(connection?.isp),
    org: str(connection?.org),
    asn: asnNumber(connection?.asn),
    domain: str(connection?.domain),
  };
}

export interface IpapiParsed extends ParsedIpGeo {
  network: string | null;
}

export function parseIpapi(payload: unknown): IpapiParsed | null {
  const data = toRecord(payload);
  if (!data || data.error === true || data.reserved === true) {
    return null;
  }
  return {
    geo: {
      source: "ipapi",
      countryCode: countryCode(data.country_code ?? data.country),
      country: str(data.country_name),
      region: str(data.region),
      city: str(data.city),
    },
    org: str(data.org),
    asn: asnNumber(data.asn),
    network: str(data.network),
  };
}

/**
 * DNS-over-HTTPS JSON 的 PTR 答案，带查询成败：
 * - Status 0（NOERROR）：有 PTR 取第一条 type 12，无答案即确实无记录（ok:true, ptr:null）；
 * - Status 3（NXDOMAIN）：确实无记录（ok:true, ptr:null）；
 * - Status 2（SERVFAIL）/ 5（REFUSED）/ 其他非 0 状态或畸形响应：查询失败（ok:false），
 *   调用方必须按失败格（!）显示，绝不能当成“无 PTR”的干净格，更不能以无记录形式缓存。
 */
interface DohPtrResult {
  ok: boolean;
  ptr: string | null;
}

export function parseDohPtrResult(payload: unknown): DohPtrResult {
  const data = toRecord(payload);
  if (!data) {
    return { ok: false, ptr: null };
  }
  const status = data.Status;
  if (status === 0) {
    if (!Array.isArray(data.Answer)) {
      return { ok: true, ptr: null };
    }
    for (const answer of data.Answer) {
      const record = toRecord(answer);
      if (record?.type === 12) {
        const value = str(record.data);
        if (value) {
          return { ok: true, ptr: value.replace(/\.$/, "") };
        }
      }
    }
    return { ok: true, ptr: null };
  }
  if (status === 3) {
    return { ok: true, ptr: null };
  }
  return { ok: false, ptr: null };
}

export function parseAnnouncedPrefixCount(payload: unknown): { v4: number; v6: number } | null {
  const data = ripeData(payload);
  if (!data || !Array.isArray(data.prefixes)) {
    return null;
  }
  let v4 = 0;
  let v6 = 0;
  for (const entry of data.prefixes) {
    const prefix = str(toRecord(entry)?.prefix);
    if (!prefix) {
      continue;
    }
    if (prefix.includes(":")) {
      v6 += 1;
    } else {
      v4 += 1;
    }
  }
  return { v4, v6 };
}
