/** 抽屉标题跟随实际内容：能切视图、只能选风格，或两者都没有。 */
export function filterSheetTitle(showViews: boolean, showStyles: boolean): string {
  if (showViews) {
    return "筛选与布局";
  }
  return showStyles ? "筛选与风格" : "筛选与排序";
}
