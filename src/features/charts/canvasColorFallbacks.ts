/**
 * Canvas 取不到 CSS 变量（首帧/样式未就绪）时的回退色，必须与 tokens.css 同值，否则首帧格子会闪色。
 * 深色里用 color-mix 随“深色深度”变化的变量取 depth=0 的基色。
 * 单测 canvasColorFallbacks.test.ts 逐个对照 tokens.css，改 token 时一起改这里（审查 #11）。
 */
export const CANVAS_COLOR_FALLBACKS = {
  light: {
    "--progress-bg": "#e2ecee",
    "--progress-cpu": "#7a4dff",
    "--progress-memory": "#2f7dff",
    "--progress-disk": "#00a5c8",
    "--progress-network": "#00875f",
    "--progress-load": "#ec4899",
    "--progress-swap": "#c043d8",
    "--traffic-up": "#009e79",
    "--traffic-down": "#2f6bff",
    "--speed-idle": "#12a86b",
    "--speed-low": "#e09a00",
    "--speed-high": "#f0702a",
    "--speed-max": "#e5383b",
    "--status-success": "#00a878",
    "--status-warning": "#f59300",
    "--status-error": "#cf1f40",
    "--status-info": "#2f6bff",
    "--status-online": "#00875f",
    "--status-offline": "#cf1f40",
    "--text-tertiary": "#4f6775",
  },
  // 与 tokens.css 深色 token 保持同值(color-mix 变量取 depth=0 的基色),只在首帧/样式
  // 未就绪时命中,避免回退色与 DOM 侧漂移。
  dark: {
    "--progress-bg": "#2e3843",
    "--progress-cpu": "#ab98f6",
    "--progress-memory": "#81aaf1",
    "--progress-disk": "#72c9c1",
    "--progress-network": "#57ab5a",
    "--progress-load": "#e275ad",
    "--progress-swap": "#c892e0",
    "--traffic-up": "#66ddc9",
    "--traffic-down": "#89b5ff",
    "--speed-idle": "#57ab5a",
    "--speed-low": "#daaa3f",
    "--speed-high": "#e0823d",
    "--speed-max": "#f47067",
    "--status-success": "#48d4b4",
    "--status-warning": "#f4b45a",
    "--status-error": "#ff8483",
    "--status-info": "#81aaff",
    "--status-online": "#67debd",
    "--status-offline": "#ff8483",
    "--text-tertiary": "#95a4b6",
  },
} as const;
