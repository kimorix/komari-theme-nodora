import * as React from "react";
import { Link, Navigate } from "react-router";
import { ChevronLeft, RefreshCw } from "lucide-react";
import "@/styles/subpage-panel.css";
import "@/features/billing/styles/cost-summary.css";
import "@/features/billing/styles/assets-share.css";
import "@/features/billing/styles/assets-ledger.css";
import "@/features/billing/styles/assets-table.css";
import { NoNodes } from "@/components/feedback/NoNodes";
import { Spinner } from "@/components/feedback/Spinner";
import { AssetsCardList } from "@/features/billing/assets/AssetsCardList";
import { AssetsHero } from "@/features/billing/assets/AssetsHero";
import { DEFAULT_SORT, sortAssetDetails } from "@/features/billing/assets/assetsModel";
import { AssetsTable } from "@/features/billing/assets/AssetsTable";
import { AssetsToolbar } from "@/features/billing/assets/AssetsToolbar";
import { ExchangeRateDetails } from "@/features/billing/assets/ExchangeRateDetails";
import { useAssetsSummary } from "@/features/billing/assets/useAssetsSummary";
import { canViewCosts } from "@/features/settings/themeSettings";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAuth } from "@/hooks/useAuth";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";

export function Assets() {
  const settings = useThemeSettings();
  const { data: me, isPending: authPending } = useAuth();
  if (!settings.isReady || authPending) {
    return (
      <div className="flex h-[60vh] items-center justify-center">
        <Spinner size={24} />
      </div>
    );
  }
  // 关闭入口 = 站长不想暴露资产信息，直连 URL 一并回首页。
  if (!canViewCosts(settings, me?.logged_in === true) || !settings.showCostSummary) {
    return <Navigate to="/" replace />;
  }
  return <AssetsContent />;
}

function AssetsContent() {
  const isMobile = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const [sort, setSort] = React.useState(DEFAULT_SORT);
  // 环形图 / 图例 / 表格行三处共用的高亮项（切片 key）。
  const [activeSlice, setActiveSlice] = React.useState<string | null>(null);
  const assets = useAssetsSummary();
  const { summary, sliceKeyByUuid, renewalByUuid, refreshing } = assets;
  const rows = React.useMemo(() => sortAssetDetails(summary?.details ?? [], sort), [sort, summary]);
  const listProps = {
    rows,
    renewalByUuid,
    isHighlighted: (uuid: string) =>
      activeSlice != null && sliceKeyByUuid.get(uuid) === activeSlice,
  };

  return (
    <div className="assets-page flex flex-col gap-4 py-2">
      <div className="flex items-center justify-between gap-3">
        <Link to="/" className="instance-page-back">
          <ChevronLeft size={14} />
          返回
        </Link>
        <button
          type="button"
          className={`cost-summary-action${refreshing ? " is-spinning" : ""}`}
          onClick={assets.refresh}
          disabled={refreshing}
          aria-busy={refreshing}
          aria-label="刷新汇率与统计"
          title="刷新"
        >
          <RefreshCw size={16} />
        </button>
      </div>

      {assets.hasNodes ? (
        <>
          <AssetsHero
            summary={summary}
            slices={assets.slices}
            activeSlice={activeSlice}
            onActiveSlice={setActiveSlice}
          />
          <AssetsToolbar
            count={rows.length}
            renewalCount={renewalByUuid.size}
            sort={sort}
            onSort={setSort}
          />
          {!summary && (
            <div className="cost-summary-empty">
              {assets.rateFailed ? "汇率获取失败，点击右上角刷新重试" : "费用明细加载中"}
            </div>
          )}
          {summary && isMobile && <AssetsCardList {...listProps} />}
          {summary && !isMobile && (
            <AssetsTable
              {...listProps}
              sort={sort}
              onSort={setSort}
              onHoverRow={(uuid) =>
                setActiveSlice(uuid == null ? null : (sliceKeyByUuid.get(uuid) ?? null))
              }
            />
          )}
          <ExchangeRateDetails rows={assets.rateRows} />
        </>
      ) : (
        <NoNodes />
      )}
    </div>
  );
}
