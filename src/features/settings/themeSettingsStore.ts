import type { ThemeSettings } from "@/types/komari";
import { getPublic, saveThemeSettings } from "@/services/api";

export type StoredThemeSettings = ThemeSettings & Record<string, unknown>;

/**
 * 修改主题设置的唯一入口。保存接口只能整份覆盖，所以必须在服务端最新值上改：
 * 用页面缓存合并会冲掉定时脚本写入的流量基线，以及其他页面、其他设备刚保存的设置。
 */
export async function updateThemeSettings(
  theme: string,
  update: (latest: StoredThemeSettings) => StoredThemeSettings,
): Promise<StoredThemeSettings> {
  const latest = await getPublic();
  if (latest.theme !== theme) {
    throw new Error("站点主题已切换，请刷新页面后重试。");
  }
  const settings = update({ ...latest.theme_settings });
  await saveThemeSettings(theme, settings);
  return settings;
}
