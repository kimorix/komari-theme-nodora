import { DAY_MS, HOUR_MS, MINUTE_MS } from "@/utils/time";

// 面板 ip-info 扩展的示例返回。

function location(name: string, country: string, code: string, city: string, lat: number, lon: number) {
  return {
    continent: "Asia",
    continent_code: "AS",
    country,
    country_code: code,
    registered_country: country,
    registered_country_code: code,
    region: city,
    region_code: null,
    city,
    postal_code: null,
    timezone: name,
    latitude: lat,
    longitude: lon,
    accuracy_radius: 20,
  };
}

const TOKYO = location("Asia/Tokyo", "Japan", "JP", "Tokyo", 35.6762, 139.6503);
const SINGAPORE = location("Asia/Singapore", "Singapore", "SG", "Singapore", 1.3521, 103.8198);

function familyOf(ip: string): 4 | 6 {
  return ip.includes(":") ? 6 : 4;
}

/** IPv4 演示广播地址，IPv6 演示原生地址。 */
function classification(family: 4 | 6) {
  const verdict =
    family === 4
      ? { type: "broadcast", label: "广播 IP (DE)", geolocated: "SG", registered: "DE" }
      : { type: "native", label: "原生 IP", geolocated: "JP", registered: "JP" };
  return {
    type: verdict.type,
    label: verdict.label,
    geolocated_country_code: verdict.geolocated,
    registered_country_code: verdict.registered,
    confidence: 96,
    source: "provider_verdict",
  };
}

function cacheMeta(ageMs: number, expiresInMs: number, staleInMs: number) {
  const now = Date.now();
  return {
    cache: "hit",
    stale: false,
    updated_at: new Date(now - ageMs).toISOString(),
    expires_at: new Date(now + expiresInMs).toISOString(),
    stale_until: new Date(now + staleInMs).toISOString(),
    warning: null,
  };
}

export const ipInfoStatus = {
  ok: true,
  data: {
    available: true,
    version: "0.0.1",
    schema_version: 5,
    mainland_china_excluded: true,
    capabilities: {
      geo: true,
      network: true,
      reputation: false,
      native_classification: true,
      global_latency: true,
      media_unlock: false,
      ai_unlock: false,
    },
  },
};

export function ipInfoLookup(uuid: string, ip: string) {
  const family = familyOf(ip);
  return {
    ok: true,
    data: {
      uuid,
      schema_version: 5,
      excluded: false,
      excluded_reason: null,
      address: { value: ip, family },
      location: uuid === "tokyo-edge-01" ? TOKYO : SINGAPORE,
      network: {
        asn: "AS13335",
        asn_number: 13335,
        organization: "Cloudflare, Inc.",
        operator: "Cloudflare, Inc.",
        network_type: "hosting",
        company_type: "hosting",
        route: family === 6 ? "2001:db8::/32" : "203.0.113.0/24",
        rir: "APNIC",
        domain: "cloudflare.com",
        datacenter: null,
      },
      classification: classification(family),
      reputation: {
        available: false,
        purity_score: null,
        risk_score: null,
        pollution_score: null,
        risk_level: null,
        pollution_level: null,
        positive_signal_count: 0,
        valid_signal_count: 0,
        signals: {
          proxy: false,
          tor: false,
          vpn: false,
          datacenter: null,
          abuser: false,
          crawler: false,
        },
        database_scores: {},
        database_signals: {},
        available_sources: [],
        failed_sources: [],
        method: { id: "not-exposed", status: "unavailable" },
      },
      capabilities: { media_unlock: false, ai_unlock: false },
      provider: {
        id: "net-coffee",
        name: "Net.Coffee",
        homepage: "https://ip.net.coffee",
        base_source: "net-coffee",
        quality_sources: [],
        security_data_available: false,
      },
    },
    meta: cacheMeta(14 * MINUTE_MS, 23 * HOUR_MS, 7 * DAY_MS),
  };
}

export function ipInfoLatency(uuid: string, ip: string) {
  const family = familyOf(ip);
  return {
    ok: true,
    data: {
      uuid,
      schema_version: 5,
      address: { value: ip, family },
      classification: classification(family),
      latency: {
        nodes: [
          { id: "n02", name: "香港", city: "香港", country_code: "HK", latency_ms: 19, status: "ok" },
          { id: "n03", name: "日本", city: "东京", country_code: "JP", latency_ms: 30, status: "ok" },
          { id: "n04", name: "新加坡", city: "新加坡", country_code: "SG", latency_ms: 51, status: "ok" },
          { id: "n09", name: "美西", city: "洛杉矶", country_code: "US", latency_ms: 129, status: "ok" },
          { id: "n11", name: "加拿大", city: "温哥华", country_code: "CA", latency_ms: 140, status: "ok" },
          { id: "n13", name: "德国", city: "法兰克福", country_code: "DE", latency_ms: 237, status: "ok" },
        ],
        available_count: 6,
        timeout_count: 0,
        provider_cached: false,
      },
      provider: {
        id: "net-coffee",
        name: "Net.Coffee",
        homepage: "https://ip.net.coffee",
        classification_available: true,
        latency_available: true,
      },
    },
    meta: cacheMeta(3 * MINUTE_MS, 57 * MINUTE_MS, DAY_MS),
  };
}
