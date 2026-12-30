import { GIB, TIB } from "./mockNodes";

// 各模拟节点的指标基准值：CPU、负载、交换、硬盘、延迟、上下行速率与累计、是否在线。
export const statusProfiles = [
  [18, 2.1, 0.7, 34, 11, 18_000_000, 72_000_000, 820 * GIB, 1.1 * TIB, true],
  [46, 9.2, 2.6, 57, 38, 32_000_000, 98_000_000, 1.8 * TIB, 2.2 * TIB, true],
  [91, 27.4, 8.8, 83, 161, 8_000_000, 24_000_000, 3.6 * TIB, 2.9 * TIB, true],
  [63, 11.8, 3.4, 66, 78, 21_000_000, 54_000_000, 1.4 * TIB, 1.7 * TIB, true],
  [31, 3.4, 1.2, 42, 24, 28_000_000, 86_000_000, 740 * GIB, 1.3 * TIB, true],
  [22, 0.6, 0.4, 28, 9, 6_000_000, 14_000_000, 210 * GIB, 460 * GIB, true],
  [0, 0, 0, 38, 232, 0, 0, 1.1 * TIB, 880 * GIB, false],
  [0.4, 0.02, 0, 26, 188, 200, 9_820, 25.1 * GIB, 40.8 * GIB, true],
] as const;

// 离线节点 Sydney Backup 的最后上报时间:页面加载前 3 小时 12 分,用来展示离线时长徽标。
export const OFFLINE_LAST_SEEN_AT = Date.now() - (3 * 60 + 12) * 60_000;

export function isProfileOnline(index: number) {
  return statusProfiles[index]?.[9] !== false;
}
