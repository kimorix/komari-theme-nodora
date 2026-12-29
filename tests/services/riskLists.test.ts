import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  RISK_LIST_SOURCES,
  decodeRiskList,
  encodeRiskList,
  loadRiskLists,
  lookupSegmentRisks,
  parseRiskList,
  resetRiskListsCache,
  riskListCompactCacheKey,
  riskListContainsValue,
  riskListsAvailable,
  type RiskListData,
} from "@/services/riskLists";
import { IP_PROFILE_TTL_MS, readCached, writeCached } from "@/utils/ipProfile";

function riskListContains(data: RiskListData, ip: string): boolean {
  return lookupSegmentRisks([ip], { tor: data })[0]!.tor;
}

const TOR_TEXT = `#\n# tor_exits\n#\n1.2.3.4\n5.6.7.8\n`;
const LEVEL1_TEXT = `# firehol_level1\n1.10.16.0/20\n9.9.9.9\n`;
const BLOCKLIST_TEXT = `# blocklist.de\n203.0.113.7\n203.0.113.8\n`;
const ABUSEIPDB_TEXT = `# abuseipdb 30d\n198.51.100.1\n198.51.100.2\n`;

const TEXTS: Record<string, string> = {
  [RISK_LIST_SOURCES.tor.url]: TOR_TEXT,
  [RISK_LIST_SOURCES.malicious.url]: LEVEL1_TEXT,
  [RISK_LIST_SOURCES.attacker.url]: BLOCKLIST_TEXT,
  [RISK_LIST_SOURCES.reported.url]: ABUSEIPDB_TEXT,
};

function fetchMock(okUrls: ReadonlySet<string> = new Set(Object.keys(TEXTS))) {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    if (!okUrls.has(url)) return { ok: false, text: async () => "" };
    return { ok: true, text: async () => TEXTS[url] ?? "" };
  });
}

/** Map 做的假 localStorage：readCached/writeCached 接受 store 参数注入。 */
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
  };
}

describe("parseRiskList", () => {
  it("跳过 # 注释与空行，单个 IP 进 Set", () => {
    const data = parseRiskList("# 注释\n\n1.2.3.4\n5.6.7.8\n# 尾注\n");
    expect(data.ips.has(16909060)).toBe(true);
    expect(data.ips.has(84281096)).toBe(true);
    expect(data.ips.size).toBe(2);
    expect(data.cidrs).toEqual([]);
  });

  it("CIDR 行解析成网络地址与前缀长度，格式不对的行跳过", () => {
    const data = parseRiskList("1.10.16.0/20\n999.1.1.1/24\n10.0.0.0/33\n10.0.0.0/abc\nbad-line\n");
    expect(data.cidrs).toEqual([{ network: 17436672, prefix: 20, mask: 4294963200 }]);
    expect(data.ips.size).toBe(0);
    // ranges 随解析一起建好：1.10.16.0/20 = 17436672–17440767。
    expect(data.ranges).toEqual([{ start: 17436672, end: 17440767 }]);
  });

  it("CIDR 网络地址按前缀掩码归一化", () => {
    const data = parseRiskList("1.10.16.9/20\n");
    expect(data.cidrs).toEqual([{ network: 17436672, prefix: 20, mask: 4294963200 }]);
  });

  it("空前缀不被当成 /0：`1.2.3.0/` 整行跳过，不毒化整张表", () => {
    const data = parseRiskList("1.2.3.0/\n1.2.3.4\n");
    expect(data.cidrs).toEqual([]);
    expect(data.ips.has(16909060)).toBe(true);
    // 空前缀行若被误解析成 /0，全段 IP 都会命中；这里任意地址都不应命中。
    expect(riskListContains(data, "9.9.9.9")).toBe(false);
    expect(riskListContains(data, "203.0.113.99")).toBe(false);
  });

  it("前缀含非纯数字（0x/科学计数法）时整行跳过", () => {
    const data = parseRiskList("1.2.3.0/0x10\n1.2.3.0/1e1\n1.2.3.0/20x\n");
    expect(data.cidrs).toEqual([]);
  });

  it("/0 行丢弃：前缀为 0 的 CIDR 覆盖全网，只能是列表损坏或投毒，不进表", () => {
    const data = parseRiskList("0.0.0.0/0\n1.10.16.0/20\n");
    expect(data.cidrs).toEqual([{ network: 17436672, prefix: 20, mask: 4294963200 }]);
    expect(data.ips.size).toBe(0);
  });
});

describe("riskListContains", () => {
  it("单个 IP 精确命中与未命中", () => {
    const data = parseRiskList(TOR_TEXT);
    expect(riskListContains(data, "1.2.3.4")).toBe(true);
    expect(riskListContains(data, "1.2.3.5")).toBe(false);
    expect(riskListContains(data, "not-an-ip")).toBe(false);
  });

  it("CIDR 包含判断含边界地址", () => {
    const data = parseRiskList("1.10.16.0/20\n");
    expect(riskListContains(data, "1.10.16.0")).toBe(true);
    expect(riskListContains(data, "1.10.31.255")).toBe(true);
    expect(riskListContains(data, "1.10.32.0")).toBe(false);
    expect(riskListContains(data, "1.10.15.255")).toBe(false);
  });

  it("防御：mask 为 0 但前缀不是 0 的脏条目不全匹配", () => {
    // ranges 可选（r11 B4）：手写字面量可不带 ranges，查询时按 cidrs 重建；
    // 脏条目本身不进 ranges，断言仍有效。
    const data = { ips: new Set<number>(), cidrs: [{ network: 0, prefix: 20, mask: 0 }], ranges: [] };
    expect(riskListContains(data, "9.9.9.9")).toBe(false);
    expect(riskListContains(data, "1.2.3.4")).toBe(false);
  });

  it("手写构造的 /0 条目也不把所有 IP 判为命中（查询层防卫性跳过）", () => {
    const data: RiskListData = {
      ips: new Set(),
      cidrs: [{ network: 0, prefix: 0, mask: 0 }],
    };
    expect(riskListContains(data, "8.8.8.8")).toBe(false);
    expect(riskListContains(data, "1.2.3.4")).toBe(false);
  });
});

describe("CIDR 区间二分查找与旧线性扫描结果一致", () => {
  // 旧实现（逐条掩码比对）只作测试参照：用 parseRiskList 保留的 cidrs 原始字段重算。
  function ipv4ToIntLocal(ip: string): number | null {
    const parts = ip.split(".");
    if (parts.length !== 4) return null;
    let value = 0;
    for (const part of parts) {
      if (!/^\d{1,3}$/.test(part)) return null;
      const octet = Number(part);
      if (octet > 255) return null;
      value = value * 256 + octet;
    }
    return value;
  }

  function linearContains(data: ReturnType<typeof parseRiskList>, ip: string): boolean {
    const value = ipv4ToIntLocal(ip);
    if (value == null) return false;
    if (data.ips.has(value)) return true;
    for (const { network, mask } of data.cidrs) {
      // /0 条目（mask === 0）覆盖全网：新语义是丢弃而非全匹配，参照实现同步跳过。
      if (mask === 0) continue;
      if (((value & mask) >>> 0) === network) return true;
    }
    return false;
  }

  function intToIp(value: number): string {
    return [24, 16, 8, 0].map((shift) => (value >>> shift) & 0xff).join(".");
  }

  // 确定性伪随机（mulberry32），测试不依赖 Math.random。
  function mulberry32(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  it("随机 CIDR 表 + 随机 IP：新旧实现逐个比对全一致", () => {
    const rand = mulberry32(20261106);
    const lines: string[] = [];
    for (let i = 0; i < 200; i += 1) {
      const network = Math.floor(rand() * 4294967296);
      const prefix = 8 + Math.floor(rand() * 25);
      lines.push(`${intToIp(network)}/${prefix}`);
    }
    const data = parseRiskList(lines.join("\n"));
    const probes: string[] = [];
    for (let i = 0; i < 2000; i += 1) probes.push(intToIp(Math.floor(rand() * 4294967296)));
    // 每条 CIDR 的起止与邻接地址都是边界，必查。
    for (const { network, mask } of data.cidrs) {
      const start = network >>> 0;
      const end = (network | ~mask) >>> 0;
      probes.push(intToIp(start), intToIp(end));
      if (start > 0) probes.push(intToIp(start - 1));
      if (end < 4294967295) probes.push(intToIp(end + 1));
    }
    for (const ip of probes) {
      expect(riskListContains(data, ip)).toBe(linearContains(data, ip));
    }
  });

  it("边界地址：/0 丢弃、/32 只匹配单点、跨段不命中", () => {
    const all = parseRiskList("0.0.0.0/0\n");
    expect(all.cidrs).toEqual([]);
    expect(all.ranges).toEqual([]);
    expect(riskListContains(all, "0.0.0.0")).toBe(false);
    expect(riskListContains(all, "255.255.255.255")).toBe(false);
    expect(riskListContains(all, "203.0.113.37")).toBe(false);

    const single = parseRiskList("203.0.113.37/32\n");
    expect(riskListContains(single, "203.0.113.37")).toBe(true);
    expect(riskListContains(single, "203.0.113.36")).toBe(false);
    expect(riskListContains(single, "203.0.113.38")).toBe(false);
    expect(single.ranges).toEqual([{ start: 3405803813, end: 3405803813 }]);

    const cross = parseRiskList("1.10.16.0/20\n");
    expect(riskListContains(cross, "1.10.16.0")).toBe(true);
    expect(riskListContains(cross, "1.10.31.255")).toBe(true);
    expect(riskListContains(cross, "1.10.32.0")).toBe(false);
    expect(riskListContains(cross, "1.10.15.255")).toBe(false);
  });

  it("重叠与相邻 CIDR 合并成一条区间，并集不变", () => {
    const data = parseRiskList("10.0.0.0/8\n10.1.0.0/16\n10.1.2.0/24\n192.0.2.0/25\n192.0.2.128/25\n");
    expect(data.ranges).toEqual([
      { start: 167772160, end: 184549375 },
      { start: 3221225984, end: 3221226239 },
    ]);
    for (const ip of ["10.0.0.1", "10.1.2.3", "10.255.255.255", "192.0.2.0", "192.0.2.255"]) {
      expect(riskListContains(data, ip)).toBe(true);
    }
    for (const ip of ["9.255.255.255", "11.0.0.0", "192.0.3.0"]) {
      expect(riskListContains(data, ip)).toBe(false);
    }
  });

  it("批量查询正确返回各维度命中与非法地址兜底", async () => {
    vi.stubGlobal("fetch", fetchMock());
    try {
      await loadRiskLists();
      const ips = ["1.2.3.4", "1.10.20.1", "203.0.113.7", "198.51.100.2", "8.8.8.8", "not-an-ip", "1.10.31.255"];
      expect(lookupSegmentRisks(ips)).toEqual([
        { tor: true, malicious: false, attacker: false, reported: false },
        { tor: false, malicious: true, attacker: false, reported: false },
        { tor: false, malicious: false, attacker: true, reported: false },
        { tor: false, malicious: false, attacker: false, reported: true },
        { tor: false, malicious: false, attacker: false, reported: false },
        { tor: false, malicious: false, attacker: false, reported: false },
        { tor: false, malicious: true, attacker: false, reported: false },
      ]);
    } finally {
      vi.unstubAllGlobals();
      resetRiskListsCache();
    }
  });

  it("4650 条 CIDR 的表上 256 格 × 4 表批量查询在可忽略时间内完成", () => {
    const rand = mulberry32(928);
    const lines: string[] = [];
    for (let i = 0; i < 4650; i += 1) {
      lines.push(`${intToIp(Math.floor(rand() * 4294967296))}/${16 + Math.floor(rand() * 17)}`);
    }
    const data = parseRiskList(lines.join("\n"));
    const ips = Array.from({ length: 256 }, (_, i) => `203.0.113.${i}`);
    const started = Date.now();
    for (let round = 0; round < 10; round += 1) {
      for (const ip of ips) {
        // 模拟 256 格 × 4 表：同一 IP 查 4 次，值解析只做一次
        const value = ipv4ToIntLocal(ip)!;
        for (let table = 0; table < 4; table += 1) {
          riskListContainsValue(data, value);
        }
      }
    }
    // 二分约 log2(4650)≈13 次比较/表；10 轮 × 1024 次查询远低于线性扫描的耗时量级。
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("encodeRiskList / decodeRiskList（紧凑缓存 v2）", () => {
  it("往返后 IP 与 CIDR（含掩码）完全一致", () => {
    const data = parseRiskList(
      "1.2.3.4\n5.6.7.8\n1.10.16.0/20\n1.10.16.9/20\n203.0.113.7\n",
    );
    const compact = encodeRiskList(data);
    const restored = decodeRiskList(compact);
    expect(restored?.ips).toEqual(data.ips);
    expect(restored?.cidrs).toEqual(data.cidrs);
    expect(restored && riskListContains(restored, "1.10.31.255")).toBe(true);
    expect(restored && riskListContains(restored, "1.10.32.0")).toBe(false);
  });

  it("空表也能往返", () => {
    const restored = decodeRiskList(encodeRiskList({ ips: new Set(), cidrs: [], ranges: [] }));
    expect(restored).toEqual({ ips: new Set(), cidrs: [], ranges: [] });
  });

  it("紧凑格式比裸文本小得多（1000 个 IP 约省一半以上）", () => {
    const lines = Array.from({ length: 1000 }, (_, index) => {
      const a = 10 + Math.floor(index / 65536);
      const b = Math.floor(index / 256) % 256;
      const c = index % 256;
      return `${a}.${b}.${c}.1`;
    });
    const text = `${lines.join("\n")}\n`;
    const compact = encodeRiskList(parseRiskList(text));
    expect(compact.length).toBeLessThan(text.length * 0.6);
  });

  it("损坏的紧凑缓存返回 null，调用方重新拉取", () => {
    expect(decodeRiskList("not-base64!!!")).toBeNull();
    expect(decodeRiskList("")).toBeNull();
    expect(decodeRiskList(null)).toBeNull();
    expect(decodeRiskList(123)).toBeNull();
    expect(decodeRiskList({})).toBeNull();
  });

  it("旧 v1 JSON 紧凑串不是合法 v2，解码返回 null、不解析成空表（S3-05）", () => {
    // F111 的旧 v1 串：{"v":1,"ips":"base64","cidrs":"base64"}。v2 解码器只认裸 base64
    // 二进制，v1 串必须返回 null（调用方重新拉取），绝不能逐行解析成空表写回 v2 投毒。
    expect(decodeRiskList('{"v":1,"ips":"AQIDBA==","cidrs":""}')).toBeNull();
    expect(decodeRiskList('{"v":1,"ips":"!!!","cidrs":""}')).toBeNull();
  });

  it("解码输出含 ranges 且 riskListContainsValue 可用（S3-04 合并树场景）", () => {
    const data = parseRiskList("1.10.16.0/20\n1.10.24.0/21\n1.10.16.0/20\n9.9.9.9\n");
    const restored = decodeRiskList(encodeRiskList(data));
    expect(restored).not.toBeNull();
    // 1.10.16.0/20（1.10.16.0–1.10.31.255）与 1.10.24.0/21（1.10.24.0–1.10.31.255）
    // 重叠，合并成一条区间；这正是合并树里 928 的 RiskListData 要求的 ranges 字段。
    expect(restored?.ranges).toEqual([{ start: 17436672, end: 17440767 }]);
    // 类型层面：解码结果可直接赋给 928 的 RiskListData（必填 ranges），不再报 TS2741。
    const asData: RiskListData | null = restored;
    expect(asData).not.toBeNull();
    // 1.10.20.1 = 17438721，落在区间内；1.10.32.0 = 17440768 在外。
    expect(restored && riskListContainsValue(restored, 17438721)).toBe(true);
    expect(restored && riskListContainsValue(restored, 17440768)).toBe(false);
    expect(restored && riskListContainsValue(restored, 151587081)).toBe(true); // 9.9.9.9 进 Set
  });

  it("紧凑缓存经 writeCached/readCached 往返后仍可解析（刷新后命中缓存）", () => {
    const store = fakeStore();
    const key = riskListCompactCacheKey("tor");
    const compact = encodeRiskList(parseRiskList(TOR_TEXT));
    writeCached(key, compact, Date.now(), store);
    const cached = readCached<string>(key, Date.now(), store);
    expect(cached).toBe(compact);
    const restored = decodeRiskList(cached);
    expect(restored && riskListContains(restored, "1.2.3.4")).toBe(true);
    expect(restored?.ranges).toEqual([]);
  });

  it("旧格式裸文本缓存仍可直接解析（平滑迁移）", () => {
    const store = fakeStore();
    const key = "komaritheme:risk-list:v1:tor";
    writeCached(key, TOR_TEXT, Date.now(), store);
    const cached = readCached<string>(key, Date.now(), store);
    expect(cached?.startsWith('{"v":1')).toBe(false);
    expect(cached != null && riskListContains(parseRiskList(cached), "5.6.7.8")).toBe(true);
  });
});

describe("loadRiskLists", () => {
  beforeEach(() => {
    resetRiskListsCache();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-06T12:00:00+08:00"));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetRiskListsCache();
  });

  it("四张表并行拉取成功后四个维度都可命中", async () => {
    vi.stubGlobal("fetch", fetchMock());
    const lists = await loadRiskLists();
    expect(lists.tor).not.toBeNull();
    expect(lists.malicious).not.toBeNull();
    expect(lists.attacker).not.toBeNull();
    expect(lists.reported).not.toBeNull();
    expect(lookupSegmentRisks(["1.2.3.4", "1.10.20.1", "9.9.9.9", "203.0.113.7", "198.51.100.2", "8.8.8.8"])).toEqual([
      { tor: true, malicious: false, attacker: false, reported: false },
      { tor: false, malicious: true, attacker: false, reported: false },
      { tor: false, malicious: true, attacker: false, reported: false },
      { tor: false, malicious: false, attacker: true, reported: false },
      { tor: false, malicious: false, attacker: false, reported: true },
      { tor: false, malicious: false, attacker: false, reported: false },
    ]);
  });

  it("批量查段一次返回每个 IP 四个维度的命中情况", async () => {
    vi.stubGlobal("fetch", fetchMock());
    await loadRiskLists();
    expect(lookupSegmentRisks(["1.2.3.4", "203.0.113.7", "8.8.8.8"])).toEqual([
      { tor: true, malicious: false, attacker: false, reported: false },
      { tor: false, malicious: false, attacker: true, reported: false },
      { tor: false, malicious: false, attacker: false, reported: false },
    ]);
  });

  it("一张表拉取失败时该维度为 null、其余维度照常工作", async () => {
    const okUrls = new Set(Object.keys(TEXTS));
    okUrls.delete(RISK_LIST_SOURCES.tor.url);
    const fetchSpy = fetchMock(okUrls);
    vi.stubGlobal("fetch", fetchSpy);
    const lists = await loadRiskLists();
    expect(lists.tor).toBeNull();
    expect(lists.malicious).not.toBeNull();
    expect(riskListsAvailable(lists)).toEqual({
      tor: false,
      malicious: true,
      attacker: true,
      reported: true,
    });
    expect(lookupSegmentRisks(["1.2.3.4", "203.0.113.8"])).toEqual([
      { tor: false, malicious: false, attacker: false, reported: false },
      { tor: false, malicious: false, attacker: true, reported: false },
    ]);
  });

  it("同一页内第二次调用直接用内存结果，不再发请求", async () => {
    const fetchSpy = fetchMock();
    vi.stubGlobal("fetch", fetchSpy);
    await loadRiskLists();
    await loadRiskLists();
    expect(fetchSpy).toHaveBeenCalledTimes(4);
  });

  it("四张全失败时不进内存缓存，下次调用重新拉取", async () => {
    const fetchSpy = fetchMock(new Set());
    vi.stubGlobal("fetch", fetchSpy);
    const lists = await loadRiskLists();
    expect(lists).toEqual({ tor: null, malicious: null, attacker: null, reported: null });
    await loadRiskLists();
    expect(fetchSpy).toHaveBeenCalledTimes(8);
  });

  it("v1 键里的旧 JSON 紧凑串不解析成空表：重新拉取并升级写回 v2（S3-05）", async () => {
    const store = fakeStore();
    // v1 键被旧版写成了 JSON 紧凑串（不是裸文本）：按裸文本逐行解析会得到空表。
    // 正确行为是重新拉取，不把空表当真表用。
    writeCached(
      "komaritheme:risk-list:v1:tor",
      '{"v":1,"ips":"AQIDBA==","cidrs":""}',
      Date.now(),
      store,
    );
    vi.stubGlobal("window", { localStorage: store });
    const fetchSpy = fetchMock();
    vi.stubGlobal("fetch", fetchSpy);
    const lists = await loadRiskLists();
    expect(lists.tor).not.toBeNull();
    expect(fetchSpy.mock.calls.some(([url]) => url === RISK_LIST_SOURCES.tor.url)).toBe(true);
    expect(lookupSegmentRisks(["1.2.3.4"])[0]?.tor).toBe(true);
    // 写回走 v2 键，且 v2 内容可解码、含 ranges。
    const upgraded = decodeRiskList(
      readCached<string>(riskListCompactCacheKey("tor"), Date.now(), store),
    );
    expect(upgraded).not.toBeNull();
    expect(upgraded?.ranges).toEqual([]);
    expect(upgraded && riskListContains(upgraded, "5.6.7.8")).toBe(true);
  });

  it("缓存 24 小时过期后读不到（service 依赖的 readCached/writeCached 逻辑）", () => {
    const store = fakeStore();
    const key = "komaritheme:risk-list:v1:tor";
    writeCached(key, TOR_TEXT, Date.now(), store);
    expect(readCached<string>(key, Date.now(), store)).toBe(TOR_TEXT);
    expect(readCached<string>(key, Date.now() + IP_PROFILE_TTL_MS + 1000, store)).toBeNull();
  });

  it("F100 总超时覆盖慢体传输：text() 一直不返回时 9 秒后返回 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_input: unknown, init?: { signal?: AbortSignal }) => {
        const signal = init?.signal;
        return {
          ok: true,
          text: () =>
            new Promise<string>((_resolve, reject) => {
              signal?.addEventListener(
                "abort",
                () => reject(new DOMException("aborted", "AbortError")),
                { once: true },
              );
            }),
        };
      }),
    );
    const promise = loadRiskLists();
    await vi.advanceTimersByTimeAsync(9_000);
    const lists = await promise;
    expect(lists).toEqual({ tor: null, malicious: null, attacker: null, reported: null });
  });
});

describe("parseRiskList 低分配解析 (F098)", () => {
  // 旧实现（split + 逐行 trim）作参照：新解析的结果必须与它一致。
  function parseRiskListReference(text: string): RiskListData {
    const ipv4 = (value: string): number | null => {
      let result = 0;
      let octet = 0;
      let digits = 0;
      let parts = 0;
      let index = 0;
      const length = value.length;
      while (index < length && value.charCodeAt(index) <= 32) index += 1;
      while (index < length) {
        const code = value.charCodeAt(index);
        if (code >= 48 && code <= 57) {
          octet = octet * 10 + (code - 48);
          digits += 1;
          if (digits > 3 || octet > 255) return null;
          index += 1;
          continue;
        }
        if (code === 46) {
          if (digits === 0) return null;
          result = result * 256 + octet;
          parts += 1;
          octet = 0;
          digits = 0;
          index += 1;
          continue;
        }
        break;
      }
      if (parts !== 3 || digits === 0) return null;
      while (index < length && value.charCodeAt(index) <= 32) index += 1;
      if (index !== length) return null;
      return result * 256 + octet;
    };
    const ips = new Set<number>();
    const cidrs: RiskListData["cidrs"] = [];
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line || line.startsWith("#")) continue;
      const slash = line.indexOf("/");
      if (slash === -1) {
        const ip = ipv4(line);
        if (ip != null) ips.add(ip);
        continue;
      }
      const network = ipv4(line.slice(0, slash));
      // F013：空前缀非法，整行跳过——不能按 Number("") === 0 算成 /0 毒化整表。
      const prefixText = line.slice(slash + 1).trim();
      if (prefixText === "") continue;
      const prefix = Number(prefixText);
      if (network == null || !Number.isInteger(prefix) || prefix <= 0 || prefix > 32) continue;
      const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
      cidrs.push({ network: (network & mask) >>> 0, prefix, mask });
    }
    // 参照实现也要建 ranges：与新解析的 ranges 逐项比对（sorted 同时比较
    // ips/cidrs/ranges，参照与新实现任一分叉都能测出来）。
    const intervals = cidrs
      .map(({ network, mask }) => ({ start: network >>> 0, end: (network | ~mask) >>> 0 }))
      .sort((a, b) => a.start - b.start || a.end - b.end);
    const ranges: Array<{ start: number; end: number }> = [];
    for (const interval of intervals) {
      const last = ranges[ranges.length - 1];
      if (last && interval.start <= last.end + 1) {
        if (interval.end > last.end) last.end = interval.end;
      } else {
        ranges.push({ ...interval });
      }
    }
    return { ips, cidrs, ranges };
  }

  function sorted(data: RiskListData) {
    return {
      ips: [...data.ips].sort((a, b) => a - b),
      cidrs: data.cidrs,
      ranges: data.ranges,
    };
  }

  it("与旧实现逐项一致：注释/空行/CRLF/首尾空白/非法行/空前缀", () => {
    const text = [
      "# 注释",
      "   # 前导空白注释",
      "",
      "   ",
      "1.2.3.4",
      "  5.6.7.8  ",
      "1.2.3.4\r",
      "1.10.16.0/20",
      "  10.0.0.0/8  ",
      "1.2.3.0/",
      "999.1.1.1/24",
      "10.0.0.0/33",
      "10.0.0.0/abc",
      "bad-line",
      "1.2.3.4.5",
      "1.2.3",
      "",
    ].join("\n");
    expect(sorted(parseRiskList(text))).toEqual(sorted(parseRiskListReference(text)));
    // 空前缀非法、整行跳过（F013）：绝不能按 Number("") === 0 算成 /0 毒化整表；
    // 显式写出的 /0 也丢弃（r11 B4）：/0 覆盖全网，只能是列表损坏或投毒。
    expect(parseRiskList("1.2.3.0/\n").cidrs).toEqual([]);
    expect(parseRiskList("1.2.3.0/0\n").cidrs).toEqual([]);
    // CRLF 行尾 \r 不影响解析。
    expect(parseRiskList("1.2.3.4\r\n5.6.7.8\r\n").ips.size).toBe(2);
  });

  it("与旧实现逐项一致：13 万行混合大表", () => {
    const lines: string[] = ["# firehol_level1", ""];
    for (let index = 0; index < 130_000; index += 1) {
      const a = index % 223;
      const b = Math.floor(index / 223) % 256;
      const c = Math.floor(index / 57121) % 256;
      if (index % 10 === 0) lines.push(`${a}.${b}.${c}.0/24`);
      else if (index % 7 === 0) lines.push(`# 注释 ${index}`);
      else if (index % 13 === 0) lines.push(`bad-${index}`);
      else lines.push(`${a}.${b}.${c}.${index % 250}`);
    }
    const text = lines.join("\n");
    expect(sorted(parseRiskList(text))).toEqual(sorted(parseRiskListReference(text)));
    // 并行负载下 5 秒默认超时会抖动（非断言失败）：显式放宽到 30 秒。
  }, 30_000);
});

describe("紧凑缓存 (F099)", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    resetRiskListsCache();
  });

  it("encode/decode 往返一致，含 CIDR 掩码归一化", () => {
    const data = parseRiskList("1.10.16.9/20\n9.9.9.9\n1.2.3.4\n");
    const decoded = decodeRiskList(encodeRiskList(data));
    expect(decoded).not.toBeNull();
    expect([...(decoded?.ips ?? [])].sort((a, b) => a - b)).toEqual([...data.ips].sort((a, b) => a - b));
    expect(decoded?.cidrs).toEqual(data.cidrs);
    expect(decodeRiskList("not-base64!!!")).toBeNull();
    expect(decodeRiskList(encodeRiskList({ ips: new Set(), cidrs: [], ranges: [] }))?.ips.size).toBe(0);
  });

  it("紧凑缓存命中直接解码，不发请求、不重解析", async () => {
    const store = fakeStore();
    vi.stubGlobal("window", { localStorage: store });
    const data = parseRiskList(LEVEL1_TEXT);
    writeCached(riskListCompactCacheKey("malicious"), encodeRiskList(data));
    const fetchSpy = vi.fn(async (input: unknown) => {
      const url = String(input);
      if (url === RISK_LIST_SOURCES.malicious.url) throw new Error("malicious must not fetch");
      return { ok: false, text: async () => "" };
    });
    vi.stubGlobal("fetch", fetchSpy);
    const lists = await loadRiskLists();
    expect(lists.malicious).not.toBeNull();
    expect(lookupSegmentRisks(["1.10.20.1", "9.9.9.9"]).map((item) => item.malicious)).toEqual([true, true]);
    expect(fetchSpy.mock.calls.some(([url]) => url === RISK_LIST_SOURCES.malicious.url)).toBe(false);
  });
});

describe("loadRiskLists 逐维度加载与重试 (F008/F101/F102)", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    resetRiskListsCache();
  });

  function makeDeferred<T>() {
    let resolve!: (value: T) => void;
    let reject!: (reason: unknown) => void;
    const promise = new Promise<T>((resolveFn, rejectFn) => {
      resolve = resolveFn;
      reject = rejectFn;
    });
    return { promise, resolve, reject };
  }

  it("F008 部分失败不冻结 24h：下次调用只重拉失败的维度", async () => {
    const okUrls = new Set(Object.keys(TEXTS));
    okUrls.delete(RISK_LIST_SOURCES.tor.url);
    vi.stubGlobal("fetch", fetchMock(okUrls));
    const first = await loadRiskLists();
    expect(first.tor).toBeNull();
    expect(first.malicious).not.toBeNull();
    const secondFetch = fetchMock();
    vi.stubGlobal("fetch", secondFetch);
    const second = await loadRiskLists();
    expect(second.tor).not.toBeNull();
    expect(lookupSegmentRisks(["1.2.3.4"])[0]?.tor).toBe(true);
    // 第二次只拉了失败的 tor 一张表，成功的三张走内存缓存。
    expect(secondFetch).toHaveBeenCalledTimes(1);
    expect(secondFetch).toHaveBeenCalledWith(
      RISK_LIST_SOURCES.tor.url,
      expect.objectContaining({}),
    );
  });

  it("F101 每完成一张就回调一次，不等最慢的表", async () => {
    const deferreds = new Map<string, ReturnType<typeof makeDeferred<unknown>>>();
    vi.stubGlobal(
      "fetch",
      vi.fn((input: unknown) => {
        const url = String(input);
        let deferred = deferreds.get(url);
        if (!deferred) {
          deferred = makeDeferred<unknown>();
          deferreds.set(url, deferred);
        }
        return deferred.promise;
      }),
    );
    const seen: string[] = [];
    const promise = loadRiskLists(undefined, (kind) => {
      seen.push(kind);
    });
    deferreds.get(RISK_LIST_SOURCES.tor.url)?.resolve({ ok: true, text: async () => TOR_TEXT });
    await vi.waitFor(() => expect(seen).toContain("tor"));
    expect(seen).toEqual(["tor"]);
    for (const [url, deferred] of deferreds) {
      if (url !== RISK_LIST_SOURCES.tor.url) {
        deferred.resolve({ ok: true, text: async () => TEXTS[url] ?? "" });
      }
    }
    const lists = await promise;
    expect(lists.tor).not.toBeNull();
    expect(lists.reported).not.toBeNull();
    expect([...seen].sort()).toEqual(["attacker", "malicious", "reported", "tor"]);
  });

  it("F102 卸载 abort 后不写共享缓存，下次调用重新拉取", async () => {
    const deferreds = new Map<string, ReturnType<typeof makeDeferred<unknown>>>();
    const fetchSpy = vi.fn((input: unknown) => {
      const url = String(input);
      let deferred = deferreds.get(url);
      if (!deferred) {
        deferred = makeDeferred<unknown>();
        deferreds.set(url, deferred);
      }
      return deferred.promise;
    });
    vi.stubGlobal("fetch", fetchSpy);
    const controller = new AbortController();
    const promise = loadRiskLists(controller.signal);
    await new Promise((resolve) => setTimeout(resolve, 0));
    controller.abort();
    for (const [url, deferred] of deferreds) {
      deferred.resolve({ ok: true, text: async () => TEXTS[url] ?? "" });
    }
    const lists = await promise;
    expect(lists).toEqual({ tor: null, malicious: null, attacker: null, reported: null });
    // abort 后内存没写：下次调用重新拉取四张表。
    vi.stubGlobal("fetch", fetchMock());
    const second = await loadRiskLists();
    expect(second.tor).not.toBeNull();
    expect(lookupSegmentRisks(["1.2.3.4"])[0]?.tor).toBe(true);
  });
});
