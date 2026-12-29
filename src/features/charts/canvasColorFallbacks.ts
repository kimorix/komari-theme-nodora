/**
 * Canvas 取不到 CSS 变量（首帧/样式未就绪）时的回退色，必须与 tokens.css 同值，否则首帧格子会闪色。
 * 深色里用 color-mix 随“深色深度”变化的变量取 depth=0 的基色。
 * 单测 canvasColorFallbacks.test.ts 逐个对照 tokens.css，改 token 时一起改这里（审查 #11）。
 */
export const CANVAS_COLOR_FALLBACKS = {
  light: {
    "--progress-bg": "#e6e9ef",
    "--progress-cpu": "#8a76e7",
    "--progress-memory": "#dc618c",
    "--progress-disk": "#dc9938",
    "--progress-network": "#10b981",
    "--progress-load": "#ec4899",
    "--progress-swap": "#6366f1",
    "--traffic-up": "#0b8a7e",
    "--traffic-down": "#2563eb",
    "--speed-idle": "#3aa76a",
    "--speed-low": "#d9992b",
    "--speed-high": "#e07a35",
    "--speed-max": "#d6463d",
    "--status-success": "#2f9e65",
    "--status-warning": "#e9a23b",
    "--status-error": "#dc2626",
    "--status-info": "#3b82f6",
    "--status-online": "#1e7a4d",
    "--status-offline": "#dc2626",
    "--text-tertiary": "#606d80",
  },
  // 与 tokens.css 深色 token 保持同值(color-mix 变量取 depth=0 的基色),只在首帧/样式
  // 未就绪时命中,避免回退色与 DOM 侧漂移。
  dark: {
    "--progress-bg": "#2d3744",
    "--progress-cpu": "#b19afa",
    "--progress-memory": "#fa86b1",
    "--progress-disk": "#ffc05e",
    "--progress-network": "#57ab5a",
    "--progress-load": "#e275ad",
    "--progress-swap": "#986ee2",
    "--traffic-up": "#34cec0",
    "--traffic-down": "#75b5ff",
    "--speed-idle": "#57ab5a",
    "--speed-low": "#daaa3f",
    "--speed-high": "#e0823d",
    "--speed-max": "#f47067",
    "--status-success": "#57ab5a",
    "--status-warning": "#daaa3f",
    "--status-error": "#f47067",
    "--status-info": "#539bf5",
    "--status-online": "#57ab5a",
    "--status-offline": "#f47067",
    "--text-tertiary": "#9999a4",
  },
} as const;
