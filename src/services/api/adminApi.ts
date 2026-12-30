import { z } from "zod";
import {
  apiGet,
  ApiRequestError,
  DEFAULT_API_TIMEOUT_MS,
  JSON_CONTENT_TYPE,
  type ApiCallOptions,
} from "@/services/http/apiClient";
import { fetchWithTimeout } from "@/utils/abort";

const AdminPluginListSchema = z.array(
  z.object({
    short: z.string(),
    enabled: z.boolean(),
    running: z.boolean(),
  }),
);
const AdminPluginConfigurationSchema = z.object({
  data: z.record(z.string(), z.unknown()),
});

/** Read the private admin-path plugin setting only for an authenticated admin. */
export async function getAdminEntryPath(options?: ApiCallOptions): Promise<string> {
  const plugins = await apiGet(
    "/api/admin/plugin/list",
    AdminPluginListSchema,
    options,
  );
  if (!plugins.some((plugin) =>
    plugin.short === "admin-path" && plugin.enabled && plugin.running
  )) {
    return "/admin";
  }

  const configuration = await apiGet(
    "/api/admin/plugin/configuration?short=admin-path",
    AdminPluginConfigurationSchema,
    options,
  );
  const value = configuration.data.adminPath;
  if (typeof value !== "string") {
    return "/admin";
  }
  const path = value.trim().replace(/\/+$/, "");
  return path.length <= 128 &&
    /^\/[a-zA-Z0-9_-]+(?:\/[a-zA-Z0-9_-]+)*$/.test(path)
    ? path
    : "/admin";
}

// 主题设置管理接口路径：请求 URL、报错文案、ApiRequestError 的 path 三处共用。
const ADMIN_THEME_SETTINGS_PATH = "/api/admin/theme/settings";

async function assertThemeSettingsSaved(resp: Response): Promise<void> {
  if (resp.ok) {
    return;
  }
  let message = `Request ${ADMIN_THEME_SETTINGS_PATH} failed: ${resp.status}`;
  try {
    const json = (await resp.json()) as { message?: string };
    if (json?.message) {
      message = json.message;
    }
  } catch {
    // body 不是 JSON 时保留兜底错误信息。
  }
  throw new ApiRequestError(message, resp.status, ADMIN_THEME_SETTINGS_PATH);
}

export async function saveThemeSettings(
  theme: string,
  settings: Record<string, unknown>,
): Promise<void> {
  await fetchWithTimeout(
    `${ADMIN_THEME_SETTINGS_PATH}?theme=${encodeURIComponent(theme)}`,
    {
      method: "POST",
      credentials: "include",
      headers: {
        Accept: JSON_CONTENT_TYPE,
        "Content-Type": JSON_CONTENT_TYPE,
        // 自定义头让请求变成非简单请求、触发 CORS 预检,跨站表单无法伪造;
        // 同源请求不走 CORS 预检,Komari 后端忽略该头,不影响正常保存。
        "X-Requested-With": "XMLHttpRequest",
      },
      body: JSON.stringify(settings),
    },
    DEFAULT_API_TIMEOUT_MS,
    assertThemeSettingsSaved,
  );
}
