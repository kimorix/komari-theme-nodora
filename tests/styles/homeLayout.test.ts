import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const tabs = readFileSync(new URL("../../src/components/node/HomeFilterTabs.tsx", import.meta.url), "utf8");
const dashboard = ["dashboard-base", "dashboard"].map(name => readFileSync(new URL(`../../src/styles/${name}.css`, import.meta.url), "utf8")).join("\n");
const homeCss = readFileSync(new URL("../../src/styles/home.css", import.meta.url), "utf8");
const surfaceCss = readFileSync(new URL("../../src/styles/surface.css", import.meta.url), "utf8");
const homeSource = readFileSync(new URL("../../src/pages/Home.tsx", import.meta.url), "utf8");
const controlsSource = readFileSync(
  new URL("../../src/components/shell/HomeControls.tsx", import.meta.url),
  "utf8",
);
const miniSource = readFileSync(
  new URL("../../src/components/node/MiniNodeCard.tsx", import.meta.url),
  "utf8",
);
const nodeGridSource = readFileSync(
  new URL("../../src/components/node/NodeGrid.tsx", import.meta.url),
  "utf8",
);
const appShellSource = readFileSync(
  new URL("../../src/components/shell/AppShell.tsx", import.meta.url),
  "utf8",
);
const routerSource = readFileSync(new URL("../../src/router.tsx", import.meta.url), "utf8");

describe("home responsive layout contracts", () => {
  it("首页保留站名，布局和排序位于筛选行", () => {
    expect(controlsSource).toContain("config?.sitename");
    expect(nodeGridSource).toContain("<HomeHeader assets={showCostDetailButton}");
    expect(nodeGridSource).toMatch(/className="lp-actions"[\s\S]*<HomeSortControl[\s\S]*<LayoutControls/);
    expect(homeSource).toContain("<NodeGrid");
  });

  it("has no timed header hiding (removed in 1.8.2)", () => {
    expect(homeSource).not.toContain("is-home-header-hidden");
    expect(homeSource).not.toContain("enableHomeHeaderAutoHide");
    expect(homeCss).not.toContain("is-home-header-hidden");
  });

  it("keeps both horizontal edges inside viewport safe areas", () => {
    expect(surfaceCss).toContain("env(safe-area-inset-left, 0px)");
    expect(surfaceCss).toContain("env(safe-area-inset-right, 0px)");
    expect(surfaceCss).toMatch(/padding-left:\s*max\(var\(--app-gutter\)/);
    expect(surfaceCss).toMatch(/padding-right:\s*max\(var\(--app-gutter\)/);
  });

  it("enforces the mini card width floor before adding another fixed column", () => {
    expect(homeCss).toContain("minmax(var(--mini-card-min-width, 260px), 1fr)");
    for (const breakpoint of [1440, 1150, 860, 580]) {
      expect(homeCss).toContain(`@media (max-width: ${breakpoint}px)`);
    }
  });

  it("关闭布局时卸载面板，配色只向登录用户开放", () => {
    expect(controlsSource).toMatch(/!mobile &&\s*expanded &&/);
    expect(controlsSource).toMatch(/loggedIn &&\s*palette &&/);
    expect(controlsSource).toContain("dialog.showModal()");
  });

  it("keeps mini cards observer-free and URL-encodes their detail route", () => {
    expect(miniSource).not.toMatch(
      /from\s+["']\.\/(?:MetricBar|LatencyBars|QualityBars|HealthBars|CanvasStrip)["']/,
    );
    expect(miniSource).not.toContain("<canvas");
    expect(miniSource).toContain("encodeURIComponent(node.uuid)");
  });

  it("does not render zero-value overview cards before the node store is hydrated", () => {
    expect(nodeGridSource).toContain("hydrated: storeHydrated");
    expect(nodeGridSource).toContain("!themeSettings.isReady || !storeHydrated");
    expect(nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated")).toBeLessThan(
      nodeGridSource.indexOf("const homeHeader"),
    );
    const loadingBranch = nodeGridSource.slice(
      nodeGridSource.indexOf("!themeSettings.isReady || !storeHydrated"),
      nodeGridSource.indexOf("const homeHeader"),
    );
    expect(loadingBranch).not.toContain("<Spinner");
    expect(loadingBranch).toContain("home-skeleton-card");
    expect(loadingBranch).not.toContain("<HomeOverviewCards");
  });

  it("桌面仅管理员可以拖动地区，手机使用系统选择框", () => {
    expect(nodeGridSource).toContain("canReorderFilters && !isMobileViewport");
    expect(nodeGridSource).toContain("showRegionBar && filterReorderingEnabled");
    expect(nodeGridSource).toMatch(/className="lp-actions"[\s\S]*<RegionTabs[\s\S]*<RegionSelect/);
    expect(tabs).toContain('className="lp-layout lp-region-menu"');
    expect(tabs).toMatch(/<select\s+aria-label="地区筛选"/);
    expect(dashboard).toMatch(/\.lp-areas\s*\{[^}]*grid-template-columns:\s*repeat\(2,/);
    expect(dashboard).toMatch(/\.lp-region-box\s*\{[^}]*overflow:\s*auto/);
  });

  it("keeps home filters in the URL and the search box in the filter row", () => {
    expect(nodeGridSource).toContain("useHomeFilters()");
    expect(nodeGridSource).toContain("<HomeSearch");
    expect(nodeGridSource).toContain("<OfflineFilterPill");
    expect(nodeGridSource).toContain("filterHomeNodes(");
    // 手机端展开的搜索框独占整行,iOS 下字号不低于 16px 以免聚焦放大。
    expect(homeCss).toMatch(/\.home-search\.is-collapsible\s*\{[^}]*flex:\s*1 1 100%;/);
    expect(homeCss).toMatch(/\.home-search\.is-collapsible \.home-search-input\s*\{[^}]*font-size:\s*16px;/);
  });

  it("keeps access and initial home hydration behind one shell-owned spinner", () => {
    expect(appShellSource).toContain("useNodeStoreStatus(canHydrateHome)");
    expect(appShellSource).toContain("isCheckingAccess || isCheckingHomeData");
    expect(appShellSource).toContain("isCheckingShell ?");
    expect(routerSource).toContain('import { Home } from "@/pages/Home"');
    expect(routerSource).not.toMatch(/const Home\s*=\s*lazy/);
    expect(routerSource).toContain("element: <Home />");
  });
});
