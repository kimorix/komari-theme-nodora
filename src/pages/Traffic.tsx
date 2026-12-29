import * as React from "react";
import "@/styles/subpage-panel.css";
import "@/features/billing/styles/cost-summary.css";
import "@/features/billing/styles/assets-ledger.css";
import "@/features/billing/styles/assets-table.css";
import "@/features/traffic/styles/traffic-stats.css";
import "@/features/traffic/styles/traffic-today-mobile.css";
import "@/features/traffic/styles/traffic-summary.css";
import "@/features/traffic/styles/traffic-table.css";
import { NoNodes } from "@/components/feedback/NoNodes";
import { Spinner } from "@/components/feedback/Spinner";
import { SummaryDesktop } from "@/features/traffic/page/SummaryDesktop";
import { SummaryMobile } from "@/features/traffic/page/SummaryMobile";
import { TrafficCardList } from "@/features/traffic/page/TrafficCardList";
import { TrafficTable } from "@/features/traffic/page/TrafficTable";
import { TrafficTopbar } from "@/features/traffic/page/TrafficTopbar";
import { useTrafficPage, type TrafficPageData } from "@/features/traffic/page/useTrafficPage";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";

export function Traffic() {
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const { status, data, hasToday, isTodayFetching, isFetching, refetchAll } = useTrafficPage();
  return (
    <div className="traffic-page flex flex-col gap-4 py-2">
      <TrafficTopbar
        mobile={isMobile}
        updatedAt={hasToday ? data.updatedAt : null}
        refreshing={isMobile ? isTodayFetching : isFetching}
        disabled={status === "empty"}
        onRefresh={refetchAll}
      />
      {status === "empty" && <NoNodes />}
      {status === "pending" && (
        <div className="flex h-[40vh] items-center justify-center">
          <Spinner size={24} />
        </div>
      )}
      {status === "error" && (
        <section className="traffic-error" role="alert">
          <strong>无法读取今日流量统计</strong>
          <span>请检查网络或历史记录配置后重试。</span>
          <button type="button" onClick={refetchAll}>
            重新加载
          </button>
        </section>
      )}
      {status === "ready" && <TrafficContent data={data} mobile={isMobile} />}
    </div>
  );
}

function TrafficContent({ data, mobile }: { data: TrafficPageData; mobile: boolean }) {
  const [expandedUuid, setExpandedUuid] = React.useState<string | null>(null);
  const toggle = (uuid: string) =>
    setExpandedUuid((current) => (current === uuid ? null : uuid));
  // 桌面表格与手机卡片二选一渲染，避免双树同时挂载、展开时图表建两份。
  const Summary = mobile ? SummaryMobile : SummaryDesktop;
  const List = mobile ? TrafficCardList : TrafficTable;
  return (
    <>
      <Summary data={data} />
      <div className="assets-section-head">
        <span className="assets-eyebrow">节点明细</span>
        <span className="assets-count">{data.details.length} 台</span>
        {mobile && <span className="traffic-sample-note">峰值按历史采样计算</span>}
        {!mobile && data.today.sampledCount === 0 && (
          <span className="traffic-sample-note">今日还没有任何节点上报流量采样</span>
        )}
      </div>
      <List data={data} expandedUuid={expandedUuid} onToggle={toggle} />
    </>
  );
}
