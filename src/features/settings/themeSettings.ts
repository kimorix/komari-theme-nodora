import type { Appearance } from "@/types/appearance";
import type { ThemeSettings } from "@/types/komari";
import { isNodeViewMode, normalizeViewModeForDevice, type NodeViewMode } from "@/types/nodeView";
import { normalizeTrafficResetDays } from "@/features/traffic/model/trafficReset";
import {
  normalizeTrafficBaselines,
  type TrafficBaseline,
} from "@/features/traffic/model/trafficBaseline";
import {
  DEFAULT_COST_RATE_API_URL,
  normalizeCostRateApiUrl,
} from "@/features/billing/exchangeRates";
import {
  normalizeCostIgnoredNodes,
  normalizeCostPremiums,
  type CostPremiumEntry,
} from "@/features/billing/cost";
import { normalizeNodeIdentityList } from "@/features/nodes/model/nodeIdentity";
import {
  DEFAULT_CARD_STYLE,
  normalizeCardStyle,
  normalizeCardStyleByView,
  type CardStyle,
  type CardStyleMap,
} from "@/features/nodes/model/cardStyle";
import { normalizeMultiPingNodeRoutes, type MultiPingNodeRoutes } from "@/features/ping/routeLines";
import {
  normalizeHomeGroupOrder,
  normalizeHomeRegionOrder,
} from "@/features/nodes/model/homeNodes";
import {
  HOME_SORT_NATURAL_DIRECTION,
  isHomeSortDirection,
  isHomeSortField,
  type HomeSortDirection,
  type HomeSortField,
} from "@/features/nodes/filters/homeSort";
import {
  normalizeHomepageMultiPingNodeLabels,
  normalizeHomepageMultiPingTaskIds,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepagePingTaskBindings,
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "@/features/ping/pingTasks";


/**
 * 外观单按钮只在浅色与深色之间切换,不再经过“跟随系统”。
 * 当前若仍是跟随系统(首次访问的默认),按当前实际显示的明暗切到相反的一档。
 */
export function getNextAppearance(
  current: Appearance,
  resolved: "light" | "dark" = current === "dark" ? "dark" : "light",
): Appearance {
  const effective = current === "system" ? resolved : current;
  return effective === "dark" ? "light" : "dark";
}

export interface ResolvedThemeSettings {
  desktopNodeViewMode: NodeViewMode;
  mobileNodeViewMode: NodeViewMode;
  /** 卡片风格总默认，默认经典。 */
  defaultCardStyle: CardStyle;
  /** 按视图覆盖（稀疏：只含与总默认不同的视图）。 */
  cardStyleByView: CardStyleMap;
  /** 允许访客在首页按视图自选风格；关掉时访客已存的选择不删，重新打开后恢复。 */
  allowVisitorCardStyle: boolean;
  enableAdminButton: boolean;
  hideAdminEntryWhenLoggedOut: boolean;
  showPingChart: boolean;
  homepagePingBindings: HomepagePingTaskBindings;
  enableHomepageMultiPing: boolean;
  homepageMultiPingTaskIds: number[];
  homepageMultiPingNodeTaskIds: HomepageMultiPingNodeTaskIds;
  homepageMultiPingNodeLabels: HomepageMultiPingNodeLabels;
  /** 每台服务器三网回程路线覆盖;没配的运营商从 tags / 公开备注自动识别。 */
  multiPingNodeRoutes: MultiPingNodeRoutes;
  /** 卡片 V4 / V6 旁的三网回程路线胶囊，独立于三网延迟开关；默认开。 */
  showCarrierRoutes: boolean;
  showHomeOverview: boolean;
  showGroupTabs: boolean;
  showRegionBar: boolean;
  homeGroupOrder: string[];
  homeRegionOrder: string[];
  homeSortField: HomeSortField;
  homeSortDirection: HomeSortDirection;
  showCostsToGuests: boolean;
  showCostSummary: boolean;
  compactShowTrafficTotal: boolean;
  compactShowBilling: boolean;
  compactShowUptime: boolean;
  /** 卡片上的 24h 可用率 · 丢包角标(数据来自 Ping 记录,进入视口才请求)。默认开启。 */
  showUptimeBadge: boolean;
  /** 详情页“IP 画像”：用公开免 key 数据源在浏览器里按需查询节点 IP 的归属与 C 段。默认开启。 */
  showIpProfile: boolean;
  showConnections: boolean;
  showTodayTrafficPopover: boolean;
  trafficResetDays: Record<string, number>;
  /** 当期流量基线（SG 定时脚本在重置日快照，见 utils/trafficBaseline）；缺失时回退到累计值。 */
  trafficBaselines: Record<string, TrafficBaseline>;
  hiddenNodes: string[];
  costIgnoredNodes: string[];
  costPremiums: Record<string, CostPremiumEntry>;
  costRateApiUrl: string;
}

export const DEFAULT_THEME_SETTINGS: ResolvedThemeSettings = {
  desktopNodeViewMode: "compact",
  mobileNodeViewMode: "compact",
  defaultCardStyle: DEFAULT_CARD_STYLE,
  cardStyleByView: {},
  allowVisitorCardStyle: true,
  enableAdminButton: true,
  hideAdminEntryWhenLoggedOut: false,
  showPingChart: true,
  homepagePingBindings: {},
  enableHomepageMultiPing: true,
  homepageMultiPingTaskIds: [],
  homepageMultiPingNodeTaskIds: {},
  homepageMultiPingNodeLabels: {},
  multiPingNodeRoutes: {},
  showCarrierRoutes: true,
  showHomeOverview: true,
  showGroupTabs: true,
  showRegionBar: true,
  homeGroupOrder: [],
  homeRegionOrder: [],
  homeSortField: "default",
  homeSortDirection: HOME_SORT_NATURAL_DIRECTION.default,
  showCostsToGuests: true,
  showCostSummary: true,
  compactShowTrafficTotal: true,
  compactShowBilling: true,
  compactShowUptime: true,
  showUptimeBadge: true,
  showIpProfile: true,
  showConnections: true,
  showTodayTrafficPopover: true,
  trafficResetDays: {},
  trafficBaselines: {},
  hiddenNodes: [],
  costIgnoredNodes: [],
  costPremiums: {},
  costRateApiUrl: DEFAULT_COST_RATE_API_URL,
};

/** 站点设置和访客会话共用旧视图值的迁移规则。 */
export function normalizeNodeViewMode(value: unknown, fallback: NodeViewMode = "compact"): NodeViewMode {
  if (value === "stack" || value === "deck") {
    return "split";
  }
  if (isNodeViewMode(value)) {
    return value;
  }
  return typeof value === "string" && value.length > 0 ? "compact" : fallback;
}

function enabledUnlessFalse(value: unknown) {
  return value !== false;
}

export function shouldShowAdminEntry(
  settings: Pick<
    ResolvedThemeSettings,
    "enableAdminButton" | "hideAdminEntryWhenLoggedOut"
  >,
  loggedIn: boolean,
) {
  // enableAdminButton 是旧版隐藏字段，继续保留其全局禁用语义；新设置只对未登录访客生效。
  return (
    settings.enableAdminButton &&
    (loggedIn || !settings.hideAdminEntryWhenLoggedOut)
  );
}

export function canViewCosts(
  settings: Pick<ResolvedThemeSettings, "showCostsToGuests">,
  loggedIn: boolean,
) {
  return loggedIn || settings.showCostsToGuests;
}

// 管理员默认排序:字段非法回落 default;方向非法时回落该字段的自然方向(文本升、数值降)。
function normalizeHomeSortDefault(
  field: unknown,
  direction: unknown,
): { homeSortField: HomeSortField; homeSortDirection: HomeSortDirection } {
  const homeSortField = isHomeSortField(field) ? field : "default";
  return {
    homeSortField,
    homeSortDirection: isHomeSortDirection(direction)
      ? direction
      : HOME_SORT_NATURAL_DIRECTION[homeSortField],
  };
}

type RawThemeSettings = (ThemeSettings & Record<string, unknown>) | null | undefined;

/** 外观与视图档：深浅色、桌面/手机卡片档、管理入口开关。 */
function normalizeThemeSettingsAppearance(
  settings: RawThemeSettings,
): Pick<
    ResolvedThemeSettings,
    | "desktopNodeViewMode"
    | "mobileNodeViewMode"
    | "defaultCardStyle"
    | "cardStyleByView"
    | "allowVisitorCardStyle"
    | "enableAdminButton"
    | "hideAdminEntryWhenLoggedOut"
  > {
  const defaultCardStyle = normalizeCardStyle(settings?.defaultCardStyle);
  return {
    desktopNodeViewMode: normalizeNodeViewMode(
      settings?.desktopNodeViewMode,
      DEFAULT_THEME_SETTINGS.desktopNodeViewMode,
    ),
    mobileNodeViewMode: normalizeViewModeForDevice(
      normalizeNodeViewMode(settings?.mobileNodeViewMode, DEFAULT_THEME_SETTINGS.mobileNodeViewMode),
      "mobile",
      DEFAULT_THEME_SETTINGS.mobileNodeViewMode,
    ),
    defaultCardStyle,
    cardStyleByView: normalizeCardStyleByView(settings?.cardStyleByView, defaultCardStyle),
    allowVisitorCardStyle: enabledUnlessFalse(settings?.allowVisitorCardStyle),
    enableAdminButton: enabledUnlessFalse(settings?.enableAdminButton),
    hideAdminEntryWhenLoggedOut:
      settings?.hideAdminEntryWhenLoggedOut === true,
  };
}

/** Ping 与多网测速：图表开关、任务绑定、逐台覆盖与运营商线路。 */
function normalizeThemeSettingsPing(
  settings: RawThemeSettings,
): Pick<
    ResolvedThemeSettings,
    | "showPingChart"
    | "homepagePingBindings"
    | "enableHomepageMultiPing"
    | "homepageMultiPingTaskIds"
    | "homepageMultiPingNodeTaskIds"
    | "homepageMultiPingNodeLabels"
    | "multiPingNodeRoutes"
    | "showCarrierRoutes"
  > {
  return {
    showPingChart: enabledUnlessFalse(settings?.showPingChart),
    homepagePingBindings: normalizeHomepagePingTaskBindings(settings?.homepagePingBindings),
    // 保留开关原值，让管理页能呈现并修复不完整配置；首页消费方仅在任务恰好为三项时启用。
    enableHomepageMultiPing: settings?.enableHomepageMultiPing !== false,
    homepageMultiPingTaskIds: normalizeHomepageMultiPingTaskIds(
      settings?.homepageMultiPingTaskIds,
    ),
    homepageMultiPingNodeTaskIds: normalizeHomepageMultiPingNodeTaskIds(
      settings?.homepageMultiPingNodeTaskIds,
    ),
    homepageMultiPingNodeLabels: normalizeHomepageMultiPingNodeLabels(
      settings?.homepageMultiPingNodeLabels,
    ),
    // 旧设置没有此字段时归一化为 {},全部走自动识别。
    multiPingNodeRoutes: normalizeMultiPingNodeRoutes(settings?.multiPingNodeRoutes),
    showCarrierRoutes: enabledUnlessFalse(settings?.showCarrierRoutes),
  };
}

/** 首页展示：总览、分组/地区栏、排序、费用与紧凑卡片开关。 */
function normalizeThemeSettingsHome(
  settings: RawThemeSettings,
): Pick<
  ResolvedThemeSettings,
  | "showHomeOverview"
  | "showGroupTabs"
  | "showRegionBar"
  | "homeGroupOrder"
  | "homeRegionOrder"
  | "homeSortField"
  | "homeSortDirection"
> {
  return {
    showHomeOverview: enabledUnlessFalse(settings?.showHomeOverview),
    showGroupTabs: enabledUnlessFalse(settings?.showGroupTabs),
    showRegionBar: enabledUnlessFalse(settings?.showRegionBar),
    homeGroupOrder: normalizeHomeGroupOrder(settings?.homeGroupOrder),
    homeRegionOrder: normalizeHomeRegionOrder(settings?.homeRegionOrder),
    ...normalizeHomeSortDefault(settings?.homeSortField, settings?.homeSortDirection),
  };
}

/** 首页徽章与可见性：费用、评分、紧凑卡片开关、IP 画像、连接数、重置日与隐藏节点。 */
function normalizeThemeSettingsBadges(
  settings: RawThemeSettings,
): Pick<
  ResolvedThemeSettings,
  | "showCostsToGuests"
  | "showCostSummary"
  | "compactShowTrafficTotal"
  | "compactShowBilling"
  | "compactShowUptime"
  | "showUptimeBadge"
  | "showIpProfile"
  | "showConnections"
  | "showTodayTrafficPopover"
  | "trafficResetDays"
  | "trafficBaselines"
  | "hiddenNodes"
> {
  return {
    // 默认公开以保持存量站点升级后的展示行为；站长可显式关闭访客费用展示。
    showCostsToGuests: enabledUnlessFalse(settings?.showCostsToGuests),
    showCostSummary: enabledUnlessFalse(settings?.showCostSummary),
    compactShowTrafficTotal: enabledUnlessFalse(settings?.compactShowTrafficTotal),
    compactShowBilling: enabledUnlessFalse(settings?.compactShowBilling),
    compactShowUptime: enabledUnlessFalse(settings?.compactShowUptime),
    // 默认开启;没绑定 Ping 任务或无记录的节点本来就不显示角标,站长可整体关闭。
    showUptimeBadge: enabledUnlessFalse(settings?.showUptimeBadge),
    // 默认开启；只在拿得到 IP（登录态或站长允许访客看 IP）且用户点开时才发请求。
    showIpProfile: enabledUnlessFalse(settings?.showIpProfile),
    // 新站总览默认含连接数，保留已有站点显式关闭的偏好。
    showConnections: enabledUnlessFalse(settings?.showConnections),
    showTodayTrafficPopover: enabledUnlessFalse(settings?.showTodayTrafficPopover),
    trafficResetDays: normalizeTrafficResetDays(settings?.trafficResetDays),
    trafficBaselines: normalizeTrafficBaselines(settings?.trafficBaselines),
    hiddenNodes: normalizeNodeIdentityList(settings?.hiddenNodes),
  };
}

/** 成本：忽略节点、溢价条目与汇率接口。 */
function normalizeThemeSettingsCost(
  settings: RawThemeSettings,
): Pick<ResolvedThemeSettings, "costIgnoredNodes" | "costPremiums" | "costRateApiUrl"> {
  return {
    costIgnoredNodes: normalizeCostIgnoredNodes(settings?.costIgnoredNodes),
    costPremiums: normalizeCostPremiums(settings?.costPremiums),
    costRateApiUrl: normalizeCostRateApiUrl(settings?.costRateApiUrl),
  };
}

export function normalizeThemeSettings(
  settings: RawThemeSettings,
): ResolvedThemeSettings {
  return {
    ...normalizeThemeSettingsAppearance(settings),
    ...normalizeThemeSettingsPing(settings),
    ...normalizeThemeSettingsHome(settings),
    ...normalizeThemeSettingsBadges(settings),
    ...normalizeThemeSettingsCost(settings),
  };
}
