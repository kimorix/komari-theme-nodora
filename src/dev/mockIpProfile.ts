// ?mock=1 下拦截 IP 画像用到的公开数据源，按真实接口的返回结构给出示例，不发任何外部请求。
// 每个模拟节点对应一种典型画像：原生数据中心 / 广播 / 城市分歧 / 家宽 / 任播 / 单源失败。

interface Scenario {
  asn: number;
  holder: string;
  prefix4: string;
  prefix6: string;
  rir: "APNIC" | "ARIN" | "RIPE NCC";
  registered: string;
  org: string;
  domain: string;
  ptr: (host: string) => string | null;
  geo: {
    ipinfo: [string, string, string] | null;
    ipwhois: [string, string, string, string] | null;
    ipapi: [string, string, string, string] | null;
    maxmind: [string, string] | null;
  };
  anycast?: boolean;
  /** 模拟限流/超时，用来展示静默降级。 */
  fail?: Array<"ipapi" | "ipinfo" | "ipwhois" | "maxmind">;
  asnPrefixes: [number, number];
}

const SCENARIOS: Record<string, Scenario> = {
  "11": {
    asn: 64496,
    holder: "EXAMPLE-JP - Example Cloud Japan",
    prefix4: "203.0.113.0/24",
    prefix6: "2001:db8::/32",
    rir: "APNIC",
    registered: "JP",
    org: "Example Cloud Japan",
    domain: "jp.example.com",
    ptr: (host) => (Number(host) % 5 === 0 ? null : `vm-${host}.tky.jp.example.com`),
    geo: {
      ipinfo: ["JP", "Tokyo", "Tokyo"],
      ipwhois: ["JP", "Japan", "Tokyo", "Tokyo"],
      ipapi: null,
      maxmind: ["JP", "Tokyo"],
    },
    fail: ["ipapi"],
    asnPrefixes: [412, 38],
  },
  "21": {
    asn: 64497,
    holder: "EXAMPLE-SG - Example Hosting Inc",
    prefix4: "203.0.113.0/25",
    prefix6: "2001:db8:21::/48",
    rir: "ARIN",
    registered: "US",
    org: "Example Hosting Inc",
    domain: "sg.example.net",
    ptr: (host) => (Number(host) % 5 === 0 ? null : `${host}.sg.example.net`),
    geo: {
      ipinfo: ["SG", "Singapore", "Singapore"],
      ipwhois: ["SG", "Singapore", "Central Singapore", "Singapore"],
      ipapi: ["SG", "Singapore", "Singapore", "Singapore"],
      maxmind: ["US", ""],
    },
    asnPrefixes: [268, 8],
  },
  "31": {
    asn: 64498,
    holder: "EXAMPLE-DE - Example Datacenter GmbH",
    prefix4: "203.0.113.0/24",
    prefix6: "2001:db8:31::/48",
    rir: "RIPE NCC",
    registered: "DE",
    org: "Example Datacenter GmbH",
    domain: "de.example.org",
    ptr: (host) => `static.${host}.113.0.203.clients.de.example.org`,
    geo: {
      ipinfo: ["DE", "Saxony", "Falkenstein"],
      ipwhois: ["DE", "Germany", "Saxony", "Falkenstein"],
      ipapi: ["DE", "Germany", "Bavaria", "Nuremberg"],
      maxmind: ["DE", ""],
    },
    asnPrefixes: [1196, 74],
  },
  "41": {
    asn: 7922,
    holder: "COMCAST-7922 - Comcast Cable Communications, LLC",
    prefix4: "203.0.113.0/26",
    prefix6: "2001:db8:40::/44",
    rir: "ARIN",
    registered: "US",
    org: "Comcast Cable Communications, LLC",
    domain: "comcast.net",
    ptr: (host) => `c-203-0-113-${host}.hsd1.ny.comcast.net`,
    geo: {
      ipinfo: ["US", "New York", "New York City"],
      ipwhois: ["US", "United States", "New York", "New York"],
      ipapi: ["US", "United States", "New York", "New York"],
      maxmind: ["US", "New York"],
    },
    asnPrefixes: [2841, 512],
  },
  "51": {
    asn: 13335,
    holder: "CLOUDFLARENET - Cloudflare, Inc.",
    prefix4: "203.0.113.0/24",
    prefix6: "2001:db8:51::/48",
    rir: "ARIN",
    registered: "US",
    org: "Cloudflare, Inc.",
    domain: "cloudflare.com",
    ptr: () => null,
    geo: {
      ipinfo: ["HK", "Hong Kong", "Hong Kong"],
      ipwhois: ["US", "United States", "California", "San Francisco"],
      ipapi: ["HK", "Hong Kong", "Hong Kong", "Hong Kong"],
      maxmind: null,
    },
    anycast: true,
    asnPrefixes: [5738, 2051],
  },
};

const FALLBACK: Scenario = {
  ...SCENARIOS["31"],
  asn: 64499,
  holder: "EXAMPLE-EU - Example Cloud Europe",
  org: "Example Cloud Europe",
  domain: "eu.example.org",
  registered: "FR",
  ptr: (host) => `ns${host}.ip-203-0-113.eu.example.org`,
  geo: {
    ipinfo: ["DE", "Hesse", "Frankfurt am Main"],
    ipwhois: ["DE", "Germany", "Hesse", "Frankfurt am Main"],
    ipapi: ["DE", "Germany", "Hesse", "Frankfurt am Main"],
    maxmind: ["DE", "Frankfurt am Main"],
  },
};

function scenarioFor(ip: string): Scenario {
  return SCENARIOS[lastPart(ip)] ?? FALLBACK;
}

function ipFromArpa(name: string): string | null {
  if (name.endsWith(".in-addr.arpa")) {
    return name.replace(".in-addr.arpa", "").split(".").reverse().join(".");
  }
  if (name.endsWith(".ip6.arpa")) {
    return "2001:db8::11";
  }
  return null;
}

function respond(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
  });
}

const delay = (ms: number) => new Promise((resolve) => window.setTimeout(resolve, ms));

const CUSTOM_HOSTS = ["mail", "www", "api", "mx1", "git", "shop", "cdn-edge", "db-primary", "status", "proxy-tokyo"];
const CUSTOM_DOMAINS = ["example.jp", "acme-cloud.io", "nekonet.dev"];

function lastPart(ip: string): string {
  return ip.split(ip.includes(":") ? ":" : ".").pop() ?? "";
}

/** 整段示例：机房模板 PTR 为主，夹杂一些业务自定义域名和未配反解的地址。 */
function mockPtr(host: string): string | null {
  const owner = SCENARIOS[host];
  if (owner) {
    return owner.ptr(host);
  }
  const n = Number(host);
  if (n % 9 === 4 || n % 13 === 6) {
    return null;
  }
  if (n % 11 === 3) {
    return `${CUSTOM_HOSTS[n % CUSTOM_HOSTS.length]}.${CUSTOM_DOMAINS[n % CUSTOM_DOMAINS.length]}`;
  }
  // 同段抽样时按“被画像节点”的风格命名。
  return scenarioFor(window.__mockIpProfileFocus ?? "").ptr(host);
}

function mockDns(url: URL) {
  const name = url.searchParams.get("name") ?? "";
  const ip = ipFromArpa(name) ?? "";
  const host = lastPart(ip);
  const isV6 = ip.includes(":");
  // 个别地址演示查询失败。
  if (!isV6 && Number(host) % 61 === 17) {
    return respond({ Status: 2 }, 502);
  }
  const ptr = isV6 ? null : mockPtr(host);
  return respond(
    ptr
      ? { Status: 0, Answer: [{ name, type: 12, TTL: 3600, data: `${ptr}.` }] }
      : { Status: 3, Authority: [] },
  );
}

function mockAnnouncedPrefixes(resource: string) {
  const asn = Number(resource.replace(/^AS/i, ""));
  const scenario = Object.values(SCENARIOS).find((item) => item.asn === asn) ?? FALLBACK;
  const [v4, v6] = scenario.asnPrefixes;
  const prefixes = [
    ...Array.from({ length: v4 }, (_, index) => ({
      prefix: `198.${index % 256}.${index % 200}.0/24`,
    })),
    ...Array.from({ length: v6 }, (_, index) => ({
      prefix: `2001:db8:${index.toString(16)}::/48`,
    })),
  ];
  return respond({ data: { prefixes, resource } });
}

function mockMaxmind(resource: string, scenario: Scenario) {
  if (!scenario.geo.maxmind || scenario.fail?.includes("maxmind")) {
    return respond({ data: { located_resources: [] } });
  }
  const [country, city] = scenario.geo.maxmind;
  return respond({
    data: {
      located_resources: [{ resource, locations: [{ country, city, covered_percentage: 100 }] }],
    },
  });
}

function mockRipe(url: URL) {
  const resource = url.searchParams.get("resource") ?? "";
  const call = url.pathname.split("/")[2];
  if (call === "announced-prefixes") {
    return mockAnnouncedPrefixes(resource);
  }
  window.__mockIpProfileFocus = resource;
  const scenario = scenarioFor(resource);
  const isV6 = resource.includes(":");
  const prefix = isV6 ? scenario.prefix6 : scenario.prefix4;
  switch (call) {
    case "prefix-overview":
      return respond({
        data: {
          announced: true,
          asns: [{ asn: scenario.asn, holder: scenario.holder }],
          resource: prefix,
          block: {
            resource: isV6 ? "2001:db8::/32" : "203.0.113.0/24",
            desc: `${scenario.rir} (Status: ALLOCATED)`,
          },
        },
      });
    case "rir-stats-country":
      return respond({
        data: { located_resources: [{ resource: prefix, location: scenario.registered }] },
      });
    case "maxmind-geo-lite":
      return mockMaxmind(resource, scenario);
    default:
      return respond({ data: {} });
  }
}

/** 这几家都把 IP 放在路径第一段。 */
function ipFromPath(url: URL) {
  return decodeURIComponent(url.pathname.split("/").filter(Boolean)[0] ?? "");
}

function mockIpinfo(url: URL) {
  const ip = ipFromPath(url);
  const scenario = scenarioFor(ip);
  if (!scenario.geo.ipinfo || scenario.fail?.includes("ipinfo")) {
    return respond({ error: { title: "Rate limit" } }, 429);
  }
  const [country, region, city] = scenario.geo.ipinfo;
  const ptr = ip.includes(":") ? null : scenario.ptr(lastPart(ip));
  return respond({
    ip,
    ...(ptr ? { hostname: ptr } : {}),
    city,
    region,
    country,
    org: `AS${scenario.asn} ${scenario.org}`,
    ...(scenario.anycast ? { anycast: true } : {}),
  });
}

function mockIpwhois(url: URL) {
  const ip = ipFromPath(url);
  const scenario = scenarioFor(ip);
  if (!scenario.geo.ipwhois || scenario.fail?.includes("ipwhois")) {
    return respond({ success: false, message: "rate limit" });
  }
  const [code, country, region, city] = scenario.geo.ipwhois;
  return respond({
    ip,
    success: true,
    country,
    country_code: code,
    region,
    city,
    connection: {
      asn: scenario.asn,
      org: scenario.org,
      isp: scenario.org,
      domain: scenario.domain,
    },
  });
}

function mockIpapi(url: URL) {
  const ip = ipFromPath(url);
  const scenario = scenarioFor(ip);
  if (!scenario.geo.ipapi || scenario.fail?.includes("ipapi")) {
    return respond({ error: true, reason: "RateLimited" }, 429);
  }
  const [code, country, region, city] = scenario.geo.ipapi;
  return respond({
    ip,
    network: ip.includes(":") ? scenario.prefix6 : scenario.prefix4,
    country_code: code,
    country_name: country,
    region,
    city,
    asn: `AS${scenario.asn}`,
    org: scenario.org,
  });
}

const HOST_HANDLERS: Record<string, (url: URL) => Response> = {
  "stat.ripe.net": mockRipe,
  "ipinfo.io": mockIpinfo,
  "ipwho.is": mockIpwhois,
  "ipapi.co": mockIpapi,
  "cloudflare-dns.com": mockDns,
};

/** DoH 单次很快（C 段要查 254 次），其它接口模拟真实的数百毫秒。 */
function mockLatency(hostname: string) {
  return hostname === "cloudflare-dns.com" ? 40 + Math.random() * 120 : 350 + Math.random() * 500;
}

export async function mockIpProfileFetch(url: URL): Promise<Response | null> {
  const handler = HOST_HANDLERS[url.hostname];
  if (!handler) {
    return null;
  }
  await delay(mockLatency(url.hostname));
  return handler(url);
}

declare global {
  interface Window {
    __mockIpProfileFocus?: string;
  }
}
