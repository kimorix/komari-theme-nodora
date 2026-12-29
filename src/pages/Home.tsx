import { lazy, Suspense } from "react";
import { Link, Navigate, useSearchParams } from "react-router";
import { NodeGrid } from "@/features/nodes/home/NodeGrid";
import { UndoToastHost } from "@/features/nodes/toolbar/UndoToast";
import { useHomeIpProfileRequested } from "@/features/ip-profile/ipProfileNav";
import { preloadAssetsPage } from "@/app/assetsPageLoader";
import { Spinner } from "@/components/feedback/Spinner";
import { useAuth } from "@/hooks/useAuth";
import { useThemeSettings } from "@/features/settings/useThemeSettings";

const HomeIpProfile = lazy(() =>
  import("@/features/ip-profile/IpProfileEntry").then((module) => ({ default: module.HomeIpProfile })),
);

const ThemeManage = lazy(() =>
  import("@/pages/ThemeManage").then((module) => ({ default: module.ThemeManage })),
);

function HomeDashboard() {
  const themeSettings = useThemeSettings();
  const profileRequested = useHomeIpProfileRequested();
  return (
    <div className="home-dashboard relative pb-2">
      <NodeGrid preloadAssets={preloadAssetsPage} />
      <UndoToastHost />
      {themeSettings.isReady && themeSettings.showIpProfile && profileRequested ? (
        <Suspense fallback={null}>
          <HomeIpProfile />
        </Suspense>
      ) : null}
    </div>
  );
}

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
        <Suspense
          fallback={
            <div className="flex min-h-[60vh] items-center justify-center">
              <Spinner size={24} />
            </div>
          }
        >
          <ThemeManage />
        </Suspense>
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
            <div className="text-[15px] font-semibold text-[var(--text-primary)]">
              无法确认当前登录状态
            </div>
            <p className="max-w-[32rem] text-[13px] text-[var(--text-secondary)]">
              {authError instanceof Error ? authError.message : "请稍后重试。"}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => {
                void refetchAuth();
              }}
              className="control-button px-4 py-2 text-[13px] font-medium"
            >
              重试
            </button>
            <Link to="/" className="control-button px-4 py-2 text-[13px] font-medium">
              返回首页
            </Link>
          </div>
        </div>
      );
    }

    return <Navigate to="/" replace />;
  }

  return <HomeDashboard />;
}
