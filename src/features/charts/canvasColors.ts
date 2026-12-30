import { clamp01 } from "@/utils/numbers";
import { CANVAS_COLOR_FALLBACKS } from "./canvasColorFallbacks";

// 缓存 CSS 变量与最终 Canvas 合法色值，避免每张卡片每个柱子重绘都触发正则与 Canvas C++ 绑定校验。
const cssColorCache = new Map<string, string>();
const resolvedCanvasColorCache = new Map<string, string>();
let cssColorCacheKey: string | null = null;
let colorValidationContext: CanvasRenderingContext2D | null | undefined;

function extractCssVarName(color: string): string | null {
  return color.match(/^var\((--[^),\s]+)/)?.[1] ?? null;
}

function fallbackCanvasColor(varName: string | null): string {
  if (!varName) {
    return "#000000";
  }
  const appearance = document.documentElement.dataset.appearance === "dark" ? "dark" : "light";
  return CANVAS_COLOR_FALLBACKS[appearance][
    varName as keyof (typeof CANVAS_COLOR_FALLBACKS)["light"]
  ] ?? "#000000";
}

// 自定义配色、进出桌面详情页（两套配色）都不改变 appearance，需要显式失效。
export function clearCssColorCache() {
  cssColorCache.clear();
  resolvedCanvasColorCache.clear();
  cssColorCacheKey = null;
}

/** 明暗切换后变量值全变，缓存整体作废。 */
function syncCacheWithAppearance() {
  const appearance =
    typeof document === "undefined" ? "" : (document.documentElement.dataset.appearance ?? "");
  if (appearance !== cssColorCacheKey) {
    clearCssColorCache();
    cssColorCacheKey = appearance;
  }
}

function resolveCssColor(color: string): string {
  const varName = extractCssVarName(color);
  if (!varName) {
    return color;
  }

  const cached = cssColorCache.get(varName);
  if (cached !== undefined) {
    return cached || color;
  }

  const resolved = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  // 首帧空值不缓存，样式就绪后可重新解析。
  if (resolved) {
    cssColorCache.set(varName, resolved);
  }
  return resolved || color;
}

// canvas 的颜色解析器不认 color-mix()/calc()(如深色 --progress-bg 随 --dark-depth 混色),
// 借 DOM 的 color 属性让 CSS 引擎算成 rgb。键含替换后的变量值,深度/配色一变即天然失效。
let cssEngineProbe: HTMLElement | null = null;
const cssEngineColorCache = new Map<string, string | null>();

function resolveWithCssEngine(value: string): string | null {
  if (typeof document === "undefined") {
    return null;
  }
  const cached = cssEngineColorCache.get(value);
  if (cached !== undefined) {
    return cached;
  }
  if (!cssEngineProbe) {
    cssEngineProbe = document.createElement("span");
    cssEngineProbe.style.display = "none";
    document.documentElement.appendChild(cssEngineProbe);
  }
  cssEngineProbe.style.color = "";
  cssEngineProbe.style.color = value;
  const resolved = cssEngineProbe.style.color
    ? getComputedStyle(cssEngineProbe).color.trim() || null
    : null;
  cssEngineColorCache.set(value, resolved);
  return resolved;
}

function canUseCanvasColor(color: string): boolean {
  if (typeof document === "undefined") {
    return true;
  }
  try {
    if (colorValidationContext === undefined) {
      colorValidationContext = document.createElement("canvas").getContext("2d");
    }
    const ctx = colorValidationContext;
    if (!ctx) {
      return true;
    }

    ctx.fillStyle = "#000001";
    ctx.fillStyle = color;
    if (ctx.fillStyle !== "#000001") {
      return true;
    }

    ctx.fillStyle = "#000002";
    ctx.fillStyle = color;
    return ctx.fillStyle !== "#000002";
  } catch {
    return false;
  }
}

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

function parseHexColor(color: string): RgbColor | null {
  const digits = /^#([\da-f]{3}|[\da-f]{6})$/i.exec(color.trim())?.[1];
  if (!digits) {
    return null;
  }
  const full = digits.length === 3 ? digits.replace(/./g, "$&$&") : digits;
  const value = parseInt(full, 16);
  return { r: (value >> 16) & 255, g: (value >> 8) & 255, b: value & 255 };
}

// Canvas 兼容旧 WebKit：用通道插值代替 color-mix()。
export function mixSrgbTowardWhite(baseColor: string, baseWeight: number): string {
  const rgb = parseHexColor(baseColor);
  if (!rgb) {
    return baseColor;
  }
  const w = clamp01(baseWeight);
  const channel = (value: number) => Math.round(value * w + 255 * (1 - w));
  return `rgb(${channel(rgb.r)}, ${channel(rgb.g)}, ${channel(rgb.b)})`;
}

/** 标准 HSL → RGB（h 为角度，s/l 为百分数）。 */
function hslToRgb(h: number, s: number, l: number): RgbColor {
  const lightness = clamp01(l / 100);
  const amplitude = clamp01(s / 100) * Math.min(lightness, 1 - lightness);
  const hue = ((h % 360) + 360) % 360;
  const channel = (offset: number) => {
    const k = (offset + hue / 30) % 12;
    return Math.round((lightness - amplitude * Math.max(-1, Math.min(k - 3, 9 - k, 1))) * 255);
  };
  return { r: channel(0), g: channel(8), b: channel(4) };
}

/** `hsl(210 50% 40%)` / `hsla(...)` → `rgb(...)`；不是 HSL 或数值不全时返回 null。 */
function convertHslColor(value: string): string | null {
  const body = /^hsla?\(([^)]+)\)$/i.exec(value)?.[1];
  const parts = (body ?? "")
    .replace(/\//g, " ")
    .split(/[\s,]+/)
    .filter(Boolean)
    .map((part) => parseFloat(part));
  if (parts.length < 3 || !parts.slice(0, 3).every((part) => Number.isFinite(part))) {
    return null;
  }
  const { r, g, b } = hslToRgb(parts[0], parts[1], parts[2]);
  return `rgb(${r}, ${g}, ${b})`;
}

/** 把 CSS 颜色值换算成 canvas 认得的写法；无法使用时返回 null。 */
function toCanvasColor(raw: string): string | null {
  if (!raw || /^var\(/i.test(raw)) {
    return null;
  }
  const value = /color-mix\(|calc\(/i.test(raw) ? resolveWithCssEngine(raw) : raw;
  if (!value) {
    return null;
  }
  const converted = convertHslColor(value);
  if (converted) {
    return converted;
  }
  return canUseCanvasColor(value) ? value : null;
}

// 统一解析并校验 Canvas 颜色，不支持时回退到主题色。
export function safeCanvasColor(color: string): string {
  syncCacheWithAppearance();
  const hit = resolvedCanvasColorCache.get(color);
  if (hit !== undefined) {
    return hit;
  }

  const varName = extractCssVarName(color);
  const resolved = toCanvasColor(resolveCssColor(color).trim()) ?? fallbackCanvasColor(varName);
  // 首帧样式表未就绪时变量可能暂为空串，此时只用回退色、不写缓存，样式就绪后重新解析。
  if (!varName || cssColorCache.has(varName)) {
    resolvedCanvasColorCache.set(color, resolved);
  }
  return resolved;
}
