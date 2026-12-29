import type { CSSProperties } from "react";

const MAX_SKELETON_CARDS = 4;

/** 节点卡骨架：与真实网格同列宽，数据或视图分包到了就地替换，不跳版。 */
export function HomeCardsSkeleton({
  className,
  style,
  count = MAX_SKELETON_CARDS,
}: {
  className: string;
  style: CSSProperties | undefined;
  count?: number;
}) {
  return (
    <div className={className} style={style} aria-hidden="true">
      {Array.from({ length: Math.min(MAX_SKELETON_CARDS, count) }, (_, i) => (
        <div key={i} className="server-card home-skeleton-card">
          <div className="server-card-content">
            <span className="home-skeleton-line home-skeleton-line-title" />
            <span className="home-skeleton-line home-skeleton-line-bar" />
            <span className="home-skeleton-line home-skeleton-line-bar" />
            <span className="home-skeleton-line home-skeleton-line-bar" />
          </div>
        </div>
      ))}
    </div>
  );
}
