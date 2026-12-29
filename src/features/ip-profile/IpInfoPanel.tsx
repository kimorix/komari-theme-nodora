import * as React from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Activity, Globe2, RadioTower, RefreshCw } from "lucide-react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { Flag } from "@/components/ui/Flag";
import { useIpNetworkProfile } from "./useIpNetworkProfile";
import { forceRefreshIpInfo, selectIpClassification, type IpInfoLookup } from "./ipInfo";
import clsx from "clsx";

function joinText(values: Array<string | null | undefined>) {
  return values.filter(Boolean).join(" · ") || "暂无数据";
}

function formatUpdatedAt(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) {
    return "";
  }
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function latencyTone(value: number | null | undefined) {
  if (value == null) {
    return "is-unavailable";
  }
  if (value <= 80) {
    return "is-good";
  }
  if (value <= 180) {
    return "is-medium";
  }
  return "is-slow";
}

function InfoRow({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="ip-info-row">
      <span>{label}</span>
      <strong>{value || "暂无数据"}</strong>
    </div>
  );
}

type IpInfoData = IpInfoLookup["data"];
type NetworkProfileQuery = ReturnType<typeof useIpNetworkProfile>;
type NetworkProfile = NonNullable<NetworkProfileQuery["data"]>;
type LatencyNode = NetworkProfile["data"]["latency"]["nodes"][number];
type Classification = ReturnType<typeof selectIpClassification>;

/** 全球延迟还在检测时的占位卡片数。 */
const LATENCY_PLACEHOLDERS = 6;

function classificationTitle(classification: NonNullable<Classification>) {
  switch (classification.type) {
    case "broadcast":
      return `定位国家 ${classification.geolocated_country_code ?? "未知"}，注册国家 ${classification.registered_country_code ?? "未知"}`;
    case "native":
      return "定位国家与注册国家一致";
    case "anycast":
      return "该地址使用任播网络";
    default:
      return undefined;
  }
}

function formatLatency(node: LatencyNode) {
  if (node.latency_ms != null) {
    return `${node.latency_ms}ms`;
  }
  return node.status === "timeout" ? "超时" : "—";
}

function AddressRow({
  data,
  classification,
}: {
  data: IpInfoData;
  classification: Classification;
}) {
  return (
    <div className="ip-info-address">
      <span className="ip-info-family">IPv{data.address.family}</span>
      <strong>{data.address.value}</strong>
      {classification?.label && classification.type !== "unknown" ? (
        <span
          className={`ip-info-native-badge is-${classification.type}`}
          title={classificationTitle(classification)}
        >
          {classification.label}
        </span>
      ) : null}
    </div>
  );
}

function LocationSection({ location }: { location: IpInfoData["location"] }) {
  const hasCoordinates = location.latitude != null && location.longitude != null;
  return (
    <section className="ip-info-section">
      <h3><Globe2 size={15} />地理信息</h3>
      <InfoRow label="位置" value={joinText([location.country, location.region, location.city])} />
      <InfoRow
        label="注册地"
        value={joinText([location.registered_country, location.registered_country_code])}
      />
      <InfoRow label="时区" value={location.timezone} />
      <InfoRow
        label="坐标"
        value={hasCoordinates ? `${location.latitude}, ${location.longitude}` : null}
      />
    </section>
  );
}

function NetworkSection({ network }: { network: IpInfoData["network"] }) {
  return (
    <section className="ip-info-section">
      <h3><RadioTower size={15} />网络信息</h3>
      <InfoRow label="ASN" value={network.asn} />
      <InfoRow label="运营商" value={network.operator ?? network.organization} />
      <InfoRow label="网络类型" value={network.network_type ?? network.company_type} />
      <InfoRow label="网段 / 主机名" value={joinText([network.route, network.domain])} />
    </section>
  );
}

function LatencyCards({ query }: { query: NetworkProfileQuery }) {
  if (query.isPending) {
    return (
      <div className="ip-info-latency-grid" aria-label="正在检测全球延迟">
        {Array.from({ length: LATENCY_PLACEHOLDERS }, (_, index) => (
          <div className="ip-info-latency-card is-loading" key={index} />
        ))}
      </div>
    );
  }
  const nodes = query.data?.data.latency.nodes ?? [];
  if (nodes.length === 0) {
    return (
      <div className="ip-info-latency-empty">全球节点暂时无法完成检测，请稍后再试。</div>
    );
  }
  return (
    <div className="ip-info-latency-grid">
      {nodes.map((node) => (
        <div className={`ip-info-latency-card ${latencyTone(node.latency_ms)}`} key={node.id}>
          <span className="ip-info-latency-flag" aria-hidden="true">
            <Flag region={node.country_code} size={16} />
          </span>
          <strong>{node.name}</strong>
          <small>{node.city}</small>
          <b>{formatLatency(node)}</b>
        </div>
      ))}
    </div>
  );
}

function latencySummary({ isPending, data }: NetworkProfileQuery) {
  if (isPending) {
    return "检测中";
  }
  const latency = data?.data.latency;
  return latency
    ? `${latency.available_count}/${latency.nodes.length} 个节点可用`
    : "暂不可用";
}

function LatencySection({ query }: { query: NetworkProfileQuery }) {
  const meta = query.data?.meta;
  return (
    <section className="ip-info-section ip-info-latency">
      <div className="ip-info-section-heading">
        <h3><Activity size={15} />全球延迟检测</h3>
        <span>{latencySummary(query)}</span>
      </div>
      <LatencyCards query={query} />
      <div className="ip-info-latency-note">
        <span>由 Net.Coffee 全球节点探测，结果缓存 1 小时</span>
        {meta ? (
          <span>{meta.stale ? "缓存数据" : `更新于 ${formatUpdatedAt(meta.updated_at)}`}</span>
        ) : null}
      </div>
    </section>
  );
}

/** 强制刷新当前地址，成功后让基础信息与全球延迟两路查询重新取数。 */
function useRefreshIpInfo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ uuid, ip }: { uuid: string; ip: string; queryAddress: string }) =>
      forceRefreshIpInfo(uuid, ip),
    onSuccess: async (_data, { uuid, ip, queryAddress }) => {
      const keys = [
        ["ip-info", "lookup", uuid, queryAddress],
        ["ip-info", "network-profile", uuid, ip],
      ];
      await Promise.all(
        keys.map((queryKey) => queryClient.invalidateQueries({ queryKey, exact: true })),
      );
    },
  });
}

function RefreshStatus({ refresh }: { refresh: ReturnType<typeof useRefreshIpInfo> }) {
  const failure = refresh.error instanceof Error ? refresh.error.message : "刷新失败，请稍后再试。";
  const message = refresh.isError ? failure : refresh.data;
  return message ? <p className="ip-info-refresh-error" role="status">{message}</p> : null;
}

export function IpInfoPanel({ lookups }: { lookups: IpInfoLookup[] }) {
  const families = React.useMemo(
    () => [...lookups].sort((a, b) => a.data.address.family - b.data.address.family),
    [lookups],
  );
  const [selectedAddress, setSelectedAddress] = React.useState("");
  // 选中的地址从列表里消失（换节点、地址变更）时自动退回第一个。
  const selected =
    families.find((entry) => entry.data.address.value === selectedAddress) ?? families[0];
  const uuid = selected?.data.uuid ?? "";
  const ip = selected?.data.address.value ?? "";
  const networkProfile = useIpNetworkProfile(uuid, ip);
  const refresh = useRefreshIpInfo();
  if (!selected) {
    return null;
  }
  const { data, meta, queryAddress } = selected;

  return (
    <InstancePanel
      className="ip-info-panel"
      title="IP 信息"
      description="地理与网络信息由 IP 信息插件提供；全球延迟按需检测。"
      aside={
        <div className="ip-info-panel-actions">
          <span className="ip-info-updated">
            {meta.stale ? "缓存数据" : "更新于"} {formatUpdatedAt(meta.updated_at)}
          </span>
          <button
            type="button"
            className={clsx("ip-info-refresh", refresh.isPending && "is-spinning")}
            onClick={() => refresh.mutate({ uuid, ip, queryAddress })}
            disabled={refresh.isPending}
            aria-busy={refresh.isPending}
            aria-label={`刷新当前 IPv${data.address.family} 信息`}
            title={`刷新当前 IPv${data.address.family} 的基础信息与全球延迟`}
          >
            <RefreshCw size={13} aria-hidden />
            <span>{refresh.isPending ? "刷新中" : "刷新"}</span>
          </button>
        </div>
      }
    >
      {families.length > 1 && (
        <div className="instance-segmented ip-info-family-switch" aria-label="IP 地址类型">
          {families.map(({ data: { address } }) => (
            <button
              key={address.value}
              type="button"
              data-active={address.value === ip ? "true" : "false"}
              aria-pressed={address.value === ip}
              disabled={refresh.isPending}
              onClick={() => {
                refresh.reset();
                setSelectedAddress(address.value);
              }}
            >
              IPv{address.family}
            </button>
          ))}
        </div>
      )}
      <AddressRow
        data={data}
        classification={selectIpClassification(
          data.classification,
          networkProfile.data?.data.classification,
        )}
      />
      <RefreshStatus refresh={refresh} />
      <div className="ip-info-detail-grid">
        <LocationSection location={data.location} />
        <NetworkSection network={data.network} />
      </div>
      <LatencySection query={networkProfile} />
    </InstancePanel>
  );
}
