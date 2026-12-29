import { beforeEach, describe, expect, it, vi } from "vitest";
import { getPublic, saveThemeSettings } from "@/services/api";
import { updateThemeSettings } from "@/services/themeSettingsStore";
import { PublicConfigSchema } from "@/types/komari";

vi.mock("@/services/api", () => ({
  getPublic: vi.fn(),
  saveThemeSettings: vi.fn(),
}));

describe("updateThemeSettings", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("在服务端最新值上修改，不冲掉定时脚本刚写入的流量基线", async () => {
    const trafficBaselines = { "node-a": { up: 10, down: 20, at: "2026-12-01" } };
    vi.mocked(getPublic).mockResolvedValue(
      PublicConfigSchema.parse({
        theme: "Nodora",
        theme_settings: { trafficBaselines, surfaceOpacity: 60 },
      }),
    );
    await updateThemeSettings("Nodora", (latest) => ({ ...latest, surfaceOpacity: 85 }));
    expect(saveThemeSettings).toHaveBeenCalledWith("Nodora", {
      trafficBaselines,
      surfaceOpacity: 85,
    });
  });

  it("站点已切换主题时拒绝写入", async () => {
    vi.mocked(getPublic).mockResolvedValue(PublicConfigSchema.parse({ theme: "OtherTheme" }));
    await expect(updateThemeSettings("Nodora", (latest) => latest)).rejects.toThrow("站点主题已切换");
    expect(saveThemeSettings).not.toHaveBeenCalled();
  });

  it("取不到最新配置时不写入", async () => {
    vi.mocked(getPublic).mockRejectedValue(new Error("offline"));
    await expect(updateThemeSettings("Nodora", (latest) => latest)).rejects.toThrow("offline");
    expect(saveThemeSettings).not.toHaveBeenCalled();
  });
});
