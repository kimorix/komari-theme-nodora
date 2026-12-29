import * as React from "react";
import { createRoot } from "react-dom/client";
import "@fontsource-variable/inter";
import "./styles/index.css";
import { App } from "@/app/App";
import { authQueryOptions } from "./hooks/useAuth";
import { publicConfigQueryOptions } from "@/features/settings/usePublicConfig";
import { queryClient } from "@/services/http/queryClient";
import { runWhenIdle } from "./utils/idle";
import { pruneExpiredIpProfileCache } from "@/features/ip-profile/ipProfileCache";
import { whenStylesReady } from "./utils/stylesReady";
import {
  isAdminPath,
  updateKomariServiceWorker,
} from "./utils/komariServiceWorker";

declare global {
  interface Window {
    /** 已经开始渲染；index.html 的启动自救据此停手。 */
    __nodoraBooted?: boolean;
  }
}

const rootEl = document.getElementById("root");
if (!rootEl) {
  throw new Error("#root not found");
}
const root = rootEl;

/** 清扫过期画像缓存、检查 Service Worker：都不影响首屏，等空闲再做。 */
function runStartupMaintenance() {
  pruneExpiredIpProfileCache();
  void updateKomariServiceWorker();
}

async function bootstrap() {
  if (isAdminPath(window.location.pathname)) {
    const { AdminRecovery } = await import("@/app/shell/AdminRecovery");
    await whenStylesReady();
    window.__nodoraBooted = true;
    createRoot(root).render(
      <React.StrictMode>
        <AdminRecovery />
      </React.StrictMode>,
    );
    runWhenIdle(pruneExpiredIpProfileCache);
    return;
  }

  if (
    import.meta.env.DEV &&
    new URLSearchParams(window.location.search).get("mock") === "1"
  ) {
    const { installDevMockApi } = await import("./dev/mockApi");
    installDevMockApi();
  }

  // 站点配置与登录态决定首屏能不能往下走，不等 React 挂载就先发出去。
  void queryClient.prefetchQuery(publicConfigQueryOptions);
  void queryClient.prefetchQuery(authQueryOptions);

  await whenStylesReady();
  window.__nodoraBooted = true;
  createRoot(root).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );

  runWhenIdle(runStartupMaintenance);
}

void bootstrap();
