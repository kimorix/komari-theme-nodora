import { memo, Suspense } from "react";
import { NodeCard } from "@/features/nodes/cards/NodeCard";
import { SplitSummaryClean, SplitSummaryData } from "@/features/nodes/home/homeViews";
import type { CardStyle } from "@/features/nodes/model/cardStyle";

/**
 * 分栏右侧的节点摘要：资源 / 网络 / 流量额度（含今日 · 峰值 · 预计剩余）/ 网络质量。
 * 数据与格式化和网格卡同一份（useNodeCardModel），三种风格换的是整块组件而不只是 CSS：
 * - 经典：现版 NodeCard sheet（宽屏两列分区）；
 * - 清爽：SplitSummaryClean，对齐网格、去装饰图标、2×2 分区、今日 / 峰值 / 预计剩余右对齐小表；
 * - 数据：SplitSummaryData，两列账本网格、可用率大数字、今日分色条 / 峰值刻度 / 预计斜纹条。
 * 清爽原先只给 NodeCard 加了 data-skin（藏几个图标），与经典几乎一样，所以改成独立组件。
 */
export const NodeSummary = memo(function NodeSummary({
  uuid,
  style,
  showCosts,
  showTodayTraffic,
}: {
  uuid: string;
  style: CardStyle;
  showCosts: boolean;
  showTodayTraffic: boolean;
}) {
  if (style === "clean") {
    return (
      <Suspense fallback={null}>
        <SplitSummaryClean uuid={uuid} showCosts={showCosts} showTodayTraffic={showTodayTraffic} />
      </Suspense>
    );
  }
  if (style === "data") {
    return (
      <Suspense fallback={null}>
        <SplitSummaryData uuid={uuid} showCosts={showCosts} showTodayTraffic={showTodayTraffic} />
      </Suspense>
    );
  }
  return <NodeCard uuid={uuid} variant="sheet" showCosts={showCosts} showTodayTraffic={showTodayTraffic} />;
});
