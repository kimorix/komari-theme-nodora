import { clsx } from "clsx";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";

/**
 * 离线时长徽标:柔和红描边胶囊。full = “离线 3 小时 12 分”(大卡标题旁);
 * compact = “离线 3h12m”(小卡/列表行);short = “3h12m”(迷你卡)。
 * 拿不到最后上报时间时三种都退化为“离线”。
 */
export function OfflineBadge({
  display,
  variant = "full",
  className,
}: {
  display: OfflineDisplay;
  variant?: "full" | "compact" | "short";
  className?: string;
}) {
  const text =
    variant === "full"
      ? display.badge
      : variant === "compact"
        ? display.compactBadge
        : display.shortBadge;
  return (
    <span
      className={clsx("offline-badge", `is-${variant}`, className)}
      title={display.title}
      role="status"
    >
      {text}
    </span>
  );
}
