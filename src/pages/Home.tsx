import * as React from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { NodeGrid } from "@/features/nodes/home/NodeGrid";
import { UndoToastHost } from "@/features/nodes/toolbar/UndoToast";
import { useHomeIpProfileRequested } from "@/features/ip-profile/ipProfileNav";
import { preloadAssetsPage } from "@/app/assetsPageLoader";
import { Spinner } from "@/components/feedback/Spinner";
import { useAuth } from "@/hooks/useAuth";
import { useThemeSettings } from "@/features/settings/useThemeSettings";

const HomeIpProfile = React.lazy(() =>
  import("@/features/ip-profile/IpProfileEntry").then((module) => ({ default: module.HomeIpProfile })),
);

const ThemeManage = React.lazy(() =>
  import("@/pages/ThemeManage").then((module) => ({ default: module.ThemeManage })),
);

interface HomeDashboardProps {
  /** 离开过又回来：入场动画不再重播。 */
  revisited: boolean;
}

/** 首页本体，由外壳保活（见 HomeKeepAlive），不在路由里直接渲染。 */
export function HomeDashboard({ revisited }: HomeDashboardProps) {
  const themeSettings = useThemeSettings();
  const profileRequested = useHomeIpProfileRequested();
  return (
    <div className="home-dashboard relative pb-2" data-revisited={revisited || undefined}>
      <NodeGrid preloadAssets={preloadAssetsPage} />
      <UndoToastHost />
      {themeSettings.isReady && themeSettings.showIpProfile && profileRequested ? (
        <React.Suspense fallback={null}>
          <HomeIpProfile />
        </React.Suspense>
      ) : null}
    </div>
  );
}

/** 首页路由：主题设置在这里渲染；首页本体由外壳保活，这里留空。 */
export function Home() {
  const [searchParams] = useSearchParams();
  const {
    data: me,
    isPending: authPending,
    isFetching: authFetching,
    error: authError,
    refetch: refetchAuth,
  } = useAuth();
  const isThemeManageView = searchParams.get("view") === "theme-manage";

  if (isThemeManageView) {
    if (me?.logged_in) {
      return (
        <React.Suspense
          fallback={
            <div className="flex min-h-[60vh] items-center justify-center">
              <Spinner size={24} />
            </div>
          }
        >
          <ThemeManage />
        </React.Suspense>
      );
    }

    if (authPending || (!me && authFetching)) {
      return (
        <div className="flex min-h-[60vh] items-center justify-center">
          <Spinner size={24} />
        </div>
      );
    }

    if (authError) {
      return (
        <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
          <div className="space-y-2">
            <div className="text-lead font-semibold text-primary">
              无法确认当前登录状态
            </div>
            <p className="max-w-lg text-body text-secondary">
              {authError instanceof Error ? authError.message : "请稍后重试。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                void refetchAuth();
              }}
              className="control-button text-body font-medium"
            >
              重试
            </button>
            <Link to="/" className="control-button text-body font-medium">
              返回首页
            </Link>
          </div>
        </div>
      );
    }

    return <Navigate to="/" replace />;
  }

  return null;
}
