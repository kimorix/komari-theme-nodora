/** 抽屉标题跟随实际内容；手机的视图与风格都在工具行里。 */
export function filterSheetTitle(showViews: boolean): string {
  return showViews ? "筛选与布局" : "筛选与排序";
}
