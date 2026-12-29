import type { MouseEvent } from "react";
import { useOpenHomeIpProfile } from "@/features/ip-profile/ipProfileNav";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { isProfileableIp } from "@/features/ip-profile/ipProfileModel";

// V4/V6 双栈标识：后端仅在登录态下发真实 ipv4/ipv6，前端只读"有没有"来亮对应标签，
// 不渲染 IP 本身。两种卡片共用，样式由 .ip-stack-badge 提供（仅字样）。
// 开了“IP 画像”且地址完整可查时，标签顺带成为画像的轻量入口：在首页原地弹出画像面板，
// 不跳详情页，关掉后列表还在原位。
// 所有视图 × 风格（经典 / 清爽 / 数据）的 V4/V6 都只用这一个组件（DESIGN.md §4.8），不要再拼“V4 · V6”文字。
// 列表行整行是一个 <a>，里面不能再嵌按钮：传 interactive={false} 只出静态标签，样式完全相同。
export function IpStackBadges({
  ipv4,
  ipv6,
  uuid,
  interactive = true,
}: {
  ipv4?: string | null;
  ipv6?: string | null;
  uuid?: string;
  interactive?: boolean;
}) {
  const themeSettings = useThemeSettings();
  const openProfile = useOpenHomeIpProfile();
  if (!ipv4 && !ipv6) {
    return null;
  }
  const linkable = interactive && Boolean(uuid) && themeSettings.isReady && themeSettings.showIpProfile;
  const badge = (label: "V4" | "V6", address: string) =>
    linkable && isProfileableIp(address) ? (
      <button
        type="button"
        className="ip-stack-badge is-action"
        data-tag="green"
        onClick={(event: MouseEvent<HTMLButtonElement>) => {
          // 标签可能落在卡片的可点区域里：别让点击冒泡成“进入详情”。
          event.preventDefault();
          event.stopPropagation();
          openProfile(uuid!, label === "V4" ? 4 : 6);
        }}
        title={`查看 IP${label.toLowerCase()} 画像`}
        aria-label={`查看 IP${label.toLowerCase()} 画像`}
        aria-haspopup="dialog"
      >
        {label}
      </button>
    ) : (
      <span className="ip-stack-badge" data-tag="green">{label}</span>
    );
  return (
    <>
      {ipv4 ? badge("V4", ipv4) : null}
      {ipv6 ? badge("V6", ipv6) : null}
    </>
  );
}
