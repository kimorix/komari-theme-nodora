import * as React from "react";
import type { ReactNode } from "react";
import { ArrowRight, Check, Copy, Globe2, Network } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { prefixSizeLabel } from "./ipAddress";
import {
  SOURCE_LABELS,
  classifyOrigin,
  inferNetworkKind,
  mergeGeo,
  type IpProfile,
} from "./ipProfileModel";
import { ProfileRow } from "./ProfileRow";
import { SegmentCard } from "./SegmentCard";

const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["zh-CN"], { type: "region" });
  } catch {
    return null;
  }
})();

function countryName(code: string | null, fallback?: string | null) {
  if (!code) {
    return fallback ?? "未知";
  }
  try {
    return regionNames?.of(code) ?? fallback ?? code;
  } catch {
    return fallback ?? code;
  }
}

/** “新加坡 · Singapore · Singapore” 这类重复去掉：地区/城市等于国家英文名或彼此相同就不再列出。 */
function placeLine(code: string | null, country: string | null, region: string | null, city: string | null) {
  const seen = new Set([country, code].filter(Boolean).map((value) => value!.toLowerCase()));
  const parts = [countryName(code, country)];
  for (const part of [region, city]) {
    if (!part || seen.has(part.toLowerCase())) {
      continue;
    }
    seen.add(part.toLowerCase());
    parts.push(part);
  }
  return parts.join(" · ");
}

const TIME_FORMAT = new Intl.DateTimeFormat("zh-CN", {
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function CopyIp({ ip }: { ip: string }) {
  const [copied, setCopied] = React.useState(false);
  React.useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1400);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <>
      <button
        type="button"
        className="ip-profile-icon-btn"
        aria-label={copied ? "已复制" : "复制 IP"}
        title={copied ? "已复制" : "复制 IP"}
        onClick={() => {
          void navigator.clipboard?.writeText(ip).then(() => setCopied(true), () => undefined);
        }}
      >
        {copied ? <Check size={14} strokeWidth={2.4} aria-hidden /> : <Copy size={14} strokeWidth={2} aria-hidden />}
      </button>
      {/* 复制成功只换 aria-label 与图标时读屏用户得不到反馈，这里单独宣告一次。 */}
      <span className="sr-only" role="status">
        {copied ? "已复制" : ""}
      </span>
    </>
  );
}

function splitHolder(holder: string | null) {
  if (!holder) {
    return { handle: null, name: null };
  }
  const index = holder.indexOf(" - ");
  if (index < 0) {
    return { handle: null, name: holder };
  }
  return { handle: holder.slice(0, index).trim(), name: holder.slice(index + 3).trim() };
}

/** 多个来源的定位是否一致；只有一个来源时没有可比的，不显示。 */
function GeoAgreement({ places }: { places: ReturnType<typeof mergeGeo> }) {
  if (places.length > 1) {
    const countries = new Set(places.map((place) => place.countryCode));
    return (
      <span className="ip-profile-pill" data-tone="warn">
        {countries.size > 1 ? "国家不一致" : "城市不一致"}
      </span>
    );
  }
  const sourceCount = places[0]?.sources.length ?? 0;
  return sourceCount > 1 ? (
    <span className="ip-profile-pill">{sourceCount} 源一致</span>
  ) : null;
}

export function ProfileBody({ profile, after }: { profile: IpProfile; after?: ReactNode }) {
  const origin = classifyOrigin(profile);
  const holder = splitHolder(profile.asnHolder);
  const kind = inferNetworkKind({
    asnHolder: profile.asnHolder,
    org: profile.org,
    domain: profile.domain,
    ptr: profile.ptr,
  });
  const merged = mergeGeo(profile.geo);
  const prefixSize = prefixSizeLabel(profile.prefix);
  const failed = profile.sources.filter((source) => !source.ok);
  const okLabels = [...new Set(profile.sources.filter((source) => source.ok).map((source) => SOURCE_LABELS[source.id]))];
  const failedLabels = [...new Set(failed.map((source) => SOURCE_LABELS[source.id]))].filter(
    (label) => !okLabels.includes(label),
  );

  return (
    <div className="ip-profile-body">
      <section className="ip-profile-identity">
        <div className="ip-profile-ip">
          <span className="ip-profile-family-tag">IPv{profile.family}</span>
          <code>{profile.ip}</code>
          <CopyIp ip={profile.ip} />
        </div>
        <div className="ip-profile-badges">
          <span className="ip-profile-badge" data-tone={origin.type} title={origin.detail}>
            {origin.label}
          </span>
          <span
            className="ip-profile-badge"
            data-tone={`kind-${kind.kind}`}
            title={kind.reason ? `依据名称关键词“${kind.reason}”推断，仅供参考` : "名称中没有可判断的关键词"}
          >
            {kind.label}
            <small>推断</small>
          </span>
          {profile.announced === false && (
            <span className="ip-profile-badge" data-tone="unknown">未见宣告</span>
          )}
        </div>
        <div className="ip-profile-origin" aria-label="注册地与定位地对比">
          <div>
            <span>注册地</span>
            <strong>
              <Flag region={origin.registered ?? undefined} size={13} decorative />
              {countryName(origin.registered)}
            </strong>
            <small>{profile.rir ?? "RIR 未知"}</small>
          </div>
          <ArrowRight size={14} strokeWidth={2} aria-hidden className="ip-profile-origin-arrow" />
          <div>
            <span>定位地</span>
            <strong>
              <Flag region={origin.located ?? undefined} size={13} decorative />
              {countryName(origin.located)}
            </strong>
            <small>{merged.length > 0 ? `${profile.geo.filter((g) => g.countryCode).length} 个来源` : "无定位"}</small>
          </div>
        </div>
      </section>

      <section className="ip-profile-card">
        <h3>
          <Network size={14} strokeWidth={2} aria-hidden />
          网络归属
        </h3>
        <dl>
          <ProfileRow label="ASN" mono>
            {profile.asn ? `AS${profile.asn}` : "—"}
            {holder.handle && <span className="ip-profile-sub">{holder.handle}</span>}
          </ProfileRow>
          <ProfileRow label="运营商 / 组织">{profile.org ?? holder.name ?? "—"}</ProfileRow>
          <ProfileRow label="宣告前缀" mono>
            {profile.prefix ?? "—"}
            {prefixSize && <span className="ip-profile-sub">{prefixSize}</span>}
          </ProfileRow>
          <ProfileRow label="RIR · 注册国家">
            {[profile.rir, profile.registeredCountry ? `${countryName(profile.registeredCountry)} ${profile.registeredCountry}` : null]
              .filter(Boolean)
              .join(" · ") || "—"}
          </ProfileRow>
          <ProfileRow label="反向解析" mono>
            {profile.ptr ?? <span className="ip-profile-muted">无 PTR 记录</span>}
          </ProfileRow>
        </dl>
      </section>

      <section className="ip-profile-card">
        <h3>
          <Globe2 size={14} strokeWidth={2} aria-hidden />
          地理定位
          <GeoAgreement places={merged} />
        </h3>
        {merged.length === 0 ? (
          <p className="ip-profile-muted">各来源均未给出定位。</p>
        ) : (
          <ul className="ip-profile-geo">
            {merged.map((item) => (
              <li key={`${item.countryCode}-${item.city ?? ""}`}>
                <Flag region={item.countryCode ?? undefined} size={14} decorative />
                <div>
                  <strong>
                    {placeLine(item.countryCode, item.country, item.region, item.city)}
                  </strong>
                  <span className="ip-profile-geo-sources">
                    {item.sources.map((source) => (
                      <span key={source}>{SOURCE_LABELS[source]}</span>
                    ))}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <SegmentCard profile={profile} />

      {after}

      <p className="ip-profile-foot">
        数据：{okLabels.join(" · ") || "—"}
        {failedLabels.length > 0 && <span>（{failedLabels.join("、")} 未响应）</span>}
        <span className="ip-profile-foot-time">· {TIME_FORMAT.format(profile.fetchedAt)} 查询，缓存 24 小时</span>
      </p>
    </div>
  );
}
