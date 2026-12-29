import { describe, expect, it } from "vitest";
import {
  DEFAULT_THEME_SETTINGS,
  canViewCosts,
  normalizeThemeSettings,
  shouldShowAdminEntry,
} from "@/utils/themeSettings";

describe("normalizeThemeSettings", () => {
  it("新站默认小卡和连接数，旧站明确选择的视图与隐私设置优先", () => {
    expect(normalizeThemeSettings({})).toMatchObject({ desktopNodeViewMode: "compact", showConnections: true });
    const saved = { desktopNodeViewMode: "large", showConnections: false } as const;
    expect(normalizeThemeSettings(saved)).toMatchObject(saved);
  });
  it("defaults carrier routes to empty and normalizes per-server overrides", () => {
    expect(normalizeThemeSettings({}).multiPingNodeRoutes).toEqual({});
    expect(DEFAULT_THEME_SETTINGS.multiPingNodeRoutes).toEqual({});
    expect(
      normalizeThemeSettings({
        multiPingNodeRoutes: { " sg ": [" CN2 GT ", "", "CMIN2"], empty: ["", "", ""] },
      }).multiPingNodeRoutes,
    ).toEqual({ sg: ["CN2 GT", "", "CMIN2"] });
    expect(
      normalizeThemeSettings({ multiPingNodeRoutes: "bad" } as Record<string, unknown>)
        .multiPingNodeRoutes,
    ).toEqual({});
  });

  it("maps the removed stack (and older deck) values to the split view mode", () => {
    expect(normalizeThemeSettings({ desktopNodeViewMode: "deck" } as Record<string, unknown>).desktopNodeViewMode).toBe("split");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "deck" } as Record<string, unknown>).mobileNodeViewMode).toBe("compact");
    expect(normalizeThemeSettings({ desktopNodeViewMode: "stack" }).desktopNodeViewMode).toBe("split");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "stack" }).mobileNodeViewMode).toBe("compact");
  });

  it("accepts split on desktop and falls back to compact on mobile", () => {
    expect(normalizeThemeSettings({ desktopNodeViewMode: "split" }).desktopNodeViewMode).toBe("split");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "split" }).mobileNodeViewMode).toBe("compact");
  });

  it("uses only theme traffic reset overrides, ignoring backend reset fields", () => {
    expect(normalizeThemeSettings({}).trafficResetDays).toEqual({});
    expect(normalizeThemeSettings({ traffic_reset_day: 20 }).trafficResetDays).toEqual({});
    expect(normalizeThemeSettings({
      traffic_reset_day: 20,
      trafficResetDays: { node: 15, invalid: 32 },
    }).trafficResetDays).toEqual({ node: 15 });
  });

  it("defaults region order to automatic and preserves custom order while the bar is disabled", () => {
    expect(normalizeThemeSettings({}).homeRegionOrder).toEqual([]);
    expect(normalizeThemeSettings({
      showRegionBar: false,
      homeRegionOrder: [" us ", "JP", "US", "ZZ", "UN"],
    })).toMatchObject({
      showRegionBar: false,
      homeRegionOrder: ["US", "JP", "UN"],
    });
  });

  it("ignores removed video and ambient settings from old saved configs", () => {
    // 1.8.2 删除了视频背景与环境动效:旧配置里残留的字段只读已知键,加载不能崩,
    // 归一化结果也不再包含这些字段。
    const settings = normalizeThemeSettings({
      backgroundMediaType: "video",
      backgroundVideo: "https://cdn.example/day.mp4",
      backgroundVideoDark: "/media/night.mp4",
      enableAmbientEffect: true,
      ambientEffect: "leaves",
    } as never);

    expect(settings).not.toHaveProperty("backgroundMediaType");
    expect(settings).not.toHaveProperty("backgroundVideo");
    expect(settings).not.toHaveProperty("backgroundVideoDark");
    expect(settings).not.toHaveProperty("enableAmbientEffect");
    expect(settings).not.toHaveProperty("ambientEffect");
  });

  it("keeps mini and falls unknown saved view modes back to compact", () => {
    const settings = normalizeThemeSettings({
      desktopNodeViewMode: "retired-view",
      mobileNodeViewMode: "retired-view",
    } as never);

    expect(settings.desktopNodeViewMode).toBe("compact");
    expect(settings.mobileNodeViewMode).toBe("compact");
    expect(normalizeThemeSettings({ desktopNodeViewMode: "mini" }).desktopNodeViewMode).toBe(
      "mini",
    );
    expect(normalizeThemeSettings({ mobileNodeViewMode: "mini" }).mobileNodeViewMode).toBe("mini");
    expect(normalizeThemeSettings({ mobileNodeViewMode: "list" }).mobileNodeViewMode).toBe(
      "compact",
    );
  });

  it("defaults the 24h uptime badge on unless explicitly disabled", () => {
    expect(DEFAULT_THEME_SETTINGS.showUptimeBadge).toBe(true);
    expect(normalizeThemeSettings(undefined).showUptimeBadge).toBe(true);
    expect(normalizeThemeSettings({}).showUptimeBadge).toBe(true);
    expect(normalizeThemeSettings({ showUptimeBadge: false }).showUptimeBadge).toBe(false);
    expect(DEFAULT_THEME_SETTINGS.showIpProfile).toBe(true);
    expect(normalizeThemeSettings({}).showIpProfile).toBe(true);
    expect(normalizeThemeSettings({ showIpProfile: false }).showIpProfile).toBe(false);
  });

  it("defaults carrier route chips on, independent of the multi-ping switch", () => {
    expect(DEFAULT_THEME_SETTINGS.showCarrierRoutes).toBe(true);
    expect(normalizeThemeSettings({}).showCarrierRoutes).toBe(true);
    expect(
      normalizeThemeSettings({ enableHomepageMultiPing: false }).showCarrierRoutes,
    ).toBe(true);
    expect(normalizeThemeSettings({ showCarrierRoutes: false }).showCarrierRoutes).toBe(false);
  });

  it("忽略已退役的首页开关，保留排序字段与单色偏好", () => {
    const settings = normalizeThemeSettings({
      enableHomeSort: false, showCardGroup: true, showOverviewRatings: true,
      homeSortField: "speed", monoMetrics: true,
    });
    expect(settings).not.toHaveProperty("enableHomeSort");
    expect(settings).not.toHaveProperty("showCardGroup");
    expect(settings).not.toHaveProperty("showOverviewRatings");
    expect(settings.homeSortField).toBe("speed");
    expect(settings.monoMetrics).toBe(true);
  });

  it("normalizes homepage multi-ping tasks while preserving an enabled draft for repair", () => {
    expect(normalizeThemeSettings({}).enableHomepageMultiPing).toBe(true);
    expect(normalizeThemeSettings({ enableHomepageMultiPing: false }).enableHomepageMultiPing).toBe(false);
    expect(
      normalizeThemeSettings({
        enableHomepageMultiPing: true,
        homepageMultiPingTaskIds: [3, 1],
      }).enableHomepageMultiPing,
    ).toBe(true);

    const resolved = normalizeThemeSettings({
      enableHomepageMultiPing: true,
      homepageMultiPingTaskIds: [3, 1, 3, 2, 4],
    });
    expect(resolved.enableHomepageMultiPing).toBe(true);
    expect(resolved.homepageMultiPingTaskIds).toEqual([3, 1, 2]);
  });

  it("normalizes complete per-node multi-ping overrides and drops malformed entries", () => {
    const resolved = normalizeThemeSettings({
      homepageMultiPingNodeTaskIds: {
        "node-a": [4, 2, 3],
        "node-b": [1, 1, 2],
      },
    });

    expect(resolved.homepageMultiPingNodeTaskIds).toEqual({
      "node-a": [4, 2, 3],
    });
    expect(normalizeThemeSettings({}).homepageMultiPingNodeTaskIds).toEqual({});
  });

  it("defaults home sort to weight ascending and falls back to a field's natural direction", () => {
    const base = normalizeThemeSettings({});
    expect(base.homeSortField).toBe("default");
    expect(base.homeSortDirection).toBe("asc");

    // 指定字段但缺省方向 → 回落该字段自然方向(网速为降序)。
    expect(normalizeThemeSettings({ homeSortField: "speed" } as never).homeSortDirection).toBe("desc");
    // 非法字段回落 default。
    expect(normalizeThemeSettings({ homeSortField: "nope" } as never).homeSortField).toBe("default");
  });

  it("ignores the removed fake-ping and header-hiding settings from old saved configs", () => {
    // 1.8.2 删除了访客假 Ping 与顶栏自动隐藏:旧配置里残留的字段只读已知键,
    // 归一化结果不再包含这些字段。
    const settings = normalizeThemeSettings({
      fakePingForUnbound: true,
      enableHomeHeaderAutoHide: true,
      homeHeaderVisibleSeconds: 12,
    } as never);

    expect(settings).not.toHaveProperty("fakePingForUnbound");
    expect(settings).not.toHaveProperty("enableHomeHeaderAutoHide");
    expect(settings).not.toHaveProperty("homeHeaderVisibleSeconds");
  });

  it("hides the admin entry only from logged-out visitors when explicitly enabled", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.hideAdminEntryWhenLoggedOut).toBe(false);
    expect(shouldShowAdminEntry(defaults, false)).toBe(true);

    const visitorHidden = normalizeThemeSettings({
      hideAdminEntryWhenLoggedOut: true,
    });
    expect(shouldShowAdminEntry(visitorHidden, false)).toBe(false);
    expect(shouldShowAdminEntry(visitorHidden, true)).toBe(true);

    // 旧字段继续作为全局总开关，避免改变存量手工配置的行为。
    const legacyDisabled = normalizeThemeSettings({ enableAdminButton: false });
    expect(shouldShowAdminEntry(legacyDisabled, false)).toBe(false);
    expect(shouldShowAdminEntry(legacyDisabled, true)).toBe(false);
  });

  it("can hide costs from guests without affecting logged-in administrators", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.showCostsToGuests).toBe(true);
    expect(canViewCosts(defaults, false)).toBe(true);

    const privateCosts = normalizeThemeSettings({ showCostsToGuests: false });
    expect(canViewCosts(privateCosts, false)).toBe(false);
    expect(canViewCosts(privateCosts, true)).toBe(true);
  });

  it("parses hiddenNodes from a delimited string and dedupes", () => {
    expect(normalizeThemeSettings({}).hiddenNodes).toEqual([]);
    expect(
      normalizeThemeSettings({ hiddenNodes: "节点A, 节点A\nuuid-1；节点B" } as never).hiddenNodes,
    ).toEqual(["节点A", "uuid-1", "节点B"]);
  });
});

describe("appearance single-button cycle", () => {
  it("toggles only between light and dark", async () => {
    const { getNextAppearance } = await import("@/utils/themeSettings");
    expect(getNextAppearance("light")).toBe("dark");
    expect(getNextAppearance("dark")).toBe("light");
    expect(getNextAppearance("system", "dark")).toBe("light");
    expect(getNextAppearance("system", "light")).toBe("dark");
  });

  it("defaults the mono-metrics display switch to off", () => {
    const defaults = normalizeThemeSettings({});
    expect(defaults.monoMetrics).toBe(false);
    expect(normalizeThemeSettings({ monoMetrics: true }).monoMetrics).toBe(true);
  });

  it("ignores the removed high-contrast-cards setting from old saved configs", () => {
    // 1.8.2 删除了高对比卡片(surfaceOpacity 已覆盖):旧配置残留字段不进入归一化结果。
    const settings = normalizeThemeSettings({ highContrastCards: true } as never);
    expect(settings).not.toHaveProperty("highContrastCards");
  });
});

describe("卡片风格设置（1.8.957）", () => {
  it("老配置零迁移：缺字段 = 经典、无覆盖、允许访客", () => {
    const s = normalizeThemeSettings({});
    expect(s.defaultCardStyle).toBe("classic");
    expect(s.cardStyleByView).toEqual({});
    expect(s.allowVisitorCardStyle).toBe(true);
  });

  it("非法总默认回落经典；覆盖表稀疏化", () => {
    const s = normalizeThemeSettings({
      defaultCardStyle: "neon",
      cardStyleByView: { large: "data", compact: "classic", stack: "clean", mini: 3 },
      allowVisitorCardStyle: false,
    } as never);
    expect(s.defaultCardStyle).toBe("classic");
    expect(s.cardStyleByView).toEqual({ large: "data" });
    expect(s.allowVisitorCardStyle).toBe(false);
  });

  it("覆盖值与总默认相同的会被丢掉", () => {
    const s = normalizeThemeSettings({ defaultCardStyle: "data", cardStyleByView: { large: "data", split: "clean" } });
    expect(s.cardStyleByView).toEqual({ split: "clean" });
  });
});
