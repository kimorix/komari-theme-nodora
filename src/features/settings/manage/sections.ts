import {
  ChartColumn,
  House,
  Paintbrush,
  RadioTower,
  Server,
  SlidersHorizontal,
  Wallet,
  type LucideIcon,
} from "lucide-react";

export type ManageSection =
  | "appearance"
  | "home"
  | "nodes"
  | "network"
  | "traffic"
  | "assets"
  | "advanced";

/** 设置分类，按导航顺序。选中项写在网址的 section 参数里，刷新与分享链接都停在同一类。 */
export const MANAGE_SECTIONS: ReadonlyArray<{
  id: ManageSection;
  label: string;
  icon: LucideIcon;
}> = [
  { id: "appearance", label: "外观", icon: Paintbrush },
  { id: "home", label: "首页", icon: House },
  { id: "nodes", label: "节点展示", icon: Server },
  { id: "network", label: "网络监控", icon: RadioTower },
  { id: "traffic", label: "流量管理", icon: ChartColumn },
  { id: "assets", label: "资产管理", icon: Wallet },
  { id: "advanced", label: "高级设置", icon: SlidersHorizontal },
];

export const SECTION_PARAM = "section";
const DEFAULT_SECTION: ManageSection = "appearance";

export function parseManageSection(value: string | null): ManageSection {
  return MANAGE_SECTIONS.find(({ id }) => id === value)?.id ?? DEFAULT_SECTION;
}
