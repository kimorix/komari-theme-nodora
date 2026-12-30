import type { StoredThemeSettings } from "@/features/settings/themeSettingsStore";
import { isRecord } from "@/utils/guards";

// 指标色和暗色深度保存到 theme_settings，并通过 CSS 变量全局应用。

export type MetricColorKey =
  | "cpu"
  | "memory"
  | "disk"
  | "load"
  | "swap"
  | "speedIdle"
  | "speedLow"
  | "speedHigh"
  | "speedMax"
  | "trafficUp"
  | "trafficDown";

type MetricColorGroup = "metric" | "speed" | "traffic";

export const METRIC_COLOR_GROUPS: ReadonlyArray<{ id: MetricColorGroup; label: string }> = [
  { id: "metric", label: "卡片配色" },
  { id: "speed", label: "速率热力" },
  { id: "traffic", label: "流量方向" },
];

export const METRIC_COLOR_META: ReadonlyArray<{
  key: MetricColorKey;
  label: string;
  cssVar: string;
  group: MetricColorGroup;
}> = [
  { key: "cpu", label: "CPU", cssVar: "--progress-cpu", group: "metric" },
  { key: "memory", label: "内存", cssVar: "--progress-memory", group: "metric" },
  { key: "disk", label: "磁盘", cssVar: "--progress-disk", group: "metric" },
  { key: "load", label: "负载", cssVar: "--progress-load", group: "metric" },
  { key: "swap", label: "Swap", cssVar: "--progress-swap", group: "metric" },
  { key: "speedIdle", label: "超低速", cssVar: "--speed-idle", group: "speed" },
  { key: "speedLow", label: "低速", cssVar: "--speed-low", group: "speed" },
  { key: "speedHigh", label: "高速", cssVar: "--speed-high", group: "speed" },
  { key: "speedMax", label: "急速", cssVar: "--speed-max", group: "speed" },
  { key: "trafficUp", label: "上行", cssVar: "--traffic-up", group: "traffic" },
  { key: "trafficDown", label: "下行", cssVar: "--traffic-down", group: "traffic" },
];

export type MetricColors = Partial<Record<MetricColorKey, string>>;

const SETTINGS_KEY = "metricColors";
const DARK_DEPTH_SETTINGS_KEY = "darkDepth";
export const HEX_COLOR = /^#[0-9a-f]{6}$/;
export const DEFAULT_DARK_DEPTH = 0;

export interface PaletteDraft {
  monoMetrics?: boolean;
  colors: MetricColors;
  darkDepth: number;
}

export function toInputHex(value: string): string {
  let v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{3}$/.test(v)) {
    v = "#" + [...v.slice(1)].map((c) => c + c).join("");
  }
  return HEX_COLOR.test(v) ? v : "#888888";
}

/** 从后端 theme_settings 解析出已保存的指标配色（校验 hex 与已知 key）。 */
function readMetricColorsFromSettings(
  settings: Record<string, unknown> | undefined,
): MetricColors {
  const raw = settings?.[SETTINGS_KEY];
  if (!isRecord(raw)) {
    return {};
  }
  const out: MetricColors = {};
  for (const { key } of METRIC_COLOR_META) {
    const v = raw[key];
    if (typeof v === "string" && HEX_COLOR.test(v.toLowerCase())) {
      out[key] = v.toLowerCase();
    }
  }
  return out;
}

export function normalizeDarkDepth(value: unknown): number {
  const parsed = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(parsed)) {
    return DEFAULT_DARK_DEPTH;
  }
  return Math.min(100, Math.max(0, Math.round(parsed)));
}

/** 缺省值 0 就是原有 Dark Dimmed 灰黑；只接受 0–100 的受限黑色深度。 */
export function readDarkDepthFromSettings(
  settings: Record<string, unknown> | undefined,
): number {
  return normalizeDarkDepth(settings?.[DARK_DEPTH_SETTINGS_KEY]);
}

export function readPaletteDraft(settings: Record<string, unknown> | undefined): PaletteDraft {
  return {
    colors: readMetricColorsFromSettings(settings),
    monoMetrics: settings?.monoMetrics === true,
    darkDepth: readDarkDepthFromSettings(settings),
  };
}

/** 把配色写进整份设置；默认值不落库，直接删键。 */
export function withPalette(settings: StoredThemeSettings, palette: PaletteDraft): StoredThemeSettings {
  const next: StoredThemeSettings = { ...settings };
  if (palette.monoMetrics != null) {
    next.monoMetrics = palette.monoMetrics;
  }
  if (Object.keys(palette.colors).length > 0) {
    next[SETTINGS_KEY] = palette.colors;
  } else {
    delete next[SETTINGS_KEY];
  }
  if (palette.darkDepth !== DEFAULT_DARK_DEPTH) {
    next[DARK_DEPTH_SETTINGS_KEY] = palette.darkDepth;
  } else {
    delete next[DARK_DEPTH_SETTINGS_KEY];
  }
  return next;
}
