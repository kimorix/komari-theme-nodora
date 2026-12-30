import * as React from "react";
import { ScanSearch } from "lucide-react";
import { useNodeMeta } from "@/hooks/useNode";
import { availableFamilies, profileAddresses } from "./ipProfileAddresses";
import { IpProfileSheet } from "./IpProfileSheet";
import { useProfileParam } from "./useProfileParam";

interface IpProfileEntryProps {
  ipv4?: string | null;
  ipv6?: string | null;
  /** 节点公开备注原文，供“流媒体解锁”解析。 */
  remark?: string | null;
}

/** 详情页主信息卡上的“IP 画像”入口 + 抽屉。 */
export function IpProfileEntry({ ipv4, ipv6, remark }: IpProfileEntryProps) {
  const addresses = React.useMemo(() => profileAddresses(ipv4, ipv6), [ipv4, ipv6]);
  const { requested, show, close } = useProfileParam();
  const families = availableFamilies(addresses);
  if (families.length === 0) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        className="instance-chip ip-profile-trigger"
        onClick={() => show(families[0], { push: true })}
        aria-haspopup="dialog"
        aria-expanded={requested != null}
        title="查看 IP 类型、ASN、宣告前缀、多源定位与 C 段"
      >
        <ScanSearch size={12} strokeWidth={2.2} aria-hidden />
        IP 画像
        <span className="ip-profile-trigger-stack" aria-hidden>
          {families.map((family) => (
            <span key={family}>V{family}</span>
          ))}
        </span>
      </button>
      {requested != null ? (
        <IpProfileSheet
          addresses={addresses}
          requested={requested}
          streamRemark={remark}
          onFamily={show}
          onClose={close}
        />
      ) : null}
    </>
  );
}

/** 首页上的画像面板宿主：读 ?profile=&node=，节点没有可查地址时不渲染。 */
export function HomeIpProfile() {
  const { requested, nodeUuid, show, close } = useProfileParam();
  const meta = useNodeMeta(nodeUuid);
  const addresses = React.useMemo(
    () => profileAddresses(meta?.ipv4, meta?.ipv6),
    [meta?.ipv4, meta?.ipv6],
  );
  if (!meta || requested == null || availableFamilies(addresses).length === 0) {
    return null;
  }
  return (
    <IpProfileSheet
      addresses={addresses}
      requested={requested}
      title={meta.name}
      streamRemark={meta.public_remark}
      onFamily={show}
      onClose={close}
    />
  );
}
