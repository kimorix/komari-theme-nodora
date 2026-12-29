import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocation, useNavigate, useSearchParams } from "react-router";
import clsx from "clsx";
import {
  ArrowRight,
  Check,
  Copy,
  Fingerprint,
  Globe2,
  Network,
  RefreshCw,
  ScanSearch,
  X,
} from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import {
  readSegmentGrid,
  useIpProfile,
  useIpProfileThirdPartyEnabled,
  useIpSegment,
} from "./useIpProfile";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useNodeMeta } from "@/hooks/useNode";
import { lockBodyScroll } from "@/utils/scrollLock";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { PrefixStrip, SegmentGrid, isSegmentCellSheetOpen } from "./SegmentGrid";
import { StreamUnlockCard } from "./StreamUnlockCard";
// 分段按钮样式在 subpage-panel.css；从首页直接打开画像时没有别的页面会带上它。
import "@/styles/subpage-panel.css";
import "@/features/ip-profile/styles/ip-profile.css";
import "@/features/ip-profile/styles/ip-segment-grid.css";
import {
  SOURCE_LABELS,
  classifyOrigin,
  cleanIp,
  inferNetworkKind,
  isProfileableIp,
  mergeGeo,
  prefixSizeLabel,
  segmentOf,
  type IpFamily,
  type IpProfile,
} from "./ipProfileModel";
import { IP_PROFILE_NODE_PARAM, IP_PROFILE_PARAM, PUSHED_FLAG } from "./ipProfileNav";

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

interface IpProfileAddresses {
  v4: string | null;
  v6: string | null;
}

/** 只有完整的公网地址才给画像入口；访客拿到的空值/打码值一律视为没有。 */
export function profileAddresses(ipv4?: string | null, ipv6?: string | null): IpProfileAddresses {
  const v4 = cleanIp(ipv4);
  const v6 = cleanIp(ipv6);
  return {
    v4: isProfileableIp(v4) && !v4.includes(":") ? v4 : null,
    v6: isProfileableIp(v6) && v6.includes(":") ? v6 : null,
  };
}

function parseFamilyParam(value: string | null): IpFamily | null {
  if (value === "v4" || value === "4") {
    return 4;
  }
  if (value === "v6" || value === "6") {
    return 6;
  }
  return null;
}

/**
 * 详情页主信息卡上的“IP 画像”入口 + 抽屉。打开状态写进网址 ?profile=v4|v6，
 * 首页 V4/V6 标签也能直接深链进来；手机端返回手势即可关闭。
 */
export function IpProfileEntry({
  ipv4,
  ipv6,
  remark,
}: {
  ipv4?: string | null;
  ipv6?: string | null;
  /** 节点公开备注原文：末尾可能带流媒体检测块，画像里解析成「流媒体解锁」。 */
  remark?: string | null;
}) {
  const addresses = useMemo(() => profileAddresses(ipv4, ipv6), [ipv4, ipv6]);
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const requested = parseFamilyParam(searchParams.get(IP_PROFILE_PARAM));
  const available: IpFamily[] = [addresses.v4 ? 4 : null, addresses.v6 ? 6 : null].filter(
    (family): family is IpFamily => family != null,
  );
  const family: IpFamily | null =
    requested && available.includes(requested) ? requested : requested ? available[0] ?? null : null;
  const open = family != null;

  if (available.length === 0) {
    return null;
  }

  const pushed = Boolean((location.state as Record<string, unknown> | null)?.[PUSHED_FLAG]);
  const setFamily = (next: IpFamily | null, mode: "push" | "replace") => {
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next == null) {
          params.delete(IP_PROFILE_PARAM);
        } else {
          params.set(IP_PROFILE_PARAM, `v${next}`);
        }
        return params;
      },
      {
        replace: mode === "replace",
        preventScrollReset: true,
        state: next != null && (mode === "push" || pushed) ? { [PUSHED_FLAG]: true } : null,
      },
    );
  };

  const openSheet = () => setFamily(available[0], "push");
  const closeSheet = () => {
    if (pushed) {
      navigate(-1);
    } else {
      setFamily(null, "replace");
    }
  };

  return (
    <>
      <button
        type="button"
        className="instance-chip ip-profile-trigger"
        onClick={openSheet}
        aria-haspopup="dialog"
        aria-expanded={open}
        title="查看 IP 类型、ASN、宣告前缀、多源定位与 C 段"
      >
        <ScanSearch size={12} strokeWidth={2.2} aria-hidden />
        IP 画像
        <span className="ip-profile-trigger-stack" aria-hidden>
          {available.map((item) => (
            <span key={item}>V{item}</span>
          ))}
        </span>
      </button>
      {open && family != null ? (
        <IpProfileSheet
          addresses={addresses}
          family={family}
          streamRemark={remark}
          onFamily={(next) => setFamily(next, "replace")}
          onClose={closeSheet}
        />
      ) : null}
    </>
  );
}

/** 首页上的画像面板宿主：读 ?profile=&node=，节点没有可查地址时不渲染。 */
export function HomeIpProfile() {
  const [searchParams, setSearchParams] = useSearchParams();
  const node = searchParams.get(IP_PROFILE_NODE_PARAM) ?? "";
  const requested = parseFamilyParam(searchParams.get(IP_PROFILE_PARAM));
  if (!node || requested == null) {
    return null;
  }
  return <HomeIpProfileHost uuid={node} requested={requested} setSearchParams={setSearchParams} />;
}

function HomeIpProfileHost({
  uuid,
  requested,
  setSearchParams,
}: {
  uuid: string;
  requested: IpFamily;
  setSearchParams: ReturnType<typeof useSearchParams>[1];
}) {
  const meta = useNodeMeta(uuid);
  const navigate = useNavigate();
  const location = useLocation();
  const pushed = Boolean((location.state as Record<string, unknown> | null)?.[PUSHED_FLAG]);
  const addresses = useMemo(() => profileAddresses(meta?.ipv4, meta?.ipv6), [meta?.ipv4, meta?.ipv6]);
  const available: IpFamily[] = [addresses.v4 ? 4 : null, addresses.v6 ? 6 : null].filter(
    (family): family is IpFamily => family != null,
  );
  if (!meta || available.length === 0) {
    return null;
  }
  const family = available.includes(requested) ? requested : available[0];

  const update = (next: IpFamily | null) =>
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next == null) {
          params.delete(IP_PROFILE_PARAM);
          params.delete(IP_PROFILE_NODE_PARAM);
        } else {
          params.set(IP_PROFILE_PARAM, `v${next}`);
        }
        return params;
      },
      { replace: true, preventScrollReset: true, state: next != null && pushed ? { [PUSHED_FLAG]: true } : null },
    );

  return (
    <IpProfileSheet
      addresses={addresses}
      family={family}
      title={meta.name}
      streamRemark={meta.public_remark}
      onFamily={(next) => update(next)}
      onClose={() => {
        if (pushed) {
          navigate(-1);
        } else {
          update(null);
        }
      }}
    />
  );
}

function IpProfileSheet({
  addresses,
  family,
  title,
  streamRemark,
  onFamily,
  onClose,
}: {
  addresses: IpProfileAddresses;
  family: IpFamily;
  /** 首页打开时在标题下注明是哪个节点。 */
  title?: string;
  streamRemark?: string | null;
  onFamily: (family: IpFamily) => void;
  onClose: () => void;
}) {
  const mobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const panelRef = useRef<HTMLDivElement | null>(null);
  const ip = (family === 4 ? addresses.v4 : addresses.v6) ?? "";

  // onClose 用 ref 存：父组件每次渲染都新生成 onClose，直接进依赖数组会让锁逻辑
  // 反复走保存/恢复，锁只在挂载/卸载时各走一次。
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        // 底部详情浮层开着时 Esc 先关浮层：抽屉的监听比浮层先注册，浮层 stopPropagation
        // 拦不住先触发的抽屉监听，必须在这里先判断浮层是否打开。
        if (isSegmentCellSheetOpen()) {
          return;
        }
        onCloseRef.current();
        return;
      }
      // 焦点陷阱：aria-modal="true" 承诺 Tab 走不出抽屉。Tab 在面板内循环，
      // 焦点在面板外时先拉回第一个可聚焦元素。
      if (event.key !== "Tab" || !panelRef.current) {
        return;
      }
      const focusables = [...panelRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!panelRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    const previous = document.activeElement as HTMLElement | null;
    panelRef.current?.focus({ preventScroll: true });
    const unlock = lockBodyScroll();
    return () => {
      window.removeEventListener("keydown", onKey);
      unlock();
      previous?.focus?.({ preventScroll: true });
    };
  }, []);

  return createPortal(
    <div className={clsx("ip-profile-layer", mobile ? "is-sheet" : "is-drawer")}>
      <button type="button" className="ip-profile-scrim" aria-label="关闭 IP 画像" onClick={onClose} tabIndex={-1} />
      <div
        ref={panelRef}
        className="ip-profile-panel"
        role="dialog"
        aria-modal="true"
        aria-label="IP 画像"
        tabIndex={-1}
      >
        {mobile && <span className="ip-profile-grabber" aria-hidden />}
        <IpProfileContent
          key={ip}
          ip={ip}
          family={family}
          families={[addresses.v4 ? 4 : null, addresses.v6 ? 6 : null].filter((item): item is IpFamily => item != null)}
          subtitle={title}
          streamRemark={streamRemark}
          onFamily={onFamily}
          onClose={onClose}
        />
      </div>
    </div>,
    document.body,
  );
}

function CopyIp({ ip }: { ip: string }) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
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

function IpProfileContent({
  ip,
  family,
  families,
  subtitle,
  streamRemark,
  onFamily,
  onClose,
}: {
  ip: string;
  family: IpFamily;
  families: IpFamily[];
  subtitle?: string;
  streamRemark?: string | null;
  onFamily: (family: IpFamily) => void;
  onClose: () => void;
}) {
  const thirdParty = useIpProfileThirdPartyEnabled();
  const profile = useIpProfile(ip, true);
  const data = profile.data;
  const thirdPartyDisabled =
    profile.error instanceof Error && profile.error.message === "ip-profile-third-party-disabled";
  // 流媒体结果来自节点自己检测、不依赖第三方查询：画像查不到时也照常显示在下面。
  const streamCard = <StreamUnlockCard remark={streamRemark} preferredFamily={family} />;

  return (
    <>
      <header className="ip-profile-head">
        <span className="ip-profile-head-icon" aria-hidden>
          <Fingerprint size={18} strokeWidth={2} />
        </span>
        <div className="ip-profile-head-copy">
          <h2>IP 画像</h2>
          <p>{subtitle ? `${subtitle} · 公开数据源` : "公开数据源 · 浏览器直接查询"}</p>
        </div>
        <button
          type="button"
          className={clsx("ip-profile-icon-btn", profile.isFetching && "is-spinning")}
          onClick={profile.refresh}
          disabled={profile.isFetching}
          aria-label="重新查询"
          title="忽略缓存重新查询"
        >
          <RefreshCw size={14} strokeWidth={2} aria-hidden />
        </button>
        <button type="button" className="ip-profile-icon-btn" onClick={onClose} aria-label="关闭">
          <X size={16} strokeWidth={2.2} />
        </button>
      </header>

      <label className="ip-profile-consent">
        <input
          type="checkbox"
          checked={thirdParty.enabled}
          onChange={(event) => {
            const next = event.target.checked;
            thirdParty.setEnabled(next);
            // 重新打开且当前无数据时才补查一次；有本机缓存就不重复发请求。
            if (next && !profile.data) {
              void profile.refetch();
            }
          }}
        />
        <span>
          允许向第三方查询归属与反查
          <small>
            查询会把节点 IP 发送给 ipinfo、ipwho.is、ipapi.co、RIPEstat、Cloudflare DNS
            等第三方做归属与反查；关闭后只显示本机缓存，不再发第三方请求。
          </small>
        </span>
      </label>

      {families.length > 1 && (
        <div className="instance-segmented is-segment ip-profile-family" role="group" aria-label="地址类型">
          {families.map((item) => (
            <button
              key={item}
              type="button"
              data-active={item === family ? "true" : "false"}
              aria-pressed={item === family}
              onClick={() => onFamily(item)}
            >
              IPv{item}
            </button>
          ))}
        </div>
      )}

      <div className="ip-profile-scroll">
        {data ? (
          <ProfileBody profile={data} after={streamCard} />
        ) : thirdPartyDisabled ? (
          <div className="ip-profile-body">
            <div className="ip-profile-empty">
              <p>第三方查询已关闭，未发送节点 IP。</p>
              <p className="ip-profile-muted">打开上方的开关后可重新查询；24 小时内的本机缓存仍可直接显示。</p>
            </div>
            {streamCard}
          </div>
        ) : profile.isError ? (
          <div className="ip-profile-body">
            <div className="ip-profile-empty">
              <p>公开数据源暂时无法访问。</p>
              <button type="button" className="ip-profile-text-btn" onClick={profile.refresh}>
                重试
              </button>
            </div>
            {streamCard}
          </div>
        ) : (
          <ProfileSkeleton ip={ip} />
        )}
      </div>
    </>
  );
}

function ProfileSkeleton({ ip }: { ip: string }) {
  return (
    <div className="ip-profile-body" aria-busy="true" aria-label="正在查询 IP 画像">
      <section className="ip-profile-identity">
        <div className="ip-profile-ip">
          <code>{ip}</code>
        </div>
        <div className="ip-profile-skel-row">
          <span className="ip-profile-skel" style={{ width: 72 }} />
          <span className="ip-profile-skel" style={{ width: 96 }} />
        </div>
      </section>
      {[0, 1, 2].map((index) => (
        <section className="ip-profile-card" key={index}>
          <span className="ip-profile-skel" style={{ width: 80, height: 12 }} />
          <span className="ip-profile-skel" style={{ width: "100%" }} />
          <span className="ip-profile-skel" style={{ width: "72%" }} />
        </section>
      ))}
    </div>
  );
}

function Row({ label, children, mono }: { label: string; children: React.ReactNode; mono?: boolean }) {
  return (
    <div className="ip-profile-row">
      <dt>{label}</dt>
      <dd className={mono ? "is-mono" : undefined}>{children}</dd>
    </div>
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

function ProfileBody({ profile, after }: { profile: IpProfile; after?: React.ReactNode }) {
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
          <Row label="ASN" mono>
            {profile.asn ? `AS${profile.asn}` : "—"}
            {holder.handle && <span className="ip-profile-sub">{holder.handle}</span>}
          </Row>
          <Row label="运营商 / 组织">{profile.org ?? holder.name ?? "—"}</Row>
          <Row label="宣告前缀" mono>
            {profile.prefix ?? "—"}
            {prefixSize && <span className="ip-profile-sub">{prefixSize}</span>}
          </Row>
          <Row label="RIR · 注册国家">
            {[profile.rir, profile.registeredCountry ? `${countryName(profile.registeredCountry)} ${profile.registeredCountry}` : null]
              .filter(Boolean)
              .join(" · ") || "—"}
          </Row>
          <Row label="反向解析" mono>
            {profile.ptr ?? <span className="ip-profile-muted">无 PTR 记录</span>}
          </Row>
        </dl>
      </section>

      <section className="ip-profile-card">
        <h3>
          <Globe2 size={14} strokeWidth={2} aria-hidden />
          地理定位
          {merged.length > 1 ? (
            <span className="ip-profile-pill" data-tone="warn">
              {new Set(merged.map((item) => item.countryCode)).size > 1 ? "国家不一致" : "城市不一致"}
            </span>
          ) : merged.length === 1 && merged[0].sources.length > 1 ? (
            <span className="ip-profile-pill">{merged[0].sources.length} 源一致</span>
          ) : null}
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

function SegmentCard({ profile }: { profile: IpProfile }) {
  const isV4 = profile.family === 4;
  // ASN 宣告数属于“前缀段”信息：IPv4 随网格一起在点开后查，IPv6 打开画像即查（只有一次请求）。
  const [requested, setRequested] = useState(!isV4);
  const thirdParty = useIpProfileThirdPartyEnabled();
  // IPv4 有缓存时网格直接可见、不渲染"查看"按钮：visible 且开关开时自动置 requested，
  // 否则 RIPE 宣告数请求没有触发路径，"AS 宣告"行永不出现（onExpand 只剩按钮与 retryAll 两处调用点）。
  const hasGridCache = readSegmentGrid(profile.ip) != null;
  useEffect(() => {
    if (isV4 && hasGridCache && thirdParty.enabled) {
      setRequested(true);
    }
  }, [isV4, hasGridCache, thirdParty.enabled]);
  // 开关关掉时不发任何第三方请求（RIPE 前缀数、DoH 网格、风险表都不查），只显示本机缓存。
  const segment = useIpSegment(profile.ip, profile.asn, requested && thirdParty.enabled);
  const segmentLabel = segmentOf(profile.ip);
  const prefixes = segment.data?.asnPrefixes;

  return (
    <section className="ip-profile-card">
      <h3>
        <ScanSearch size={14} strokeWidth={2} aria-hidden />
        {isV4 ? "C 段画像" : "前缀段"}
        <code className="ip-profile-seg">{segmentLabel}</code>
      </h3>
      <dl>
        <Row label="所属宣告前缀" mono>
          {profile.prefix ?? "—"}
          {prefixSizeLabel(profile.prefix) && <span className="ip-profile-sub">{prefixSizeLabel(profile.prefix)}</span>}
        </Row>
        {prefixes && profile.asn ? (
          <Row label={`AS${profile.asn} 宣告`}>
            IPv4 {prefixes.v4.toLocaleString("en-US")} 段 · IPv6 {prefixes.v6.toLocaleString("en-US")} 段
          </Row>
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
        <p className="ip-profile-muted ip-profile-note">IPv6 段空间过大，不做逐个反查，只展示 /48 与前缀信息。</p>
      )}
    </section>
  );
}
