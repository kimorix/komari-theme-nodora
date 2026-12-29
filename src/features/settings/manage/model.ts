// 由 ThemeManage.tsx 拆出（v1.7.0 纯重构，行为不变）。
import {
  Grid3x3,
  PanelLeft,
  LayoutGrid,
  List,
  Rows3,
} from "lucide-react";
import type {
  AdminClient,
  PingTask,
  ThemeSettings,
} from "@/types/komari";
import {
  normalizeBackgroundAlignment,
  normalizeBackgroundUrl,
  type BackgroundPosition,
  type BackgroundSize,
} from "@/utils/background";
import { normalizeMultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import {
  normalizeCostIgnoredNodes,
  normalizeCostPremiums,
  normalizeCostRateApiUrl,
  type CostPremiumEntry,
} from "@/features/billing/cost";
import { normalizeNodeIdentityList } from "@/features/nodes/model/nodeIdentity";
import { formatLocalDateKey } from "@/utils/time";
import { CARD_STYLE_VIEWS, type CardStyleMap } from "@/features/nodes/model/cardStyle";
import { normalizeTrafficResetDays } from "@/features/traffic/model/trafficReset";
import {
  normalizeHomepageMultiPingNodeLabels,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepagePingTaskBindings,
  type HomepagePingTaskBindings,
} from "@/features/ping/pingTasks";
import {
  DESKTOP_ONLY_VIEW_MODES,
  normalizeThemeSettings,
  type ResolvedThemeSettings,
} from "@/features/settings/themeSettings";

export const NODE_VIEW_MODE_OPTIONS = [
  { value: "large", label: "大卡片", icon: LayoutGrid },
  { value: "compact", label: "小卡片", icon: Rows3 },
  { value: "mini", label: "迷你卡片", icon: Grid3x3 },
  { value: "list", label: "列表", icon: List },
  { value: "split", label: "分栏", icon: PanelLeft },
] as const;
export const MOBILE_VIEW_MODE_OPTIONS = NODE_VIEW_MODE_OPTIONS.filter(
  (option) => !DESKTOP_ONLY_VIEW_MODES.includes(option.value),
);
export const BACKGROUND_SIZE_OPTIONS: Array<{ value: BackgroundSize; label: string }> = [
  { value: "cover", label: "填满" },
  { value: "contain", label: "完整" },
  { value: "auto", label: "原始" },
];
export const BACKGROUND_POSITION_OPTIONS: Array<{ value: BackgroundPosition; label: string }> = [
  { value: "top", label: "顶部" },
  { value: "center", label: "居中" },
  { value: "bottom", label: "底部" },
];

export function localDateInputMax() {
  // 与 utils/time 的 formatLocalDateKey 同口径：本地时区当日 YYYY-MM-DD。
  return formatLocalDateKey();
}

export function sortTasks(tasks: PingTask[]) {
  return [...tasks].sort((left, right) => {
    if (left.weight !== right.weight) return left.weight - right.weight;
    if (left.id !== right.id) return left.id - right.id;
    return left.name.localeCompare(right.name);
  });
}

export function buildPremiumEntry(
  amount: number,
  paidCny?: number,
  acquiredAt?: string,
): CostPremiumEntry {
  return {
    amount,
    ...(paidCny != null ? { paidCny } : {}),
    ...(acquiredAt ? { acquiredAt } : {}),
  };
}

export function sortClients(clients: AdminClient[]) {
  return [...clients].sort((left, right) => {
    if (left.weight !== right.weight) return left.weight - right.weight;
    return left.name.localeCompare(right.name);
  });
}

export function filterClients(clients: AdminClient[], rawKeyword: string) {
  const keyword = rawKeyword.trim().toLowerCase();
  if (!keyword) return clients;
  return clients.filter((client) => {
    const group = String(client.group || "").toLowerCase();
    const region = String(client.region || "").toLowerCase();
    return (
      client.name.toLowerCase().includes(keyword) ||
      client.uuid.toLowerCase().includes(keyword) ||
      group.includes(keyword) ||
      region.includes(keyword)
    );
  });
}

export function summarizeNodes(
  uuids: string[],
  clientsById: Map<string, AdminClient>,
) {
  if (uuids.length === 0) return "未绑定节点";
  const names = uuids.map((uuid) => clientsById.get(uuid)?.name || uuid);
  const summary = names.join("、");
  return summary.length > 92 ? `${summary.slice(0, 92)}...` : summary;
}

export function pruneBindings(bindings: HomepagePingTaskBindings) {
  const normalized = normalizeHomepagePingTaskBindings(bindings);
  const pruned: HomepagePingTaskBindings = {};

  for (const [taskId, clients] of Object.entries(normalized)) {
    if (clients.length > 0) {
      pruned[taskId] = clients;
    }
  }

  return pruned;
}

export function applyClientAssignment(
  bindings: HomepagePingTaskBindings,
  taskId: number,
  clientUuid: string,
  checked: boolean,
) {
  const taskKey = String(taskId);
  const next = pruneBindings(bindings);

  for (const [currentTaskId, clients] of Object.entries(next)) {
    const filtered = clients.filter((uuid) => uuid !== clientUuid);
    if (filtered.length > 0) {
      next[currentTaskId] = filtered;
    } else {
      delete next[currentTaskId];
    }
  }

  if (checked) {
    const selected = next[taskKey] ?? [];
    next[taskKey] = Array.from(new Set([...selected, clientUuid])).sort((left, right) =>
      left.localeCompare(right),
    );
  }

  return next;
}

// 反查:client uuid → 所属 task id(字符串 key)。UI 保证每个 client 最多归属一个
// task,所以简单的后写覆盖 map 就是精确的。下面的「全选可用」reducer 和每次渲染的
// 可选节点过滤共用它,把「某 client 归属哪个 task」的推导收在一处。
export function invertBindings(bindings: HomepagePingTaskBindings): Map<string, string> {
  const assignedTaskByClient = new Map<string, string>();
  for (const [taskId, clients] of Object.entries(bindings)) {
    for (const clientUuid of clients) {
      assignedTaskByClient.set(clientUuid, taskId);
    }
  }
  return assignedTaskByClient;
}

export function applyAvailableClientAssignments(
  bindings: HomepagePingTaskBindings,
  taskId: number,
  clientUuids: string[],
) {
  const taskKey = String(taskId);
  const next = pruneBindings(bindings);
  const assignedTaskByClient = invertBindings(next);
  const selected = new Set(next[taskKey] ?? []);

  for (const clientUuid of clientUuids) {
    const assignedTaskId = assignedTaskByClient.get(clientUuid);
    if (assignedTaskId && assignedTaskId !== taskKey) continue;
    selected.add(clientUuid);
  }

  if (selected.size > 0) {
    next[taskKey] = [...selected].sort((left, right) => left.localeCompare(right));
  } else {
    delete next[taskKey];
  }

  return next;
}

// 本页托管设置的键清单唯一来源:草稿类型(ThemeDraft)、seed(draftFromSettings)与内容签名
// 都从它派生。新增一项设置只需在这里加一行,再到 JSX 里接 patch()。
// 刻意不标注返回类型:让推断给出全字段必填的具体类型,ThemeDraft 才能安全地 Omit/扩展。
export function pickManagedThemeSettings(settings: ResolvedThemeSettings) {
  return {
    desktopNodeViewMode: settings.desktopNodeViewMode,
    mobileNodeViewMode: settings.mobileNodeViewMode,
    defaultCardStyle: settings.defaultCardStyle,
    // 按视图固定键序，避免键序漂移被签名误判成未保存改动（同 costPremiums）。
    cardStyleByView: Object.fromEntries(
      CARD_STYLE_VIEWS.filter((view) => settings.cardStyleByView[view] != null).map((view) => [
        view,
        settings.cardStyleByView[view],
      ]),
    ) as CardStyleMap,
    allowVisitorCardStyle: settings.allowVisitorCardStyle,
    hideAdminEntryWhenLoggedOut: settings.hideAdminEntryWhenLoggedOut,
    homepagePingBindings: settings.homepagePingBindings,
    enableHomepageMultiPing: settings.enableHomepageMultiPing,
    homepageMultiPingTaskIds: settings.homepageMultiPingTaskIds,
    homepageMultiPingNodeTaskIds: settings.homepageMultiPingNodeTaskIds,
    homepageMultiPingNodeLabels: settings.homepageMultiPingNodeLabels,
    multiPingNodeRoutes: settings.multiPingNodeRoutes,
    showCarrierRoutes: settings.showCarrierRoutes,
    showHomeOverview: settings.showHomeOverview,
    showGroupTabs: settings.showGroupTabs,
    showRegionBar: settings.showRegionBar,
    homeSortField: settings.homeSortField,
    homeSortDirection: settings.homeSortDirection,
    showCostsToGuests: settings.showCostsToGuests,
    showCostSummary: settings.showCostSummary,
    compactShowTrafficTotal: settings.compactShowTrafficTotal,
    compactShowBilling: settings.compactShowBilling,
    compactShowUptime: settings.compactShowUptime,
    showConnections: settings.showConnections,
    showUptimeBadge: settings.showUptimeBadge,
    showIpProfile: settings.showIpProfile,
    showTodayTrafficPopover: settings.showTodayTrafficPopover,
    trafficResetDays: normalizeTrafficResetDays(settings.trafficResetDays),
    hiddenNodes: settings.hiddenNodes,
    costIgnoredNodes: settings.costIgnoredNodes,
    // 按键排序:costPremiums 的键序随编辑历史漂移(删掉再加回同一键会排到最后),而 dirty /
    // reseed 判断都走 JSON.stringify 签名——不排序会把"内容相同、键序不同"误判成有未保存改动。
    costPremiums: Object.fromEntries(
      Object.keys(settings.costPremiums)
        .sort()
        .map((uuid) => [uuid, settings.costPremiums[uuid]]),
    ),
    costRateApiUrl: settings.costRateApiUrl,
    enableBackgroundImage: settings.enableBackgroundImage,
    backgroundImage: settings.backgroundImage,
    backgroundImageMobile: settings.backgroundImageMobile,
    backgroundAlignment: settings.backgroundAlignment,
    surfaceOpacity: settings.surfaceOpacity,
  };
}

export function managedSettingsSignature(settings: ThemeSettings & Record<string, unknown>) {
  return JSON.stringify(pickManagedThemeSettings(normalizeThemeSettings(settings)));
}

type ManagedThemeSettings = ReturnType<typeof pickManagedThemeSettings>;

// 表单草稿:与托管设置同名同构,仅两处以「编辑态」存储——隐藏/忽略列表在表单里是多行文本
// (提交时再归一化回数组)。其余字段直接透传,不维护第二份键清单。
export type ThemeDraft = Omit<
  ManagedThemeSettings,
  | "hiddenNodes"
  | "costIgnoredNodes"
> & {
  hiddenNodesText: string;
  costIgnoredText: string;
};

// 服务端设置 → 表单草稿。reseed effect 和重置按钮都经 seedDrafts 走这里。
export function draftFromSettings(settings: ResolvedThemeSettings): ThemeDraft {
  const {
    hiddenNodes,
    costIgnoredNodes,
    ...rest
  } = pickManagedThemeSettings(settings);
  return {
    ...rest,
    hiddenNodesText: hiddenNodes.join("\n"),
    costIgnoredText: costIgnoredNodes.join("\n"),
  };
}

export type BooleanDraftKey = {
  [K in keyof ThemeDraft]: ThemeDraft[K] extends boolean ? K : never;
}[keyof ThemeDraft];

export const EMPTY_ASSIGNED_CLIENTS: string[] = [];
export const EMPTY_ADMIN_CLIENTS: AdminClient[] = [];

/** 设置页草稿的单字段更新函数（各分区组件共用）。 */
export type PatchDraft = <K extends keyof ThemeDraft>(key: K, value: ThemeDraft[K]) => void;

/**
 * 草稿 → 设置（draftFromSettings 的反向）。草稿字段与设置同名，这里只做「编辑态 → 存储态」的
 * 换形与归一化；文本域(hiddenNodesText/costIgnoredText)解构出来换回存储字段，其余原样透传。
 */
export function draftToSettings(draft: ThemeDraft): ThemeSettings {
  const {
    hiddenNodesText,
    costIgnoredText,
    ...rest
  } = draft;
  return {
    ...rest,
    homepagePingBindings: pruneBindings(rest.homepagePingBindings),
    homepageMultiPingNodeTaskIds: normalizeHomepageMultiPingNodeTaskIds(
      rest.homepageMultiPingNodeTaskIds,
    ),
    homepageMultiPingNodeLabels: normalizeHomepageMultiPingNodeLabels(
      rest.homepageMultiPingNodeLabels,
    ),
    multiPingNodeRoutes: normalizeMultiPingNodeRoutes(rest.multiPingNodeRoutes),
    hiddenNodes: normalizeNodeIdentityList(hiddenNodesText),
    costIgnoredNodes: normalizeCostIgnoredNodes(costIgnoredText),
    costPremiums: normalizeCostPremiums(rest.costPremiums),
    costRateApiUrl: normalizeCostRateApiUrl(rest.costRateApiUrl),
    backgroundImage: normalizeBackgroundUrl(rest.backgroundImage),
    backgroundImageMobile: normalizeBackgroundUrl(rest.backgroundImageMobile),
    backgroundAlignment: normalizeBackgroundAlignment(rest.backgroundAlignment),
  };
}
