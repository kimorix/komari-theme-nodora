import type { ReactNode } from "react";
import clsx from "clsx";
import { Fingerprint, RefreshCw, X } from "lucide-react";
import type { IpFamily } from "./ipAddress";
import { ProfileBody } from "./ProfileBody";
import { StreamUnlockCard } from "./StreamUnlockCard";
import {
  isThirdPartyDisabledError,
  useIpProfile,
  useIpProfileThirdPartyEnabled,
} from "./useIpProfile";

export function IpProfileContent({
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
        <ProfileResult profile={profile} streamCard={streamCard} ip={ip} />
      </div>
    </>
  );
}

function ProfileResult({
  profile,
  streamCard,
  ip,
}: {
  profile: ReturnType<typeof useIpProfile>;
  streamCard: ReactNode;
  ip: string;
}) {
  if (profile.data) {
    return <ProfileBody profile={profile.data} after={streamCard} />;
  }
  if (!profile.isError) {
    return <ProfileSkeleton ip={ip} />;
  }
  return (
    <div className="ip-profile-body">
      <div className="ip-profile-empty">
        {isThirdPartyDisabledError(profile.error) ? (
          <>
            <p>第三方查询已关闭，未发送节点 IP。</p>
            <p className="ip-profile-muted">
              打开上方的开关后可重新查询；24 小时内的本机缓存仍可直接显示。
            </p>
          </>
        ) : (
          <>
            <p>公开数据源暂时无法访问。</p>
            <button type="button" className="ip-profile-text-btn" onClick={profile.refresh}>
              重试
            </button>
          </>
        )}
      </div>
      {streamCard}
    </div>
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
