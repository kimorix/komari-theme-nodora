import {
  updateThemeSettings,
  type StoredThemeSettings,
} from "@/features/settings/themeSettingsStore";
import {
  mergeHomeOptionOrder,
  normalizeHomeGroupOrder,
  normalizeHomeRegionOrder,
  sortHomeGroupOptions,
} from "@/features/nodes/model/homeNodes";

type HomeFilterOrderField = "homeGroupOrder" | "homeRegionOrder";

export interface HomeFilterOrderChange {
  field: HomeFilterOrderField;
  visibleOrder: readonly string[];
  availableOrder: readonly string[];
}

export function buildHomeFilterOrderSettings(
  settings: StoredThemeSettings | null | undefined,
  { field, visibleOrder, availableOrder }: HomeFilterOrderChange,
): StoredThemeSettings {
  const normalize = field === "homeGroupOrder"
    ? normalizeHomeGroupOrder
    : normalizeHomeRegionOrder;
  const stored = normalize(settings?.[field]);
  // 首次在某个分组内排序时，也保留其他分组的地区在全站顺序里的位置。
  const available = sortHomeGroupOptions(normalize(availableOrder), stored);
  const completeOrder = mergeHomeOptionOrder(stored, available);
  return {
    ...settings,
    [field]: mergeHomeOptionOrder(completeOrder, normalize(visibleOrder)),
  };
}

export async function persistHomeFilterOrder(
  theme: string,
  change: HomeFilterOrderChange,
): Promise<string[]> {
  const settings = await updateThemeSettings(theme, (latest) =>
    buildHomeFilterOrderSettings(latest, change),
  );
  return settings[change.field] ?? [];
}
