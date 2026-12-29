import { describe, expect, it, vi } from "vitest";
import {
  buildSegmentActiveAnnouncement,
  buildSegmentDoneAnnouncement,
  countSegmentKinds,
  countSegmentLetters,
  decodeSegmentGrid,
  encodeSegmentGrid,
  readIpProfileThirdPartyEnabled,
  removeSegmentCache,
  segmentCacheKey,
  shouldCacheSegmentGrid,
  writeIpProfileThirdPartyEnabled,
  segmentCellKind,
  segmentCellLetter,
  segmentGridCacheKey,
  SEGMENT_GRID_CACHE_MAX_FAILED,
  segmentHosts,
  segmentPositionInPrefix,
  IP_PROFILE_CACHE_PREFIX,
  IP_PROFILE_FAILURE_TTL_MS,
  IP_PROFILE_PARTIAL_TTL_MS,
  IP_PROFILE_THIRD_PARTY_KEY,
  IP_PROFILE_TTL_MS,
  removeExpiredCacheEntries,
  isCompleteIpProfile,
  assembleProfile,
  classifyOrigin,
  inferNetworkKind,
  ipFamily,
  isProfileableIp,
  mergeGeo,
  parseAnnouncedPrefixCount,
  parseDohPtrResult,
  parseIpapi,
  parseIpinfo,
  parseIpwhois,
  parseRipeMaxmind,
  parseRipePrefixOverview,
  parseRipeRirCountry,
  parseRir,
  prefixSizeLabel,
  profileCacheKey,
  profileFailureCacheKey,
  pruneExpiredIpProfileCache,
  ptrQueryName,
  readCached,
  readFailureCached,
  restoreProfileFromCache,
  sanitizeProfileForCache,
  sanitizeSegmentForCache,
  segmentOf,
  writeCached,
} from "@/utils/ipProfile";
import { expandIpv6, normalizeIpForKey } from "@/utils/ipAddress";
import { classifyPtr, hashForCacheKey, sha256Hex } from "@/utils/ipProfileSegment";
import { mapLimit } from "@/utils/mapLimit";

class MemoryStorage implements Storage {
  private map = new Map<string, string>();
  get length() {
    return this.map.size;
  }
  clear() {
    this.map.clear();
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  setItem(key: string, value: string) {
    this.map.set(key, value);
  }
}

describe("地址", () => {
  it("识别 IPv4 / IPv6 与非法值", () => {
    expect(ipFamily("1.1.1.1")).toBe(4);
    expect(ipFamily("[2606:4700:4700::1111]")).toBe(6);
    expect(ipFamily("::ffff:1.2.3.4")).toBe(6);
    expect(ipFamily("1.2.*.*")).toBeNull();
    expect(ipFamily("256.1.1.1")).toBeNull();
    expect(ipFamily("1::2::3")).toBeNull();
  });

  it("展开 IPv6", () => {
    expect(expandIpv6("2001:db8::1")).toEqual(["2001", "0db8", "0000", "0000", "0000", "0000", "0000", "0001"]);
    expect(expandIpv6("::")).toEqual(Array(8).fill("0000"));
  });

  it("内网、打码、空值不给画像入口", () => {
    expect(isProfileableIp("8.8.8.8")).toBe(true);
    expect(isProfileableIp("2606:4700::1111")).toBe(true);
    for (const value of ["", null, "10.0.0.1", "192.168.1.2", "172.20.0.1", "100.64.0.1", "127.0.0.1", "fe80::1", "fd00::1", "::1", "1.2.*.*"]) {
      expect(isProfileableIp(value)).toBe(false);
    }
  });

  it("反向解析名与 C 段", () => {
    expect(ptrQueryName("1.2.3.4")).toBe("4.3.2.1.in-addr.arpa");
    expect(ptrQueryName("2001:db8::1")).toBe(
      "1.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.0.8.b.d.0.1.0.0.2.ip6.arpa",
    );
    expect(segmentOf("203.0.113.21")).toBe("203.0.113.0/24");
    expect(segmentOf("2606:4700:4700::1111")).toBe("2606:4700:4700::/48");
  });

  it("前缀规模", () => {
    expect(prefixSizeLabel("1.1.1.0/24")).toBe("256 个地址");
    expect(prefixSizeLabel("203.0.112.0/22")).toBe("1,024 个地址");
    expect(prefixSizeLabel("2606:4700:4700::/48")).toBe("2¹⁶ 个 /64");
    expect(prefixSizeLabel("2001:db8::/32")).toBe("2³² 个 /64");
    expect(prefixSizeLabel(null)).toBeNull();
  });
});

describe("数据源解析", () => {
  it("RIPEstat prefix-overview / rir / maxmind", () => {
    const overview = parseRipePrefixOverview({
      data: {
        announced: true,
        asns: [{ asn: 13335, holder: "CLOUDFLARENET - Cloudflare, Inc." }],
        resource: "1.1.1.0/24",
        block: { resource: "1.0.0.0/8", desc: "APNIC (Status: ALLOCATED)", name: "IANA IPv4 Address Space Registry" },
      },
    });
    expect(overview).toEqual({
      asn: 13335,
      holder: "CLOUDFLARENET - Cloudflare, Inc.",
      prefix: "1.1.1.0/24",
      announced: true,
      rir: "APNIC",
    });
    expect(parseRir("Designated to ARIN on 03 October 2006")).toBe("ARIN");
    expect(parseRir("RIPE NCC")).toBe("RIPE NCC");
    expect(parseRipeRirCountry({ data: { located_resources: [{ resource: "1.1.1.0/24", location: "AU" }] } })).toBe("AU");
    expect(
      parseRipeMaxmind({
        data: { located_resources: [{ locations: [{ country: "?", city: "", covered_percentage: 100 }] }] },
      }),
    ).toMatchObject({ countryCode: null });
    expect(
      parseRipeMaxmind({
        data: { located_resources: [{ locations: [{ country: "DE", city: "Falkenstein", covered_percentage: 100 }] }] },
      }),
    ).toMatchObject({ source: "maxmind", countryCode: "DE", city: "Falkenstein" });
  });

  it("ipinfo / ipwho.is / ipapi.co，错误响应返回 null", () => {
    const info = parseIpinfo({
      ip: "1.1.1.1",
      hostname: "one.one.one.one",
      city: "Brisbane",
      region: "Queensland",
      country: "AU",
      org: "AS13335 Cloudflare, Inc.",
      anycast: true,
    });
    expect(info).toMatchObject({ org: "Cloudflare, Inc.", asn: 13335, hostname: "one.one.one.one", anycast: true });
    expect(info?.geo).toMatchObject({ countryCode: "AU", city: "Brisbane" });
    expect(parseIpinfo({ ip: "10.0.0.1", bogon: true })).toBeNull();

    const who = parseIpwhois({
      success: true,
      country: "Australia",
      country_code: "AU",
      region: "Queensland",
      city: "Brisbane",
      connection: { asn: 13335, org: "Apnic Research", isp: "Cloudflare, Inc.", domain: "cloudflare.com" },
    });
    expect(who).toMatchObject({ isp: "Cloudflare, Inc.", asn: 13335, domain: "cloudflare.com" });
    expect(parseIpwhois({ success: false, message: "Reserved range" })).toBeNull();

    expect(parseIpapi({ country_code: "AU", city: "Sydney", asn: "AS13335", org: "Cloudflare, Inc.", network: "1.1.1.0/24" }))
      .toMatchObject({ asn: 13335, network: "1.1.1.0/24", geo: { countryCode: "AU", city: "Sydney" } });
    expect(parseIpapi({ error: true, reason: "RateLimited" })).toBeNull();
  });

  it("宣告前缀计数", () => {
    expect(
      parseAnnouncedPrefixCount({ data: { prefixes: [{ prefix: "1.1.1.0/24" }, { prefix: "2606:4700::/32" }, { prefix: "1.0.0.0/24" }] } }),
    ).toEqual({ v4: 2, v6: 1 });
    expect(parseAnnouncedPrefixCount({})).toBeNull();
  });

  it("DoH 返回码区分：只有 NOERROR / NXDOMAIN 算查到结论，SERVFAIL / REFUSED 等算查询失败", () => {
    // NOERROR 有记录 / 无答案都是“查到了”：ok:true
    expect(parseDohPtrResult({ Status: 0, Answer: [{ type: 12, data: "one.one.one.one." }] })).toEqual({
      ok: true,
      ptr: "one.one.one.one",
    });
    expect(parseDohPtrResult({ Status: 0 })).toEqual({ ok: true, ptr: null });
    expect(parseDohPtrResult({ Status: 0, Answer: [{ type: 5, data: "x." }] })).toEqual({ ok: true, ptr: null });
    // NXDOMAIN 确实无记录：ok:true、ptr:null（干净格）
    expect(parseDohPtrResult({ Status: 3 })).toEqual({ ok: true, ptr: null });
    // SERVFAIL / REFUSED / 其他非 0 状态 / 畸形响应：查询失败，绝不能当成无 PTR
    for (const payload of [{ Status: 2 }, { Status: 5 }, { Status: 1 }, { Status: 4 }, { Status: 9 }, {}, null, "x"]) {
      expect(parseDohPtrResult(payload)).toEqual({ ok: false, ptr: null });
    }
  });

  it("DoH 查询失败的格子进缓存仍是失败态、不是干净格", () => {
    const failed = { ok: false, ptr: null };
    const none = { ok: true, ptr: null };
    // 格子分类：失败 → unknown（显示 !），无记录 → none（干净格）
    expect(segmentCellKind(5, "1.2.3.5", failed)).toBe("unknown");
    expect(segmentCellLetter("unknown", null)).toBe("!");
    expect(segmentCellKind(5, "1.2.3.5", none)).toBe("none");
    expect(segmentCellLetter("none", null)).toBeNull();
    // 缓存编码（927 新形 {cells, failed}）：失败格 cells 为 null 且进 failed，
    // 解码回来是 undefined 待补扫（不是干净格）；无记录格 cells 为 null，
    // 解码回来仍是 ok:true。
    const grid = Array.from({ length: 256 }, (_, i) => (i === 5 ? failed : i === 6 ? none : { ok: true, ptr: null }));
    const encoded = encodeSegmentGrid(grid);
    expect(encoded.cells[5]).toBeNull();
    expect(encoded.cells[6]).toBeNull();
    expect(encoded.failed).toEqual([5]);
    const decoded = decodeSegmentGrid(JSON.parse(JSON.stringify(encoded)));
    expect(decoded?.[5]).toBeUndefined();
    expect(decoded?.[6]).toEqual(none);
    expect(decoded).toHaveLength(256);
  });
});

describe("推断", () => {
  const geo = (source: "ipinfo" | "ipwhois" | "ipapi" | "maxmind", countryCode: string | null, city: string | null = null) => ({
    source,
    countryCode,
    country: null,
    region: null,
    city,
  });

  it("原生 / 广播 / 任播 / 未知", () => {
    expect(classifyOrigin({ registeredCountry: "JP", geo: [geo("ipinfo", "JP"), geo("ipapi", "JP")], anycast: false }).type).toBe("native");
    const broadcast = classifyOrigin({
      registeredCountry: "US",
      geo: [geo("ipinfo", "SG"), geo("ipwhois", "SG"), geo("maxmind", "US")],
      anycast: false,
    });
    expect(broadcast).toMatchObject({ type: "broadcast", registered: "US", located: "SG" });
    expect(classifyOrigin({ registeredCountry: "US", geo: [geo("ipinfo", "HK")], anycast: true }).type).toBe("anycast");
    expect(classifyOrigin({ registeredCountry: null, geo: [geo("ipinfo", "HK")], anycast: false }).type).toBe("unknown");
  });

  it("网络类型按名称关键词推断", () => {
    expect(inferNetworkKind({ asnHolder: "EXAMPLE-DE - Example Datacenter GmbH" }).kind).toBe("datacenter");
    expect(inferNetworkKind({ asnHolder: "COMCAST-7922 - Comcast Cable Communications, LLC" }).kind).toBe("isp");
    expect(inferNetworkKind({ org: "T-Mobile USA, Inc." }).kind).toBe("mobile");
    expect(inferNetworkKind({ org: "Tsinghua University" }).kind).toBe("education");
    expect(inferNetworkKind({ org: "Example Ltd", ptr: "dynamic-1-2-3-4.example.net" }).kind).toBe("isp");
    expect(inferNetworkKind({ org: "Example Ltd" })).toMatchObject({ kind: "unknown", reason: null });
  });

  it("多源定位合并：同城合并、只有国家的并入同国", () => {
    const merged = mergeGeo([
      geo("ipinfo", "DE", "Falkenstein"),
      geo("ipwhois", "DE", "falkenstein"),
      geo("ipapi", "DE", "Nuremberg"),
      geo("maxmind", "DE"),
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ city: "Falkenstein", sources: ["ipinfo", "ipwhois", "maxmind"] });
    expect(mergeGeo([geo("maxmind", null)])).toEqual([]);
  });

  it("组装画像：ASN/组织按优先级回退，记录每个源成败", () => {
    const profile = assembleProfile({
      ip: "1.1.1.1",
      fetchedAt: 1,
      ripe: null,
      rirCountry: "AU",
      maxmind: null,
      ipinfo: parseIpinfo({ country: "AU", city: "Brisbane", org: "AS13335 Cloudflare, Inc.", hostname: "one.one.one.one" }),
      ipwhois: null,
      ipapi: parseIpapi({ country_code: "AU", asn: "AS13335", org: "Cloudflare", network: "1.1.1.0/24" }),
      ptr: null,
      ok: { rir: true, ipinfo: true, ipapi: true },
    });
    expect(profile).toMatchObject({ family: 4, asn: 13335, org: "Cloudflare", prefix: "1.1.1.0/24", ptr: "one.one.one.one" });
    expect(profile.sources.find((source) => source.id === "ripe")?.ok).toBe(false);
    expect(profile.geo).toHaveLength(2);
  });
});

describe("缓存", () => {
  it("24 小时内命中，过期清除，写入时顺手清理旧条目", () => {
    const store = new MemoryStorage();
    const key = `${IP_PROFILE_CACHE_PREFIX}1.1.1.1`;
    writeCached(key, { a: 1 }, 1_000, store);
    expect(readCached(key, 1_000 + IP_PROFILE_TTL_MS - 1, store)).toEqual({ a: 1 });
    expect(readCached(key, 1_000 + IP_PROFILE_TTL_MS + 1, store)).toBeNull();
    expect(store.getItem(key)).toBeNull();

    writeCached(`${IP_PROFILE_CACHE_PREFIX}old`, { b: 1 }, 0, store);
    writeCached(`${IP_PROFILE_CACHE_PREFIX}new`, { c: 1 }, IP_PROFILE_TTL_MS + 10, store);
    expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}old`)).toBeNull();
    expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}new`)).not.toBeNull();
  });

  it("损坏的缓存当作没有，并删键、不永久残留", () => {
    const store = new MemoryStorage();
    store.setItem(`${IP_PROFILE_CACHE_PREFIX}x`, "{oops");
    expect(readCached(`${IP_PROFILE_CACHE_PREFIX}x`, 0, store)).toBeNull();
    expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}x`)).toBeNull();
  });

  it("时钟超前 5 分钟内仍命中、超过 5 分钟才判过期删键", () => {
    const store = new MemoryStorage();
    const key = `${IP_PROFILE_CACHE_PREFIX}clock`;
    writeCached(key, { a: 1 }, 1_000_000, store);
    // now 比 savedAt 早 4 分钟（浏览器时钟超前）：仍命中。
    expect(readCached(key, 1_000_000 - 4 * 60_000, store)).toEqual({ a: 1 });
    // 早 6 分钟：判过期并删键。
    expect(readCached(key, 1_000_000 - 6 * 60_000, store)).toBeNull();
    expect(store.getItem(key)).toBeNull();
  });

  it("全源失败标记只有 5 分钟 TTL、过期即失效", () => {
    const store = new MemoryStorage();
    const key = profileFailureCacheKey("1.1.1.1");
    // 失败标记走信封内嵌 ttlMs：写路径传 5 分钟，读时按信封判过期（S5-08-23）。
    writeCached(key, { ok: false }, 1_000, store, IP_PROFILE_FAILURE_TTL_MS);
    expect(readFailureCached(key, 1_000 + IP_PROFILE_FAILURE_TTL_MS - 1, store)).toEqual({
      ok: false,
    });
    expect(readFailureCached(key, 1_000 + IP_PROFILE_FAILURE_TTL_MS + 1, store)).toBeNull();
    expect(store.getItem(key)).toBeNull();
  });

  it("信封 ttlMs 说了算：5 分钟条目用普通 readCached 读、6 分钟后同样过期", () => {
    const store = new MemoryStorage();
    const key = profileFailureCacheKey("1.1.1.1");
    writeCached(key, { ok: false }, 1_000, store, IP_PROFILE_FAILURE_TTL_MS);
    expect(readCached(key, 1_000 + 6 * 60_000, store)).toBeNull();
    // 清理循环同样按信封 ttlMs：短条目到期即清，长条目保留。
    // （清理只清同前缀：触发写必须落在失败标记前缀下，画像前缀的写清不到它。）
    const longKey = `${IP_PROFILE_CACHE_PREFIX}long`;
    writeCached(longKey, { a: 1 }, 1_000, store);
    writeCached(key, { ok: false }, 1_000, store, IP_PROFILE_FAILURE_TTL_MS);
    writeCached(
      profileFailureCacheKey("2.2.2.2"),
      { ok: false },
      1_000 + 6 * 60_000,
      store,
      IP_PROFILE_FAILURE_TTL_MS,
    );
    expect(store.getItem(key)).toBeNull();
    expect(store.getItem(longKey)).not.toBeNull();
  });

  it("前缀段缓存键带 ASN 后缀，ASN 变化不命中旧缓存", () => {
    expect(segmentCacheKey("203.0.113.9", 13335)).toBe(
      `komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}:as13335`,
    );
    expect(segmentCacheKey("203.0.113.9", 13335)).not.toBe(segmentCacheKey("203.0.113.9", 15169));
    expect(segmentCacheKey("203.0.113.9", 13335)).not.toBe(segmentCacheKey("203.0.113.9"));
    expect(segmentCacheKey("203.0.113.9")).toBe(
      `komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}`,
    );
  });

  it("removeSegmentCache 按归一化前缀扫描，各 ASN 后缀一起清、别段不受影响", () => {
    const store = new MemoryStorage();
    writeCached(segmentCacheKey("203.0.113.9", 13335), { a: 1 }, 1_000, store);
    writeCached(segmentCacheKey("203.0.113.9", 15169), { b: 2 }, 1_000, store);
    writeCached(segmentCacheKey("203.0.113.9"), { c: 3 }, 1_000, store);
    writeCached(segmentCacheKey("198.51.100.7"), { d: 4 }, 1_000, store);
    removeSegmentCache("203.0.113.9", store);
    expect(store.getItem(segmentCacheKey("203.0.113.9", 13335))).toBeNull();
    expect(store.getItem(segmentCacheKey("203.0.113.9", 15169))).toBeNull();
    expect(store.getItem(segmentCacheKey("203.0.113.9"))).toBeNull();
    expect(store.getItem(segmentCacheKey("198.51.100.7"))).not.toBeNull();
  });

  it("画像缓存键归一化 IPv6：大小写/压缩写法拼出同一键", () => {
    expect(normalizeIpForKey("2001:DB8::1")).toBe("2001:0db8:0000:0000:0000:0000:0000:0001");
    expect(profileCacheKey("2001:DB8::1")).toBe(profileCacheKey("2001:db8:0:0:0:0:0:1"));
    expect(profileCacheKey("2001:DB8::1")).toBe(profileCacheKey("2001:0DB8:0000::0001"));
    expect(profileCacheKey("1.1.1.1")).toBe(`${IP_PROFILE_CACHE_PREFIX}${hashForCacheKey("1.1.1.1")}`);
    // 失败标记键与画像缓存键用同一归一化地址。
    expect(profileFailureCacheKey("2001:DB8::1")).toBe(
      profileFailureCacheKey("2001:db8:0:0:0:0:0:1"),
    );
  });

  it("信封自带 ttlMs 时按它判过期：短 TTL 条目到期即失效、清理即清（S5-08-23）", () => {
    const store = new MemoryStorage();
    const shortKey = `${IP_PROFILE_CACHE_PREFIX}short`;
    const longKey = `${IP_PROFILE_CACHE_PREFIX}long`;
    // 936/943 的写路径会在信封里写 ttlMs：5 分钟失败标记、1 小时部分画像。
    store.setItem(shortKey, JSON.stringify({ savedAt: 1_000, ttlMs: 5 * 60_000, data: { a: 1 } }));
    store.setItem(longKey, JSON.stringify({ savedAt: 1_000, ttlMs: 60 * 60_000, data: { b: 2 } }));
    // 6 分钟后：短条目过期（不能拿默认 24h 去判），长条目仍在。
    expect(readCached(shortKey, 1_000 + 6 * 60_000, store)).toBeNull();
    expect(readCached(longKey, 1_000 + 6 * 60_000, store)).toEqual({ b: 2 });
    // 配额重试清理同样按 ttlMs：短条目被清掉，长条目保留。
    // （上面读短条目时已被删键，这里重新写一条再测清理路径。）
    store.setItem(shortKey, JSON.stringify({ savedAt: 1_000, ttlMs: 5 * 60_000, data: { a: 1 } }));
    removeExpiredCacheEntries(store, 1_000 + 6 * 60_000);
    expect(store.getItem(shortKey)).toBeNull();
    expect(store.getItem(longKey)).not.toBeNull();
    // 无 ttlMs 的旧条目仍按默认 24h 判。
    const legacyKey = `${IP_PROFILE_CACHE_PREFIX}legacy`;
    store.setItem(legacyKey, JSON.stringify({ savedAt: 1_000, data: { c: 3 } }));
    expect(readCached(legacyKey, 1_000 + 6 * 60_000, store)).toEqual({ c: 3 });
    expect(readCached(legacyKey, 1_000 + IP_PROFILE_TTL_MS + 1, store)).toBeNull();
  });

  it("writeCached 把 ttlMs 写进信封，读时按信封判过期；旧条目用读时传参 TTL 回落", () => {
    const store = new MemoryStorage();
    // 写侧：5 分钟失败标记与 1 小时部分画像的 ttlMs 必须进信封，否则读侧按 24h 默认判、短 TTL 静默失效。
    writeCached(`${IP_PROFILE_CACHE_PREFIX}short`, { a: 1 }, 1_000, store, 5 * 60_000);
    writeCached(`${IP_PROFILE_CACHE_PREFIX}partial`, { b: 2 }, 1_000, store, 60 * 60_000);
    expect(JSON.parse(store.getItem(`${IP_PROFILE_CACHE_PREFIX}short`) ?? "").ttlMs).toBe(5 * 60_000);
    expect(JSON.parse(store.getItem(`${IP_PROFILE_CACHE_PREFIX}partial`) ?? "").ttlMs).toBe(60 * 60_000);
    // 读侧按信封 ttlMs 过期：4 分钟后短条目仍在，6 分钟后失效；1 小时条目 6 分钟后仍在。
    expect(readCached(`${IP_PROFILE_CACHE_PREFIX}short`, 1_000 + 4 * 60_000, store)).toEqual({ a: 1 });
    expect(readCached(`${IP_PROFILE_CACHE_PREFIX}short`, 1_000 + 6 * 60_000, store)).toBeNull();
    expect(readCached(`${IP_PROFILE_CACHE_PREFIX}partial`, 1_000 + 6 * 60_000, store)).toEqual({ b: 2 });
    // 不传 ttlMs 时默认写 24h。
    writeCached(`${IP_PROFILE_CACHE_PREFIX}default`, { c: 3 }, 1_000, store);
    expect(JSON.parse(store.getItem(`${IP_PROFILE_CACHE_PREFIX}default`) ?? "").ttlMs).toBe(IP_PROFILE_TTL_MS);
    // 旧条目（信封里无 ttlMs）：读时第 4 个参数作回落 TTL，默认仍按 24h。
    const legacyKey = `${IP_PROFILE_CACHE_PREFIX}legacy-param`;
    store.setItem(legacyKey, JSON.stringify({ savedAt: 1_000, data: { d: 4 } }));
    expect(readCached(legacyKey, 1_000 + 59_000, store, 60_000)).toEqual({ d: 4 });
    expect(readCached(legacyKey, 1_000 + 61_000, store, 60_000)).toBeNull();
    store.setItem(legacyKey, JSON.stringify({ savedAt: 1_000, data: { d: 4 } }));
    expect(readCached(legacyKey, 1_000 + 6 * 60_000, store)).toEqual({ d: 4 });
  });

  it("配额满时先清所有前缀下的过期条目再试一次，仍失败记 warn 并跳过持久化", () => {
    // 按字节计费的假 localStorage：超预算时抛 QuotaExceededError。
    class BudgetStorage implements Storage {
      private map = new Map<string, string>();
      constructor(private budgetBytes: number) {}
      get length() {
        return this.map.size;
      }
      clear() {
        this.map.clear();
      }
      getItem(key: string) {
        return this.map.get(key) ?? null;
      }
      key(index: number) {
        return [...this.map.keys()][index] ?? null;
      }
      removeItem(key: string) {
        this.map.delete(key);
      }
      setItem(key: string, value: string) {
        const used = [...this.map.entries()].reduce(
          (sum, [k, v]) => sum + (k === key ? 0 : k.length + v.length),
          0,
        );
        if (used + key.length + value.length > this.budgetBytes) {
          throw Object.assign(new Error("QuotaExceededError"), {
            name: "QuotaExceededError",
          });
        }
        this.map.set(key, value);
      }
    }
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      // 不同前缀下的过期条目：写入前只清同前缀，配额满后全清才腾出空间。
      const store = new BudgetStorage(600);
      store.setItem(
        "komaritheme:risk-list:v1:old",
        JSON.stringify({ savedAt: 0, data: "x".repeat(200) }),
      );
      writeCached(
        `${IP_PROFILE_CACHE_PREFIX}new`,
        { a: "y".repeat(300) },
        IP_PROFILE_TTL_MS + 10,
        store,
      );
      expect(store.getItem("komaritheme:risk-list:v1:old")).toBeNull();
      expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}new`)).not.toBeNull();
      expect(warnSpy).not.toHaveBeenCalled();

      // 预算再小也写不进：不抛错、记一条 warn、只用内存。
      const tiny = new BudgetStorage(10);
      writeCached(`${IP_PROFILE_CACHE_PREFIX}z`, { a: 1 }, 0, tiny);
      expect(tiny.getItem(`${IP_PROFILE_CACHE_PREFIX}z`)).toBeNull();
      expect(warnSpy).toHaveBeenCalledTimes(1);
      expect(warnSpy.mock.calls[0]?.[0]).toContain("配额已满");
    } finally {
      warnSpy.mockRestore();
    }
  });

  it("部分成功的画像只缓存 1 小时：1 小时后过期重查，不冻结 24 小时", () => {
    const store = new MemoryStorage();
    const key = `${IP_PROFILE_CACHE_PREFIX}203.0.113.2`;
    writeCached(key, { a: 1 }, 1_000, store, IP_PROFILE_PARTIAL_TTL_MS);
    expect(readCached(key, 1_000 + IP_PROFILE_PARTIAL_TTL_MS - 1, store)).toEqual({ a: 1 });
    expect(readCached(key, 1_000 + IP_PROFILE_PARTIAL_TTL_MS + 1, store)).toBeNull();
  });

  it("isCompleteIpProfile：全部源 ok 才完整，任一源失败即部分成功", () => {
    const allOk = { sources: [{ id: "ripe", ok: true }, { id: "ptr", ok: true }] };
    const oneBad = { sources: [{ id: "ripe", ok: true }, { id: "ptr", ok: false }] };
    expect(isCompleteIpProfile(allOk as never)).toBe(true);
    expect(isCompleteIpProfile(oneBad as never)).toBe(false);
    expect(isCompleteIpProfile({ sources: [] })).toBe(false);
  });
});

describe("缓存 TTL 组合（部分 1 小时 + 失败标记 5 分钟）", () => {
  it("isCompleteIpProfile：全部源 ok 才算完整", () => {
    expect(isCompleteIpProfile({ sources: [{ id: "ipinfo", ok: true }] })).toBe(true);
    expect(
      isCompleteIpProfile({
        sources: [
          { id: "ipinfo", ok: true },
          { id: "ripe", ok: false },
        ],
      }),
    ).toBe(false);
    expect(isCompleteIpProfile({ sources: [] })).toBe(false);
  });

  it("部分画像只缓存 1 小时：信封 ttlMs 说了算", () => {
    const store = new MemoryStorage();
    const key = `${IP_PROFILE_CACHE_PREFIX}partial`;
    writeCached(key, { a: 1 }, 1_000, store, IP_PROFILE_PARTIAL_TTL_MS);
    expect(readCached(key, 1_000 + IP_PROFILE_PARTIAL_TTL_MS - 1, store)).toEqual({ a: 1 });
    expect(readCached(key, 1_000 + IP_PROFILE_PARTIAL_TTL_MS + 1, store)).toBeNull();
  });

  it("失败标记 5 分钟过期，键里不含明文 IP", () => {
    const key = profileFailureCacheKey("203.0.113.9");
    expect(key).not.toContain("203.0.113.9");
    expect(key).toBe(`komaritheme:ip-profile-failed:v1:${hashForCacheKey("203.0.113.9")}`);
    const store = new MemoryStorage();
    writeCached(key, { ok: false }, 1_000, store, IP_PROFILE_FAILURE_TTL_MS);
    expect(readFailureCached(key, 1_000 + IP_PROFILE_FAILURE_TTL_MS - 1, store)).toEqual({
      ok: false,
    });
    expect(readFailureCached(key, 1_000 + IP_PROFILE_FAILURE_TTL_MS + 1, store)).toBeNull();
  });

  it("风险表过期条目也能被写入清扫扫到（v1 与 v2 前缀都认）", () => {
    const store = new MemoryStorage();
    const old = JSON.stringify({ savedAt: 0, data: {} });
    store.setItem("komaritheme:risk-list:v1:tor", old);
    store.setItem("komaritheme:risk-list:v2:tor", old);
    writeCached("komaritheme:risk-list:v2:malicious", { ips: [] }, IP_PROFILE_TTL_MS + 10, store);
    expect(store.getItem("komaritheme:risk-list:v1:tor")).toBeNull();
    expect(store.getItem("komaritheme:risk-list:v2:tor")).toBeNull();
    expect(store.getItem("komaritheme:risk-list:v2:malicious")).not.toBeNull();
  });

  it("启动清扫删掉三前缀里的过期/损坏条目，未过期的与无关键保留", () => {
    const store = new MemoryStorage();
    const now = 10 * IP_PROFILE_TTL_MS;
    const expired = JSON.stringify({ savedAt: 0, data: { a: 1 } });
    const fresh = JSON.stringify({ savedAt: now, data: { b: 2 } });
    store.setItem(`${IP_PROFILE_CACHE_PREFIX}1.1.1.1`, expired);
    store.setItem("komaritheme:ip-segment:v1:1.1.1.0/24", expired);
    store.setItem("komaritheme:ip-segment-grid:v1:1.1.1.0/24", "{oops");
    store.setItem(`${IP_PROFILE_CACHE_PREFIX}2.2.2.2`, fresh);
    store.setItem("komaritheme:other-key", expired);
    expect(pruneExpiredIpProfileCache(now, store)).toBe(3);
    expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}1.1.1.1`)).toBeNull();
    expect(store.getItem("komaritheme:ip-segment:v1:1.1.1.0/24")).toBeNull();
    expect(store.getItem("komaritheme:ip-segment-grid:v1:1.1.1.0/24")).toBeNull();
    expect(store.getItem(`${IP_PROFILE_CACHE_PREFIX}2.2.2.2`)).toBe(fresh);
    expect(store.getItem("komaritheme:other-key")).toBe(expired);
  });
});

describe("mapLimit", () => {
  it("限制并发且保持顺序", async () => {
    let active = 0;
    let peak = 0;
    const result = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (value) => {
      active += 1;
      peak = Math.max(peak, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return value * 2;
    });
    expect(result).toEqual([2, 4, 6, 8, 10, 12, 14]);
    expect(peak).toBeLessThanOrEqual(3);
  });

  it("取消后 worker 直接退出，不逐个取剩余项空转", async () => {
    const controller = new AbortController();
    const started: number[] = [];
    const promise = mapLimit(
      [1, 2, 3, 4, 5, 6, 7, 8, 9, 10],
      2,
      async (value) => {
        started.push(value);
        await new Promise((resolve) => setTimeout(resolve, 5));
        return value;
      },
      controller.signal,
    );
    await new Promise((resolve) => setTimeout(resolve, 12));
    controller.abort();
    await promise;
    expect(started.length).toBeLessThan(10);
  });
});

describe("C 段画像", () => {
  it("segmentHosts 生成整段 256 个地址", () => {
    const hosts = segmentHosts("203.0.113.37");
    expect(hosts).toHaveLength(256);
    expect(hosts[0]).toEqual({ ip: "203.0.113.0", host: 0 });
    expect(hosts[255].ip).toBe("203.0.113.255");
    expect(segmentHosts("2001:db8::1")).toEqual([]);
  });

  it("classifyPtr 区分模板与自定义", () => {
    const ip = "203.0.113.37";
    expect(classifyPtr("static.37.113.0.203.clients.your-server.de", ip)).toBe("generic");
    expect(classifyPtr("c-203-0-113-37.hsd1.ny.comcast.net", ip)).toBe("generic");
    expect(classifyPtr("ip-203-0-113-37.example.net", ip)).toBe("generic");
    expect(classifyPtr("37.sg.example.net", ip)).toBe("generic");
    expect(classifyPtr("vm-37.tky.jp.example.com", ip)).toBe("generic");
    expect(classifyPtr("cb007125.example.org", ip)).toBe("generic");
    expect(classifyPtr("ns37.ip-203-0-113.eu", ip)).toBe("generic");
    expect(classifyPtr("mail.example.com", ip)).toBe("custom");
    expect(classifyPtr("www.shop-tokyo.jp.", ip)).toBe("custom");
    expect(classifyPtr("mx1.hostinger.com", ip)).toBe("custom");
  });

  it("classifyPtr 业务服务名 + 主机号判自定义，纯模板仍判 generic", () => {
    const ip = "203.0.113.37";
    // 首段是业务服务名 + 本机主机号：mail37/mx37/web5… 是业务域名，不算模板 PTR。
    expect(classifyPtr("mail37.example.com", ip)).toBe("custom");
    expect(classifyPtr("mx37.example.com", ip)).toBe("custom");
    expect(classifyPtr("web37.example.com", ip)).toBe("custom");
    expect(classifyPtr("smtp37.example.com", ip)).toBe("custom");
    expect(classifyPtr("mx12.example.com", ip)).toBe("custom");
    expect(classifyPtr("web5.example.com", ip)).toBe("custom");
    expect(classifyPtr("cdn37.example.com", ip)).toBe("custom");
    expect(classifyPtr("vpn37.example.com", ip)).toBe("custom");
    // 字母部分无意义的短串 + 主机号仍是模板 PTR。
    expect(classifyPtr("abc37.example.com", ip)).toBe("generic");
    expect(classifyPtr("srv37.example.com", ip)).toBe("generic");
  });

  it("segmentCellKind 处理保留、未返回、失败与无记录", () => {
    expect(segmentCellKind(0, "1.2.3.0", { ok: true, ptr: "a.b" })).toBe("reserved");
    expect(segmentCellKind(255, "1.2.3.255", undefined)).toBe("reserved");
    expect(segmentCellKind(5, "1.2.3.5", undefined)).toBe("pending");
    expect(segmentCellKind(5, "1.2.3.5", { ok: false, ptr: null })).toBe("unknown");
    expect(segmentCellKind(5, "1.2.3.5", { ok: true, ptr: null })).toBe("none");
    expect(countSegmentKinds(["none", "none", "custom"]).none).toBe(2);
  });

  it("segmentPositionInPrefix 给出 /24 在前缀中的位置", () => {
    expect(segmentPositionInPrefix("203.0.112.0/22", "203.0.114.9")).toEqual({ index: 2, total: 4 });
    expect(segmentPositionInPrefix("203.0.113.0/24", "203.0.113.9")).toEqual({ index: 0, total: 1 });
    expect(segmentPositionInPrefix("203.0.113.0/25", "203.0.113.9")).toBeNull();
    expect(segmentPositionInPrefix("198.51.100.0/24", "203.0.113.9")).toBeNull();
    expect(segmentPositionInPrefix("2001:db8::/32", "203.0.113.9")).toBeNull();
  });

  it("segmentCellLetter 按 B>A>T>R>p 取最高优先级", () => {
    const none = { tor: false, malicious: false, attacker: false, reported: false };
    expect(segmentCellLetter("custom", none)).toBe("p");
    expect(segmentCellLetter("generic", none)).toBe("p");
    expect(segmentCellLetter("none", none)).toBeNull();
    expect(segmentCellLetter("none", { ...none, reported: true })).toBe("R");
    expect(segmentCellLetter("custom", { ...none, tor: true })).toBe("T");
    expect(segmentCellLetter("custom", { ...none, tor: true, reported: true })).toBe("T");
    expect(segmentCellLetter("custom", { ...none, attacker: true, tor: true })).toBe("A");
    expect(segmentCellLetter("custom", { ...none, malicious: true, attacker: true })).toBe("B");
    expect(segmentCellLetter("custom", { tor: true, malicious: true, attacker: true, reported: true })).toBe("B");
    // 风险不压过保留与失败；未返回时不显示字母。
    expect(segmentCellLetter("reserved", { tor: true, malicious: true, attacker: true, reported: true })).toBe("×");
    expect(segmentCellLetter("unknown", { tor: true, malicious: true, attacker: true, reported: true })).toBe("!");
    expect(segmentCellLetter("pending", null)).toBeNull();
    expect(segmentCellLetter("custom", null)).toBe("p");
  });

  it("countSegmentLetters 按字母计数，null 不计", () => {
    expect(countSegmentLetters(["p", "p", "T", "B", "×", "!", null, null])).toEqual({
      p: 2, T: 1, B: 1, A: 0, R: 0, "×": 1, "!": 1, "□": 0,
    });
  });

  it("countSegmentLetters 统计空白干净格，pending 格不计", () => {
    expect(
      countSegmentLetters(["p", null, null, null, "×"], ["custom", "none", "pending", "none", "reserved"]),
    ).toEqual({
      p: 1, T: 0, B: 0, A: 0, R: 0, "×": 1, "!": 0, "□": 2,
    });
  });
  it("网格缓存编解码：成功格进 cells，失败格记 failed、下次打开补扫", () => {
    const results = Array.from({ length: 256 }, (_, i) =>
      i === 1 ? { ok: false, ptr: null } : i === 2 ? { ok: true, ptr: "x.example" } : { ok: true, ptr: null },
    );
    const encoded = encodeSegmentGrid(results);
    expect(encoded.failed).toEqual([1]);
    expect(encoded.cells[1]).toBeNull();
    expect(encoded.cells[2]).toBe("x.example");
    const decoded = decodeSegmentGrid(JSON.parse(JSON.stringify(encoded)));
    // 失败格解码成 undefined（未查询），下次打开补扫，不冻结成“!”。
    expect(decoded?.[1]).toBeUndefined();
    expect(decoded?.[2]).toEqual({ ok: true, ptr: "x.example" });
    expect(decoded?.[0]).toEqual({ ok: true, ptr: null });
    expect(decoded?.[3]).toEqual({ ok: true, ptr: null });
    // 旧格式数组仍可读：0 是失败格，解成 undefined 待补扫。
    const legacy = Array.from({ length: 256 }, (_, i) => (i === 1 ? 0 : null));
    expect(decodeSegmentGrid(legacy)?.[1]).toBeUndefined();
    expect(decodeSegmentGrid(legacy)?.[2]).toEqual({ ok: true, ptr: null });
    expect(decodeSegmentGrid([1, 2])).toBeNull();
    // F058：键里不再是明文网段，只剩哈希（旧明文键读不到就重查一次）。
    expect(segmentGridCacheKey("203.0.113.9")).toBe(
      `komaritheme:ip-segment-grid:v1:${hashForCacheKey("203.0.113.0/24")}`,
    );
    expect(segmentGridCacheKey("203.0.113.9")).not.toContain("203.0.113");
  });
});

describe("缓存去标识化（F058）", () => {
  const TEST_IP = "203.0.113.9";

  it("SHA-256 向量正确", () => {
    expect(sha256Hex("")).toBe("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
    expect(sha256Hex("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("同一 IP 每次算出同一键，不同 IP 键不同", () => {
    expect(hashForCacheKey(TEST_IP)).toBe(hashForCacheKey(TEST_IP));
    expect(hashForCacheKey(TEST_IP)).toBe(sha256Hex(TEST_IP).slice(0, 16));
    expect(hashForCacheKey(TEST_IP)).not.toBe(hashForCacheKey("198.51.100.7"));
    expect(hashForCacheKey(TEST_IP)).toMatch(/^[0-9a-f]{16}$/);
  });

  it("三类缓存键都不含真实 IP 明文", () => {
    for (const key of [profileCacheKey(TEST_IP), segmentCacheKey(TEST_IP), segmentGridCacheKey(TEST_IP)]) {
      expect(key).not.toContain("203.0.113");
      expect(key).not.toContain(TEST_IP);
    }
    // 同一 /24 的两个地址共用一段键（段缓存按网段分），不同段键不同。
    expect(segmentCacheKey(TEST_IP)).toBe(segmentCacheKey("203.0.113.200"));
    expect(segmentCacheKey(TEST_IP)).not.toBe(segmentCacheKey("198.51.100.7"));
  });

  it("画像写入缓存前 ip 字段被哈希，读出后能换回", () => {
    const profile = assembleProfile({
      ip: TEST_IP,
      fetchedAt: 0,
      ripe: null,
      rirCountry: null,
      maxmind: null,
      ipinfo: null,
      ipwhois: null,
      ipapi: null,
      ptr: null,
      ok: {},
    });
    const sanitized = sanitizeProfileForCache(profile);
    expect(sanitized.ip).toBe(hashForCacheKey(TEST_IP));
    expect(JSON.stringify(sanitized)).not.toContain(TEST_IP);
    expect(restoreProfileFromCache(sanitized, TEST_IP).ip).toBe(TEST_IP);
    // 其它字段原样保留。
    expect(restoreProfileFromCache(sanitized, TEST_IP).family).toBe(profile.family);
  });

  it("段摘要写入缓存前 segment 字段被哈希", () => {
    const sanitized = sanitizeSegmentForCache({
      segment: "203.0.113.0/24",
      fetchedAt: 0,
      samples: [],
      asnPrefixes: null,
    });
    expect(sanitized.segment).toBe(hashForCacheKey("203.0.113.0/24"));
    expect(JSON.stringify(sanitized)).not.toContain("203.0.113");
  });

  it("写入 localStorage 的键与值都不含真实 IP 明文", () => {
    const store = new MemoryStorage();
    const profile = sanitizeProfileForCache(
      assembleProfile({
        ip: TEST_IP,
        fetchedAt: 0,
        ripe: null,
        rirCountry: null,
        maxmind: null,
        ipinfo: null,
        ipwhois: null,
        ipapi: null,
        ptr: null,
        ok: { ipinfo: true },
      }),
    );
    writeCached(profileCacheKey(TEST_IP), profile, Date.now(), store);
    writeCached(segmentCacheKey(TEST_IP), sanitizeSegmentForCache({ segment: "203.0.113.0/24", fetchedAt: 0, samples: [], asnPrefixes: null }), Date.now(), store);
    writeCached(segmentGridCacheKey(TEST_IP), encodeSegmentGrid([{ ok: true, ptr: "x.example" }]), Date.now(), store);
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index)!;
      expect(key).not.toContain(TEST_IP);
      expect(store.getItem(key)).not.toContain(TEST_IP);
    }
  });
});

describe("第三方查询开关（F112）", () => {
  it("默认开；写 0 后读到关，再写 1 恢复开", () => {
    const store = new MemoryStorage();
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
    writeIpProfileThirdPartyEnabled(false, store);
    expect(store.getItem(IP_PROFILE_THIRD_PARTY_KEY)).toBe("0");
    expect(readIpProfileThirdPartyEnabled(store)).toBe(false);
    writeIpProfileThirdPartyEnabled(true, store);
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
  });

  it("shouldCacheSegmentGrid：失败格 <32 才写缓存，≥32 不写", () => {
    expect(SEGMENT_GRID_CACHE_MAX_FAILED).toBe(32);
    const gridWithFailed = (failedHosts: number[]) =>
      Array.from({ length: 256 }, (_, i) =>
        failedHosts.includes(i) ? { ok: false, ptr: null } : { ok: true, ptr: null },
      );
    expect(shouldCacheSegmentGrid(gridWithFailed([]))).toBe(true);
    expect(shouldCacheSegmentGrid(gridWithFailed(Array.from({ length: 31 }, (_, i) => i + 1)))).toBe(true);
    expect(shouldCacheSegmentGrid(gridWithFailed(Array.from({ length: 32 }, (_, i) => i + 1)))).toBe(false);
    // 未返回（undefined）也算失败：254 格里 32 格未返回就不写缓存。
    const pending = Array.from({ length: 256 }, (_, i) =>
      i >= 1 && i <= 32 ? undefined : { ok: true, ptr: null },
    );
    expect(shouldCacheSegmentGrid(pending)).toBe(false);
    // 保留格 .0/.255 不计入失败。
    const reservedFailed = Array.from({ length: 256 }, (_, i) =>
      i === 0 || i === 255 ? undefined : { ok: true, ptr: null },
    );
    expect(shouldCacheSegmentGrid(reservedFailed)).toBe(true);
    // .0/.255 保留地址不计入失败数：两格失败 + 31 格失败仍可写。
    const reservedFailed31 = gridWithFailed(Array.from({ length: 31 }, (_, i) => i + 1));
    reservedFailed31[0] = { ok: false, ptr: null };
    reservedFailed31[255] = { ok: false, ptr: null };
    expect(shouldCacheSegmentGrid(reservedFailed31)).toBe(true);
  });

  it("decodeSegmentGrid：非法元素整个缓存判无效", () => {
    const withNumber = { cells: Array.from({ length: 256 }, () => null), failed: [] };
    withNumber.cells[3] = 1 as unknown as null;
    expect(decodeSegmentGrid(withNumber)).toBeNull();
    const withBool = { cells: Array.from({ length: 256 }, () => null), failed: [] };
    withBool.cells[3] = true as unknown as null;
    expect(decodeSegmentGrid(withBool)).toBeNull();
    const withBadFailed = { cells: Array.from({ length: 256 }, () => null), failed: ["1"] };
    expect(decodeSegmentGrid(withBadFailed)).toBeNull();
    expect(decodeSegmentGrid({ cells: Array.from({ length: 256 }, () => null), failed: [] })?.length).toBe(256);
  });

  it("F009 网格缓存损坏项判整份无效，不静默当成无 PTR", () => {
    const valid = Array.from({ length: 256 }, () => null as string | null);
    const withNumber = [...valid, undefined].slice(0, 256) as unknown[];
    withNumber[5] = 1;
    expect(decodeSegmentGrid(withNumber)).toBeNull();
    const withBool = [...valid] as unknown[];
    withBool[5] = true;
    expect(decodeSegmentGrid(withBool)).toBeNull();
    const withObject = [...valid] as unknown[];
    withObject[5] = { ptr: "x.example" };
    expect(decodeSegmentGrid(withObject)).toBeNull();
    const withBadFailed = { cells: valid, failed: ["5"] };
    expect(decodeSegmentGrid(withBadFailed)).toBeNull();
    // 长度不对仍无效；全合法的新格式可解。
    expect(decodeSegmentGrid([1, 2])).toBeNull();
    expect(decodeSegmentGrid({ cells: valid, failed: [] })?.length).toBe(256);
  });

  it("F009 旧格式数组里 0（失败格）解码成 undefined 待补扫", () => {
    const legacy = Array.from({ length: 256 }, (_, i) => (i === 7 ? 0 : null)) as unknown[];
    const decoded = decodeSegmentGrid(legacy);
    expect(decoded?.[7]).toBeUndefined();
    expect(decoded?.[8]).toEqual({ ok: true, ptr: null });
  });

  it("F010 前缀段缓存键带上 ASN，ASN 变化不命中旧缓存", () => {
    expect(segmentCacheKey("203.0.113.9", 13335)).toBe(`komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}:as13335`);
    expect(segmentCacheKey("203.0.113.9", 13335)).not.toBe(segmentCacheKey("203.0.113.9", 15169));
    expect(segmentCacheKey("203.0.113.9", 13335)).not.toBe(segmentCacheKey("203.0.113.9"));
    expect(segmentCacheKey("203.0.113.9")).toBe(`komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}`);
    // 网格缓存键不受 ASN 影响：两套键互不干扰。
    expect(segmentGridCacheKey("203.0.113.9")).toBe(`komaritheme:ip-segment-grid:v1:${hashForCacheKey("203.0.113.0/24")}`);
  });

  it("F011 失败格超过 32 格也不冻结：全部记 failed 待重试", () => {
    const results = Array.from({ length: 256 }, (_, i) =>
      i > 0 && i < 100 ? { ok: false, ptr: null } : { ok: true, ptr: null },
    );
    const encoded = encodeSegmentGrid(results);
    expect(encoded.failed).toHaveLength(99);
    const decoded = decodeSegmentGrid(JSON.parse(JSON.stringify(encoded)));
    expect(decoded?.[50]).toBeUndefined();
    expect(decoded?.[150]).toEqual({ ok: true, ptr: null });
  });
});

describe("B3/B5 r4：段摘要清缓存与第三方开关读值", () => {
  /** Map 做的假 localStorage：removeSegmentCache 要遍历 length/key。 */
  function fakeStore() {
    const map = new Map<string, string>();
    return {
      get length() {
        return map.size;
      },
      key(index: number) {
        return [...map.keys()][index] ?? null;
      },
      getItem(key: string) {
        return map.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        map.set(key, value);
      },
      removeItem(key: string) {
        map.delete(key);
      },
      clear() {
        map.clear();
      },
      has(key: string) {
        return map.has(key);
      },
    };
  }

  it("removeSegmentCache 清掉全部 :as<asn> 后缀键，只留其它段的键", () => {
    const store = fakeStore();
    const ip = "203.0.113.9";
    store.setItem(segmentCacheKey(ip), "{}");
    store.setItem(segmentCacheKey(ip, 12345), "{}");
    store.setItem(segmentCacheKey(ip, 9999), "{}");
    store.setItem(segmentCacheKey("198.51.100.7"), "{}");
    removeSegmentCache(ip, store);
    expect(store.has(segmentCacheKey(ip))).toBe(false);
    expect(store.has(segmentCacheKey(ip, 12345))).toBe(false);
    expect(store.has(segmentCacheKey(ip, 9999))).toBe(false);
    expect(store.has(segmentCacheKey("198.51.100.7"))).toBe(true);
  });

  it("segmentCacheKey 带 ASN 后缀：同一 /24 换 ASN 不再命中旧缓存", () => {
    expect(segmentCacheKey("203.0.113.9", 12345)).toBe(`komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}:as12345`);
    expect(segmentCacheKey("203.0.113.9")).toBe(`komaritheme:ip-segment:v1:${hashForCacheKey("203.0.113.0/24")}`);
  });

  it("readIpProfileThirdPartyEnabled：缺省开，写 0 后读到关", () => {
    const store = fakeStore();
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
    writeIpProfileThirdPartyEnabled(false, store);
    expect(readIpProfileThirdPartyEnabled(store)).toBe(false);
    writeIpProfileThirdPartyEnabled(true, store);
    expect(readIpProfileThirdPartyEnabled(store)).toBe(true);
  });

  it("播报区文案：扫描完成（有/无失败格）", () => {
    expect(buildSegmentDoneAnnouncement(0)).toBe("扫描完成，254 个地址已反查");
    expect(buildSegmentDoneAnnouncement(3)).toBe("扫描完成，254 个地址已反查，其中 3 个查询失败");
  });

  it("播报区文案：当前格跟随（保留/反查中/失败/字母/干净/本机）", () => {
    expect(buildSegmentActiveAnnouncement("203.0.113.0", "×", "reserved", false)).toBe("203.0.113.0，保留地址");
    expect(buildSegmentActiveAnnouncement("203.0.113.1", null, "pending", false)).toBe("203.0.113.1，反查中");
    expect(buildSegmentActiveAnnouncement("203.0.113.2", "!", "unknown", false)).toBe("203.0.113.2，查询失败");
    expect(buildSegmentActiveAnnouncement("203.0.113.3", "p", "custom", false)).toBe("203.0.113.3，有 PTR");
    expect(buildSegmentActiveAnnouncement("203.0.113.4", "T", "custom", false)).toBe("203.0.113.4，Tor 出口");
    expect(buildSegmentActiveAnnouncement("203.0.113.5", null, "none", false)).toBe("203.0.113.5，干净");
    expect(buildSegmentActiveAnnouncement("203.0.113.9", "p", "custom", true)).toBe("203.0.113.9，有 PTR，本机");
  });

  it("网格编码：.0/.255 保留地址编成 null（未查询），不与真实失败 0 混同", () => {
    const results = Array.from({ length: 256 }, (_, i) =>
      i === 1 ? { ok: false, ptr: null } : i === 2 ? { ok: true, ptr: "x.example" } : undefined,
    );
    const encoded = encodeSegmentGrid(results);
    // 新格式 {cells, failed}（934 的 F011 版）：保留地址在 cells 里是 null 且不进 failed；
    // 真实失败格 1 同样 cells 为 null，但进 failed；其余未返回格也进 failed（下次补扫），故只断言含 1。
    expect(encoded.cells[0]).toBeNull();
    expect(encoded.cells[255]).toBeNull();
    expect(encoded.cells[1]).toBeNull();
    expect(encoded.cells[2]).toBe("x.example");
    expect(encoded.failed).toContain(1);
    expect(encoded.failed).not.toContain(0);
    expect(encoded.failed).not.toContain(255);
    // 解码后 .0/.255 仍按 host 判 reserved，显示不受影响；失败格解码为 undefined，kind 是 pending 不是 unknown。
    const decoded = decodeSegmentGrid(JSON.parse(JSON.stringify(encoded)));
    expect(segmentCellKind(0, "203.0.113.0", decoded?.[0])).toBe("reserved");
    expect(segmentCellKind(255, "203.0.113.255", decoded?.[255])).toBe("reserved");
    expect(decoded?.[1]).toBeUndefined();
    expect(segmentCellKind(1, "203.0.113.1", decoded?.[1])).toBe("pending");
  });
});

describe("1.8.950 C 段重扫反馈", () => {
  it("countSegmentChanges：只数前后都有结果且结论不同的格子", async () => {
    const { countSegmentChanges } = await import("@/utils/ipProfileSegment");
    const before = new Array(256).fill(undefined);
    const after = new Array(256).fill(undefined);
    before[1] = { ok: true, ptr: "a.example.com" };
    after[1] = { ok: true, ptr: "b.example.com" };
    before[2] = { ok: true, ptr: null };
    after[2] = { ok: true, ptr: null };
    before[3] = { ok: false, ptr: null };
    after[3] = { ok: true, ptr: null };
    after[4] = { ok: true, ptr: "new.example.com" };
    expect(countSegmentChanges(before, after)).toBe(2);
    expect(countSegmentChanges(null, after)).toBe(0);
  });

  it("segmentScanProgress：按 256 格算，未扫的格子一开始就算已知", async () => {
    const { segmentScanProgress } = await import("@/utils/ipProfileSegment");
    expect(segmentScanProgress(254, 0)).toEqual({ done: 2, total: 256 });
    expect(segmentScanProgress(254, 126)).toEqual({ done: 128, total: 256 });
    expect(segmentScanProgress(10, 10)).toEqual({ done: 256, total: 256 });
    expect(segmentScanProgress(10, 99)).toEqual({ done: 256, total: 256 });
  });

  it("segmentCellStatus：干净、有 PTR、风险、保留、失败各有状态", async () => {
    const { segmentCellStatus } = await import("@/utils/ipProfileSegment");
    expect(segmentCellStatus("none", null)).toEqual({ label: "干净 · 无 PTR", tone: "clean" });
    expect(segmentCellStatus("generic", "p")).toEqual({ label: "有 PTR", tone: "ptr" });
    expect(segmentCellStatus("generic", "B").tone).toBe("risk");
    expect(segmentCellStatus("reserved", "×").label).toBe("保留地址");
    expect(segmentCellStatus("unknown", "!").label).toBe("反查失败");
  });

  it("readCachedSavedAt：读得到写入时间，过期返回 null", async () => {
    const { readCachedSavedAt, writeCached } = await import("@/utils/ipProfile");
    const data = new Map<string, string>();
    const store = {
      getItem: (key: string) => data.get(key) ?? null,
      setItem: (key: string, value: string) => void data.set(key, value),
      removeItem: (key: string) => void data.delete(key),
      key: (index: number) => [...data.keys()][index] ?? null,
      get length() {
        return data.size;
      },
      clear: () => data.clear(),
    } as Storage;
    writeCached("komaritheme:test-saved-at", { a: 1 }, 1_000, store, 60_000);
    expect(readCachedSavedAt("komaritheme:test-saved-at", 2_000, store)).toBe(1_000);
    expect(readCachedSavedAt("komaritheme:test-saved-at", 100_000, store)).toBeNull();
  });
});
