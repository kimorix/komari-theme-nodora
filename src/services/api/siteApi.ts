import { apiGet, type ApiCallOptions } from "@/services/http/apiClient";
import { MeSchema, PublicConfigSchema, type Me, type PublicConfig } from "@/types/komari";

// 登录态与站点配置。

export async function getMe(options?: ApiCallOptions): Promise<Me> {
  // 必须 cast:zod `.loose()` schema 经 apiGet 推断出的是 input 类型(默认字段
  // 变可选),这里要重新收窄回来。
  return (await apiGet("/api/me", MeSchema, options)) as Me;
}

export async function getPublic(options?: ApiCallOptions): Promise<PublicConfig> {
  return (await apiGet("/api/public", PublicConfigSchema, options)) as PublicConfig;
}
