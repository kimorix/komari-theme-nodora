import { clsx } from "clsx";

/**
 * 离线时延迟/丢包区的占位:一排置灰的方块,保持与在线卡同样的节奏,
 * 不再显示“节点离线”文字(标题旁已有离线时长徽标)。
 */
export function StaleBars({ count = 24, className }: { count?: number; className?: string }) {
  return (
    <div className={clsx("stale-bars", className)} aria-label="节点离线,无 Ping 数据" role="img">
      {Array.from({ length: count }, (_, index) => (
        <span key={index} />
      ))}
    </div>
  );
}
