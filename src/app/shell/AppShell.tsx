import { useEffect } from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { Lock } from "lucide-react";
import { BackgroundLayer } from "./BackgroundLayer";
import { MobileCardStyleSheet } from "@/features/nodes/toolbar/controlPanels";
import { Spinner } from "@/components/feedback/Spinner";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import { preloadHomeView } from "@/features/nodes/home/homeViews";
import { useAppearance } from "@/hooks/useAppearance";
import { useAuth } from "@/hooks/useAuth";
import { useCardStyle } from "@/features/nodes/hooks/useCardStyle";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useSiteMetadata } from "./useSiteMetadata";
import { useMetricColorsSync } from "@/features/nodes/hooks/useMetricColors";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useViewMode } from "@/features/nodes/hooks/useViewMode";
import { cardStyleViewOf } from "@/features/nodes/hooks/useViewStyleSwitch";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";
import { PwaPullToRefresh } from "./PwaPullToRefresh";
import { useDetailOriginTracker } from "@/features/instance/detailOrigin";

export function AppShell() {
  useAppearance();
  useSiteMetadata();
  useMetricColorsSync();
  useDetailOriginTracker();
  const { pathname, search } = useLocation();
  const publicConfig = usePublicConfig();
  const auth = useAuth();
  const normalizedPath = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  const isDataRoute =
    normalizedPath === "/" ||
    normalizedPath === "/assets" ||
    normalizedPath === "/traffic" ||
    normalizedPath.startsWith("/instance/");
  const isCheckingAccess =
    isDataRoute &&
    (publicConfig.isPending ||
      (publicConfig.data?.private_site === true && auth.isPending));
  const accessError = isDataRoute && publicConfig.isError && !publicConfig.data;
  const isPrivateVisitor =
    isDataRoute &&
    publicConfig.data?.private_site === true &&
    !auth.isPending &&
    auth.data?.logged_in !== true;
  const isHomeDashboard =
    normalizedPath === "/" && new URLSearchParams(search).get("view") !== "theme-manage";
  const { mode: homeViewMode } = useViewMode();
  const homeCardStyle = useCardStyle();
  const isMobileViewport = useMediaQuery(MOBILE_VIEWPORT_QUERY);
  const homeStyleView = cardStyleViewOf(homeViewMode);
  const activeHomeCardStyle = homeStyleView ? homeCardStyle.styleFor(homeStyleView) : "classic";
  // 等站点配置与节点列表的这段时间里，把当前视图和手机布局抽屉的分包一并下载，
  // 数据到了就能直接渲染，不用再等一轮网络。
  useEffect(() => {
    if (!isHomeDashboard) {
      return;
    }
    preloadHomeView(homeViewMode, activeHomeCardStyle);
    if (isMobileViewport) {
      MobileCardStyleSheet.preload();
    }
  }, [isHomeDashboard, homeViewMode, activeHomeCardStyle, isMobileViewport]);
  const pullRefreshActive = isDataRoute && (normalizedPath !== "/" || isHomeDashboard);
  const canHydrateHome =
    isHomeDashboard && !isCheckingAccess && !accessError && !isPrivateVisitor;
  const homeStoreStatus = useNodeStoreStatus(canHydrateHome);
  const isCheckingHomeData =
    canHydrateHome && !homeStoreStatus.hydrated && !homeStoreStatus.nodeInfoError;
  const isCheckingShell = isCheckingAccess || isCheckingHomeData;
  return (
    <div className="relative flex min-h-screen flex-col">
      {/* data router（createBrowserRouter）下可用：前进/新开页面滚到顶部，后退恢复原位置。
          详情页内只改查询参数（tab / range）时调用方传 preventScrollReset，不会跳顶。 */}
      <ScrollRestoration />
      <PwaPullToRefresh active={pullRefreshActive} />
      <BackgroundLayer />
      <main className="app-main flex-1 px-3 pb-8 sm:px-5 md:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-[1720px]">
          {isCheckingShell && normalizedPath.startsWith("/instance/") ? (
            <InstanceSkeleton />
          ) : isCheckingShell ? (
            <div className="flex min-h-[60vh] items-center justify-center">
              <Spinner size={24} />
            </div>
          ) : accessError ? (
            <AccessError onRetry={() => void publicConfig.refetch()} />
          ) : isPrivateVisitor ? (
            <PrivateSiteGate />
          ) : (
            <Outlet />
          )}
        </div>
      </main>
    </div>
  );
}

function AccessError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="space-y-2">
        <div className="text-[15px] font-semibold text-[var(--text-primary)]">
          无法读取站点配置
        </div>
        <p className="text-[13px] text-[var(--text-secondary)]">请检查网络后重试。</p>
      </div>
      <button type="button" onClick={onRetry} className="control-button px-4 py-2 text-[13px] font-medium">
        重试
      </button>
    </div>
  );
}

function PrivateSiteGate() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-[var(--surface-elev)] text-[var(--text-tertiary)]">
        <Lock size={22} strokeWidth={2} />
      </div>
      <div className="space-y-2">
        <div className="text-[15px] font-semibold text-[var(--text-primary)]">站点已设为私有</div>
        <p className="max-w-[32rem] text-[13px] text-[var(--text-secondary)]">
          登录后即可查看节点数据。
        </p>
      </div>
      <a
        href="/admin"
        target="_blank"
        rel="noopener noreferrer"
        className="control-button px-4 py-2 text-[13px] font-medium"
      >
        前往登录
      </a>
    </div>
  );
}
