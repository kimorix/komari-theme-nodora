import { useQuery } from "@tanstack/react-query";
import { getIpInfo, getIpInfoStatus, type IpInfoLookup } from "./ipInfo";
import { getCountryCodeFromRegion } from "@/utils/geo";

function cleanAddress(value: string | null | undefined) {
  const address = String(value ?? "").trim();
  if (!address) {
    return "";
  }
  if (address.startsWith("[") && address.endsWith("]")) {
    return address.slice(1, -1);
  }
  return address;
}

function useAddressLookup(uuid: string, ip: string, enabled: boolean) {
  return useQuery({
    queryKey: ["ip-info", "lookup", uuid, ip],
    queryFn: ({ signal }) => getIpInfo(uuid, ip, signal),
    enabled: enabled && Boolean(uuid && ip),
    ...IP_INFO_QUERY_OPTIONS,
  });
}

// ip-info 两路查询共用同一缓存策略：5 分钟新鲜、30 分钟回收、不重试、不随窗口聚焦重查。
const IP_INFO_QUERY_OPTIONS = {
  staleTime: 5 * 60_000,
  gcTime: 30 * 60_000,
  retry: false,
  refetchOnWindowFocus: false,
} as const;

export function useIpInfo(
  uuid: string,
  ipv4?: string,
  ipv6?: string,
  region?: string,
  enabled = true,
) {
  const address4 = cleanAddress(ipv4);
  const address6 = cleanAddress(ipv6);
  const hasAddress = Boolean(address4 || address6);
  const excludedByBackendRegion = getCountryCodeFromRegion(region) === "CN";
  const statusQuery = useQuery({
    queryKey: ["ip-info", "status"],
    queryFn: ({ signal }) => getIpInfoStatus(signal),
    enabled: Boolean(enabled && uuid && hasAddress && !excludedByBackendRegion),
    ...IP_INFO_QUERY_OPTIONS,
  });
  const pluginAvailable = enabled && !excludedByBackendRegion && statusQuery.data?.available === true;
  const ipv4Query = useAddressLookup(uuid, address4, pluginAvailable);
  const ipv6Query = useAddressLookup(uuid, address6, pluginAvailable);
  const lookups = !enabled || excludedByBackendRegion
    ? []
    : [ipv4Query.data, ipv6Query.data].filter(
        (entry): entry is IpInfoLookup => Boolean(entry && !entry.data.excluded),
      );

  return {
    available: lookups.length > 0,
    lookups,
  };
}
