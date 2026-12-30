import * as React from "react";
import type { StyledCardProps } from "@/features/nodes/cards/shared";
import type { CardStyle } from "@/features/nodes/model/cardStyle";
import { SplitSummaryClassic } from "./classic/SplitSummaryClassic";
import { SplitSummaryClean, SplitSummaryData } from "./splitViews";

/**
 * 分栏右侧的节点摘要：资源 / 网络 / 流量额度（含今日 · 峰值 · 预计剩余）/ 网络质量。
 * 数据与格式化和网格卡同一份（useNodeCardModel），三种风格换的是整块组件而不只是 CSS：
 * - 经典：带图标与分段条的分区（宽屏两列）；
 * - 清爽：对齐网格、去装饰图标、2×2 分区、今日 / 峰值 / 预计剩余右对齐小表；
 * - 数据：两列账本网格、可用率大数字、今日分色条 / 峰值刻度 / 预计斜纹条。
 */
export const NodeSummary = React.memo(function NodeSummary({
  style,
  ...card
}: StyledCardProps & { style: CardStyle }) {
  if (style === "classic") {
    return <SplitSummaryClassic {...card} />;
  }
  const Summary = style === "clean" ? SplitSummaryClean : SplitSummaryData;
  return (
    <React.Suspense fallback={null}>
      <Summary {...card} />
    </React.Suspense>
  );
});
