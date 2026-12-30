import { Navigate } from "react-router";
import * as React from "react";
import type { ReactNode } from "react";
import { AppShell } from "@/app/shell/AppShell";
import { RouteErrorFallback } from "@/app/shell/ErrorBoundary";
import { Spinner } from "@/components/feedback/Spinner";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import { createSwipeAwareRouter } from "./nativeSwipeNavigation";
import { loadAssetsPage } from "./assetsPageLoader";
import { Home } from "@/pages/Home";

const Traffic = React.lazy(() =>
  import("@/pages/Traffic").then((m) => ({ default: m.Traffic })),
);
const Assets = React.lazy(() =>
  loadAssetsPage().then((m) => ({ default: m.Assets })),
);
const NotFound = React.lazy(() =>
  import("@/pages/NotFound").then((m) => ({ default: m.NotFound })),
);

function LoadingFallback() {
  return (
    <div className="flex h-[60vh] items-center justify-center">
      <Spinner />
    </div>
  );
}

function suspended(page: ReactNode, fallback: ReactNode = <LoadingFallback />) {
  return <React.Suspense fallback={fallback}>{page}</React.Suspense>;
}

export const router = createSwipeAwareRouter([
  {
    path: "/",
    element: <AppShell />,
    errorElement: <RouteErrorFallback />,
    children: [
      {
        index: true,
        element: <Home />,
      },
      {
        path: "instance/:uuid",
        // 路由准备好详情组件后再拍摄过渡快照，避免把骨架当作目标卡片。
        lazy: { Component: async () => (await import("@/pages/Instance")).Instance },
        hydrateFallbackElement: <InstanceSkeleton />,
      },
      {
        path: "assets",
        element: suspended(<Assets />),
      },
      {
        path: "traffic",
        element: suspended(<Traffic />),
      },
      {
        path: "404",
        element: suspended(<NotFound />),
      },
      { path: "*", element: <Navigate to="/404" replace /> },
    ],
  },
]);
