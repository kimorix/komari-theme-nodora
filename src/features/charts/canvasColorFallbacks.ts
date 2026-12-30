/**
 * Canvas 取不到 CSS 变量（首帧/样式未就绪）时的回退色，必须与 tokens.css 同值，否则首帧格子会闪色。
 * 深色里用 color-mix 随“深色深度”变化的变量取 depth=0 的基色。
 * 单测 canvasColorFallbacks.test.ts 逐个对照 tokens.css，改 token 时一起改这里（审查 #11）。
 */
export const CANVAS_COLOR_FALLBACKS = {
  light: {
    "--progress-bg": "#e7ecf1",
    "--progress-cpu": "#8973d8",
    "--progress-memory": "#5f8be4",
    "--progress-disk": "#36aaa5",
    "--progress-network": "#10b981",
    "--progress-load": "#ec4899",
    "--progress-swap": "#b06fc4",
    "--traffic-up": "#0e9c82",
    "--traffic-down": "#325ece",
    "--speed-idle": "#3aa76a",
    "--speed-low": "#d9992b",
    "--speed-high": "#e07a35",
    "--speed-max": "#d6463d",
    "--status-success": "#17a081",
    "--status-warning": "#ed9b37",
    "--status-error": "#c93a46",
    "--status-info": "#527deb",
    "--status-online": "#00715b",
    "--status-offline": "#c93a46",
    "--text-tertiary": "#58697b",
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
