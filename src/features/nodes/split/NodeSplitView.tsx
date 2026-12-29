import "@/features/nodes/split/styles/node-split.css";
import "@/features/nodes/split/styles/node-split-mobile.css";
import "@/features/nodes/split/styles/node-split-rows.css";
import { SplitDesktop } from "./SplitDesktop";
import { SplitMobile } from "./SplitMobile";
import type { SplitDevice, SplitLayoutProps } from "./splitView";

export interface NodeSplitViewProps extends SplitLayoutProps {
  device: SplitDevice;
}

/**
 * 主从分栏：
 * - 桌面：左边 400px 粘性列表（listbox，↑↓ / J K / Home End 切换，Enter 进摘要），右边选中节点摘要；
 * - 手机：列表 → 点一行推入摘要页（压历史，返回手势回列表并恢复滚动），底部大号上一台 / 下一台。
 * 选中写 `?sel=<uuid>`（replace），和筛选联动：被筛掉就选结果第一台。
 */
export function NodeSplitView({ device, ...layout }: NodeSplitViewProps) {
  return device === "mobile" ? <SplitMobile {...layout} /> : <SplitDesktop {...layout} />;
}
