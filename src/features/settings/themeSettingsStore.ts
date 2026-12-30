import type { ThemeSettings } from "@/types/komari";
import { getPublic, saveThemeSettings } from "@/services/api";

export type StoredThemeSettings = ThemeSettings & Record<string, unknown>;

const SETTINGS_LOCK_NAME = "komaritheme:theme-settings";

let lastUpdate: Promise<unknown> = Promise.resolve();

/** 同一页面里的保存排队执行；浏览器支持 Web Locks（仅 HTTPS / localhost）时，同一浏览器的多个标签页也排队。 */
function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
  const run = () => (locks ? locks.request(SETTINGS_LOCK_NAME, task) as Promise<T> : task());
  const result = lastUpdate.then(run, run);
  lastUpdate = result.catch(() => undefined);
  return result;
}

/**
 * 修改主题设置的唯一入口。保存接口只能整份覆盖，所以必须在服务端最新值上改：
 * 用页面缓存合并会冲掉定时脚本写入的流量基线，以及其他页面、其他设备刚保存的设置。
 *
 * 前端做不到的部分：接口没有版本号或条件写入，“读最新值”与“整份写回”之间若有另一台设备
 * 或服务器脚本写入，仍会被本次覆盖。窗口只有一次请求往返；要彻底消除得由 Komari 后端支持
 * 按字段更新或带版本校验的保存。
 */
export function updateThemeSettings(
  theme: string,
  update: (latest: StoredThemeSettings) => StoredThemeSettings,
): Promise<StoredThemeSettings> {
  return runExclusive(async () => {
    const latest = await getPublic();
    if (latest.theme !== theme) {
      throw new Error("站点主题已切换，请刷新页面后重试。");
    }
    const settings = update({ ...latest.theme_settings });
    await saveThemeSettings(theme, settings);
    return settings;
  });
}
