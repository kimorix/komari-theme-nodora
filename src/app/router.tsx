import { createBrowserRouter, Navigate } from "react-router";
import { lazy, Suspense, type ReactNode } from "react";
import { AppShell } from "@/app/shell/AppShell";
import { RouteErrorFallback } from "@/app/shell/ErrorBoundary";
import { Spinner } from "@/components/feedback/Spinner";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import { loadAssetsPage } from "./assetsPageLoader";
import { Home } from "@/pages/Home";

const Instance = lazy(() =>
  import("@/pages/Instance").then((m) => ({ default: m.Instance })),
);
const Traffic = lazy(() =>
  import("@/pages/Traffic").then((m) => ({ default: m.Traffic })),
);
const Assets = lazy(() =>
  loadAssetsPage().then((m) => ({ default: m.Assets })),
);
const NotFound = lazy(() =>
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
  return <Suspense fallback={fallback}>{page}</Suspense>;
}

export const router = createBrowserRouter([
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
        element: suspended(<Instance />, <InstanceSkeleton />),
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
