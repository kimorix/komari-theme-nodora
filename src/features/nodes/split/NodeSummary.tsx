import { memo, Suspense } from "react";
import { NodeCard } from "@/features/nodes/cards/NodeCard";
import type { StyledCardProps } from "@/features/nodes/cards/shared";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import { SplitSummaryClean, SplitSummaryData } from "./splitViews";

/**
 * 分栏右侧的节点摘要：资源 / 网络 / 流量额度（含今日 · 峰值 · 预计剩余）/ 网络质量。
 * 数据与格式化和网格卡同一份（useNodeCardModel），三种风格换的是整块组件而不只是 CSS：
 * - 经典：NodeCard sheet（宽屏两列分区）；
 * - 清爽：对齐网格、去装饰图标、2×2 分区、今日 / 峰值 / 预计剩余右对齐小表；
 * - 数据：两列账本网格、可用率大数字、今日分色条 / 峰值刻度 / 预计斜纹条。
 */
export const NodeSummary = memo(function NodeSummary({
  style,
  ...card
}: StyledCardProps & { style: CardStyle }) {
  if (style === "classic") {
    return <NodeCard {...card} variant="sheet" />;
  }
  const Summary = style === "clean" ? SplitSummaryClean : SplitSummaryData;
  return (
    <Suspense fallback={null}>
      <Summary {...card} />
    </Suspense>
  );
});
