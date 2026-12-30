import * as React from "react";
import { Outlet, ScrollRestoration, useLocation } from "react-router";
import { Lock } from "lucide-react";
import { FilterSheet } from "@/features/nodes/toolbar/controlPanels";
import { Spinner } from "@/components/feedback/Spinner";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import { preloadHomeView } from "@/features/nodes/home/homeViews";
import { useAppearance } from "@/hooks/useAppearance";
import { useAuth } from "@/hooks/useAuth";
import { useCardStyle } from "@/features/nodes/hooks/useCardStyle";
import { useLatched } from "@/hooks/useLatched";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useSiteMetadata } from "./useSiteMetadata";
import { useMetricColorsSync } from "@/features/nodes/hooks/useMetricColors";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useViewMode } from "@/features/nodes/hooks/useViewMode";
import { cardStyleViewOf } from "@/features/nodes/hooks/useViewStyleSwitch";
import { COMPACT_TOOLBAR_QUERY } from "@/utils/mediaQuery";
import { HomeKeepAlive } from "./HomeKeepAlive";
import { PwaPullToRefresh } from "./PwaPullToRefresh";
import { useDetailOriginTracker } from "@/features/instance/detailOrigin";

const INSTANCE_ROUTE_PREFIX = "/instance/";
const DATA_ROUTES = new Set(["/", "/assets", "/traffic"]);

/** 当前网址属于哪类页面；大小写与结尾斜杠不影响判断。 */
function useRouteKind() {
  const { pathname, search } = useLocation();
  const path = (pathname.replace(/\/+$/, "") || "/").toLowerCase();
  const isInstance = path.startsWith(INSTANCE_ROUTE_PREFIX);
  const isHome = path === "/" && new URLSearchParams(search).get("view") !== "theme-manage";
  return {
    isInstance,
    isHome,
    /** 需要站点配置与访问权限才能显示的页面。 */
    isDataRoute: isInstance || DATA_ROUTES.has(path),
    canPullRefresh: isInstance || isHome || (path !== "/" && DATA_ROUTES.has(path)),
  };
}

type SiteAccess = "checking" | "error" | "denied" | "granted";

/** 站点配置与登录态决定的访问结果：私有站点只对已登录用户开放。 */
function useSiteAccess(isDataRoute: boolean) {
  const publicConfig = usePublicConfig();
  const auth = useAuth();
  const isPrivate = publicConfig.data?.private_site === true;

  let access: SiteAccess = "granted";
  if (!isDataRoute) {
    return { access, retry: () => void publicConfig.refetch() };
  }
  if (publicConfig.isPending || (isPrivate && auth.isPending)) {
    access = "checking";
  } else if (publicConfig.isError && !publicConfig.data) {
    access = "error";
  } else if (isPrivate && auth.data?.logged_in !== true) {
    access = "denied";
  }
  return { access, retry: () => void publicConfig.refetch() };
}

/**
 * 等站点配置与节点列表的这段时间里，把当前视图和窄屏筛选抽屉的分包一并下载，
 * 数据到了就能直接渲染，不用再等一轮网络。
 */
function useHomeViewPreload(isHome: boolean) {
  const { mode } = useViewMode();
  const cardStyle = useCardStyle();
  const isCompact = useMediaQuery(COMPACT_TOOLBAR_QUERY);
  const styleView = cardStyleViewOf(mode);
  const activeStyle = styleView ? cardStyle.styleFor(styleView) : "classic";
  React.useEffect(() => {
    if (!isHome) {
      return;
    }
    preloadHomeView(mode, activeStyle);
    if (isCompact) {
      FilterSheet.preload();
    }
  }, [isHome, mode, activeStyle, isCompact]);
}

export function AppShell() {
  useAppearance();
  useSiteMetadata();
  useMetricColorsSync();
  useDetailOriginTracker();
  const { isInstance, isHome, isDataRoute, canPullRefresh } = useRouteKind();
  const { access, retry } = useSiteAccess(isDataRoute);
  useHomeViewPreload(isHome);
  const canHydrateHome = isHome && access === "granted";
  const nodeStore = useNodeStoreStatus(canHydrateHome);
  // 离开首页后节点仓库会停用并清掉就绪标记，数据还在：回来直接显示上次的内容，不再等一轮。
  const nodesSeen = useLatched(nodeStore.hydrated);
  const isWaitingForNodes = canHydrateHome && !nodesSeen && !nodeStore.nodeInfoError;

  return (
    <div className="relative flex min-h-screen flex-col">
      {/* data router（createBrowserRouter）下可用：前进/新开页面滚到顶部，后退恢复原位置。
          详情页内只改查询参数（tab / range）时调用方传 preventScrollReset，不会跳顶。 */}
      <ScrollRestoration />
      <PwaPullToRefresh active={canPullRefresh} />
      <main className="app-main flex-1 px-3 pb-8 sm:px-5 md:px-6 lg:px-8">
        <div className="mx-auto w-full max-w-page">
          <ShellContent
            access={isWaitingForNodes ? "checking" : access}
            isInstance={isInstance}
            isHome={isHome}
            onRetry={retry}
          />
        </div>
      </main>
    </div>
  );
}

interface ShellContentProps {
  access: SiteAccess;
  isInstance: boolean;
  isHome: boolean;
  onRetry: () => void;
}

function ShellContent({ access, isInstance, isHome, onRetry }: ShellContentProps) {
  if (access === "error") {
    return <AccessError onRetry={onRetry} />;
  }
  if (access === "denied") {
    return <PrivateSiteGate />;
  }
  if (access === "granted") {
    return (
      <>
        <HomeKeepAlive active={isHome} />
        <Outlet />
      </>
    );
  }
  return isInstance ? (
    <InstanceSkeleton />
  ) : (
    <div className="flex min-h-[60vh] items-center justify-center">
      <Spinner size={24} />
    </div>
  );
}

function AccessError({ onRetry }: { onRetry: () => void }) {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="space-y-2">
        <div className="text-lead font-semibold text-primary">
          无法读取站点配置
        </div>
        <p className="text-body text-secondary">请检查网络后重试。</p>
      </div>
      <button type="button" onClick={onRetry} className="control-button text-body font-medium">
        重试
      </button>
    </div>
  );
}

function PrivateSiteGate() {
  return (
    <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
      <div className="grid h-12 w-12 place-items-center rounded-full bg-elevated text-tertiary">
        <Lock size={22} strokeWidth={2} />
      </div>
      <div className="space-y-2">
        <div className="text-lead font-semibold text-primary">站点已设为私有</div>
        <p className="max-w-lg text-body text-secondary">
          登录后即可查看节点数据。
        </p>
      </div>
      <a
        href="/admin"
        target="_blank"
        rel="noopener noreferrer"
        className="control-button text-body font-medium"
      >
        前往登录
      </a>
    </div>
  );
}
