/** 面板里一台节点都没有时的占位。 */
export function NoNodes() {
  return (
    <div className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
      <span className="text-[15px]">暂无节点数据</span>
      <span className="text-[12px]">等待后端推送或前往管理后台添加</span>
    </div>
  );
}
