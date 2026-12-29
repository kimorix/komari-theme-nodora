// IP 画像的数据结构与推断：原生/广播与网络类型推断、多源定位合并、汇总成一份画像。
// 数据源解析见 ipProfileSources.ts，本地缓存见 ipProfileCache.ts，网络请求见 ipProfileApi.ts。

import { cleanIp, ipFamily, type IpFamily } from "./ipAddress";
import type {
  IpapiParsed,
  IpinfoParsed,
  IpwhoisParsed,
  RipePrefixOverview,
} from "./ipProfileSources";

export type GeoSourceId = "ipinfo" | "ipwhois" | "ipapi" | "maxmind";
export type ProfileSourceId = GeoSourceId | "ripe" | "rir" | "ptr";

export const SOURCE_LABELS: Record<ProfileSourceId | "doh" | "asn", string> = {
  ripe: "RIPEstat",
  rir: "RIR 统计",
  maxmind: "GeoLite",
  ipinfo: "ipinfo",
  ipwhois: "ipwho.is",
  ipapi: "ipapi.co",
  ptr: "Cloudflare DNS",
  doh: "Cloudflare DNS",
  asn: "RIPEstat",
};

/** 地理位置四字段:国家码、国家、地区、城市;单源读数与多源合并结果共用。 */
interface GeoPlace {
  countryCode: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
}

export interface GeoReading extends GeoPlace {
  source: GeoSourceId;
}

/** 已宣告前缀三字段:覆盖该地址的前缀、是否已宣告、所属 RIR;RIPE 解析结果与画像共用。 */
export interface AnnouncedPrefix {
  /** 覆盖该地址的宣告前缀。 */
  prefix: string | null;
  announced: boolean | null;
  rir: string | null;
}

export interface IpProfile extends AnnouncedPrefix {
  ip: string;
  family: IpFamily;
  fetchedAt: number;
  asn: number | null;
  /** RIPEstat 的 AS 持有者，如 “CLOUDFLARENET - Cloudflare, Inc.”。 */
  asnHolder: string | null;
  /** 运营商/组织名（ipwho.is isp → ipapi org → ipinfo org）。 */
  org: string | null;
  domain: string | null;
  registeredCountry: string | null;
  ptr: string | null;
  anycast: boolean;
  geo: GeoReading[];
  /** 每个数据源是否成功，用于角落小字注明来源与降级。 */
  sources: Array<{ id: ProfileSourceId; ok: boolean }>;
}

// ---------------------------------------------------------------- 推断

type IpOriginType = "native" | "broadcast" | "anycast" | "unknown";

interface IpOrigin {
  type: IpOriginType;
  label: string;
  registered: string | null;
  located: string | null;
  detail: string;
}

/** 多数源的定位国家；票数相同时取先出现的（来源按可信度排序传入）。 */
function majorityCountry(geo: GeoReading[]): string | null {
  const votes = new Map<string, number>();
  for (const reading of geo) {
    if (!reading.countryCode) {
      continue;
    }
    votes.set(reading.countryCode, (votes.get(reading.countryCode) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestVotes = 0;
  for (const [code, count] of votes) {
    if (count > bestVotes) {
      best = code;
      bestVotes = count;
    }
  }
  return best;
}

/** 原生 = 注册国家与地理定位国家一致；广播 = 不一致（常见于跨国宣告的段）。 */
export function classifyOrigin(profile: Pick<IpProfile, "registeredCountry" | "geo" | "anycast">): IpOrigin {
  const registered = profile.registeredCountry;
  const located = majorityCountry(profile.geo);
  if (profile.anycast) {
    return { type: "anycast", label: "任播 IP", registered, located, detail: "该地址经任播网络在多地同时宣告" };
  }
  if (!registered || !located) {
    return { type: "unknown", label: "类型未知", registered, located, detail: "缺少注册国家或定位国家，无法判断" };
  }
  if (registered === located) {
    return { type: "native", label: "原生 IP", registered, located, detail: `注册国家与定位国家均为 ${registered}` };
  }
  return {
    type: "broadcast",
    label: "广播 IP",
    registered,
    located,
    detail: `注册在 ${registered}，定位在 ${located}`,
  };
}

type NetworkKind = "datacenter" | "isp" | "mobile" | "education" | "unknown";

interface NetworkGuess {
  kind: NetworkKind;
  label: string;
  /** 命中的关键词，供悬停说明“为什么这么推断”。 */
  reason: string | null;
}

const KIND_RULES: Array<{ kind: Exclude<NetworkKind, "unknown">; words: RegExp }> = [
  { kind: "education", words: /\b(universit(y|ies|at)|college|academ(y|ic)|education|school|cernet|research and education)\b/i },
  { kind: "mobile", words: /\b(mobile|mobil|wireless|cellular|lte|5g|gsm|t-mobile|vodafone|movil|celular)\b/i },
  {
    kind: "datacenter",
    words:
      /\b(host(ing|ed|er)?|cloud|data ?cent(er|re)|datacenter|server(s)?|vps|colo(cation)?|idc|cdn|compute|dedicated|amazon|aws|google|microsoft|azure|oracle|digitalocean|linode|akamai|vultr|choopa|constant|ovh|hetzner|contabo|alibaba|aliyun|tencent|huawei cloud|leaseweb|m247|cloudflare|fastly|it7|dmit|racknerd|colocrossing|psychz|quadranet|zenlayer|gcore|g-core|scaleway|netcup|bandwagon|kiwivm|buyvm|frantech|hostinger|ionos|upcloud|kamatera|lightsail|ec2)\b/i,
  },
  {
    kind: "isp",
    words:
      /\b(broadband|cable|fib(er|re)|dsl|adsl|ftth|telecom|telekom|telecommunications?|communications|comcast|verizon|at&t|charter|spectrum|cox|centurylink|china (telecom|unicom|mobile)|chinanet|unicom|kddi|softbank|ntt|bt|orange|telefonica|telstra|optus|rogers|bell|shaw|chunghwa|hinet|kt corp|sk broadband|pccw|hkbn|singtel|starhub|viettel|jio|airtel|residential|home)\b/i,
  },
];

const PTR_HINTS: Array<{ kind: Exclude<NetworkKind, "unknown">; words: RegExp }> = [
  { kind: "isp", words: /(dynamic|dyn|dhcp|pool|dsl|cable|ppp|broadband|fios|ftth|residential|home|cust(omer)?)[.-]/i },
  { kind: "datacenter", words: /(static|vps|server|srv|host|cloud|dedi|colo|compute|ec2|vm)[.-]/i },
];

const NETWORK_KIND_LABELS: Record<NetworkKind, string> = {
  datacenter: "数据中心",
  isp: "家宽 / ISP",
  mobile: "移动网络",
  education: "教育网",
  unknown: "未知网络",
};

/** 只凭名称关键词推断，界面上一律标“推断”。PTR 命名只在组织名无结论时参考。 */
export function inferNetworkKind(input: {
  asnHolder?: string | null;
  org?: string | null;
  domain?: string | null;
  ptr?: string | null;
}): NetworkGuess {
  const names = [input.asnHolder, input.org, input.domain].filter(Boolean).join(" | ");
  for (const rule of KIND_RULES) {
    const match = rule.words.exec(names);
    if (match) {
      return { kind: rule.kind, label: NETWORK_KIND_LABELS[rule.kind], reason: match[0] };
    }
  }
  const ptr = input.ptr ?? "";
  for (const rule of PTR_HINTS) {
    const match = rule.words.exec(ptr);
    if (match) {
      return { kind: rule.kind, label: NETWORK_KIND_LABELS[rule.kind], reason: `PTR ${match[1]}` };
    }
  }
  return { kind: "unknown", label: NETWORK_KIND_LABELS.unknown, reason: null };
}

interface MergedGeo extends GeoPlace {
  sources: GeoSourceId[];
}

function placeKey(value: string | null) {
  return (value ?? "").toLowerCase().replace(/[^a-z0-9\u4e00-\u9fff]/g, "");
}

/**
 * 按“国家 + 城市”合并各源的定位：城市缺失的读数并入同国的那组，
 * 这样 GeoLite 只给国家时不会单独多出一行。
 */
export function mergeGeo(geo: GeoReading[]): MergedGeo[] {
  const groups: MergedGeo[] = [];
  const newGroup = (reading: GeoReading, city: string | null): MergedGeo => ({
    countryCode: reading.countryCode,
    country: reading.country,
    region: reading.region,
    city,
    sources: [reading.source],
  });
  const known = geo.filter((reading) => reading.countryCode);
  const withCity = known.filter((reading) => reading.city);
  const withoutCity = known.filter((reading) => !reading.city);
  for (const reading of withCity) {
    const group = groups.find(
      (item) => item.countryCode === reading.countryCode && placeKey(item.city) === placeKey(reading.city),
    );
    if (group) {
      group.sources.push(reading.source);
      group.region ??= reading.region;
      group.country ??= reading.country;
    } else {
      groups.push(newGroup(reading, reading.city));
    }
  }
  for (const reading of withoutCity) {
    const group = groups.find((item) => item.countryCode === reading.countryCode);
    if (group) {
      group.sources.push(reading.source);
    } else {
      groups.push(newGroup(reading, null));
    }
  }
  return groups.sort((a, b) => b.sources.length - a.sources.length);
}

/** 汇总各源结果成一份画像；任何一个源缺席都只是少几个字段。 */
export function assembleProfile(input: {
  ip: string;
  fetchedAt: number;
  ripe: RipePrefixOverview | null;
  rirCountry: string | null;
  maxmind: GeoReading | null;
  ipinfo: IpinfoParsed | null;
  ipwhois: IpwhoisParsed | null;
  ipapi: IpapiParsed | null;
  ptr: string | null;
  ok: Partial<Record<ProfileSourceId, boolean>>;
}): IpProfile {
  const ip = cleanIp(input.ip);
  const family = ipFamily(ip) ?? 4;
  const geo = [input.ipinfo?.geo, input.ipwhois?.geo, input.ipapi?.geo, input.maxmind].filter(
    (reading): reading is GeoReading => Boolean(reading),
  );
  const order: ProfileSourceId[] = ["ripe", "rir", "ipinfo", "ipwhois", "ipapi", "maxmind", "ptr"];
  return {
    ip,
    family,
    fetchedAt: input.fetchedAt,
    asn: input.ripe?.asn ?? input.ipwhois?.asn ?? input.ipapi?.asn ?? input.ipinfo?.asn ?? null,
    asnHolder: input.ripe?.holder ?? null,
    org: input.ipwhois?.isp ?? input.ipapi?.org ?? input.ipinfo?.org ?? input.ipwhois?.org ?? null,
    domain: input.ipwhois?.domain ?? null,
    prefix: input.ripe?.prefix ?? input.ipapi?.network ?? null,
    announced: input.ripe?.announced ?? null,
    rir: input.ripe?.rir ?? null,
    registeredCountry: input.rirCountry,
    ptr: input.ptr ?? input.ipinfo?.hostname ?? null,
    anycast: input.ipinfo?.anycast === true,
    geo,
    sources: order.map((id) => ({ id, ok: input.ok[id] === true })),
  };
}
