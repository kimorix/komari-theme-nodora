import * as React from "react";

interface OfflineFilterPillProps {
  count: number;
  active: boolean;
  onToggle: () => void;
}

/** “只看离线”胶囊：红色计数角标；没有离线节点且未开启时由调用方隐藏。 */
export const OfflineFilterPill = React.memo(function OfflineFilterPill({
  count,
  active,
  onToggle,
}: OfflineFilterPillProps) {
  return (
    <button
      type="button"
      className="home-offline-pill"
      data-active={active}
      aria-pressed={active}
      onClick={onToggle}
      title={active ? "显示全部节点" : "只看离线节点"}
    >
      <span className="home-offline-pill-dot" aria-hidden />
      <span>只看离线</span>
      <span className="home-offline-pill-count" aria-label={`${count} 台离线`}>
        {count}
      </span>
    </button>
  );
});
