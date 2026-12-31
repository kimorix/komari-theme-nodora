import type { RowTraffic } from "@/features/traffic/hooks/useDailyTraffic";

/** 列表视图的入参，三种风格相同。 */
export interface NodeListProps {
  uuids: string[];
  showTodayTraffic: boolean;
  showCosts: boolean;
  /** 前台隐藏、仅登录用户可见的节点，行灰化。 */
  hiddenUuids: ReadonlySet<string>;
}

export interface NodeListRowProps {
  /** null 表示已关闭每日用量显示，区别于开启但暂无采样。 */
  daily: RowTraffic | null;
  uuid: string;
  showCosts: boolean;
  dimmed: boolean;
}
