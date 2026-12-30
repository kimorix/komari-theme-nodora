import * as React from "react";
import { ScanSearch } from "lucide-react";
import { prefixSizeLabel, segmentOf } from "./ipAddress";
import type { IpProfile } from "./ipProfileModel";
import { PrefixStrip } from "./PrefixStrip";
import { ProfileRow } from "./ProfileRow";
import { SegmentGrid } from "./SegmentGrid";
import { useIpProfileThirdPartyEnabled, useIpSegment } from "./useIpProfile";

/** C 段 / 前缀段卡片：宣告前缀、ASN 宣告规模，IPv4 另有 256 格反查。 */
export function SegmentCard({ profile }: { profile: IpProfile }) {
  const isV4 = profile.family === 4;
  // ASN 宣告数属于“前缀段”信息：IPv4 随网格一起在点开后查，IPv6 打开画像即查（只有一次请求）。
  const [requested, setRequested] = React.useState(!isV4);
  const thirdParty = useIpProfileThirdPartyEnabled();
  const segment = useIpSegment(profile.ip, profile.asn, requested && thirdParty.enabled);
  const prefixes = segment.data?.asnPrefixes;
  const prefixSize = prefixSizeLabel(profile.prefix);

  return (
    <section className="ip-profile-card">
      <h3>
        <ScanSearch size={14} strokeWidth={2} aria-hidden />
        {isV4 ? "C 段画像" : "前缀段"}
        <code className="ip-profile-seg">{segmentOf(profile.ip)}</code>
      </h3>
      <dl>
        <ProfileRow label="所属宣告前缀" mono>
          {profile.prefix ?? "—"}
          {prefixSize && <span className="ip-profile-sub">{prefixSize}</span>}
        </ProfileRow>
        {prefixes && profile.asn ? (
          <ProfileRow label={`AS${profile.asn} 宣告`}>
            IPv4 {prefixes.v4.toLocaleString("en-US")} 段 · IPv6{" "}
            {prefixes.v6.toLocaleString("en-US")} 段
          </ProfileRow>
        ) : null}
      </dl>
      {isV4 ? (
        <>
          <PrefixStrip prefix={profile.prefix} ip={profile.ip} />
          <SegmentGrid
            ip={profile.ip}
            thirdPartyEnabled={thirdParty.enabled}
            onExpand={() => setRequested(true)}
          />
        </>
      ) : (
        <p className="ip-profile-muted ip-profile-note">
          IPv6 段空间过大，不做逐个反查，只展示 /48 与前缀信息。
        </p>
      )}
    </section>
  );
}
