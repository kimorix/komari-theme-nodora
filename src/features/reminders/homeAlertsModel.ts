import { formatBytes } from "@/utils/format";
import {
  formatRenewalReminderExpiry,
  getRenewalReminders,
  getVisibleRenewalReminders,
  type RenewalReminderPreferences,
  type RenewalReminderSource,
} from "./renewalModel";
import { resolveTrafficUsage } from "@/features/traffic/model/traffic";
import type { NodeTrafficTotals } from "@/types/komari";

/** 流量用到这个比例就提醒（到 100% 记为“已超额”）。 */
const TRAFFIC_ALERT_FRACTION = 0.9;

export type HomeAlertKind = "offline" | "traffic" | "expiry";

export interface HomeAlertItem {
  /** 同一节点同一类事项唯一。 */
  key: string;
  kind: HomeAlertKind;
  uuid: string;
  name: string;
  /** 一句话说明，如“已用 92%”“3 天后到期”。 */
  detail: string;
  tone: "critical" | "warning";
  /** 到期提醒所属的续费周期，稍后或不再提醒时用。 */
  cycleKey?: string;
}

export interface HomeAlertNode extends NodeTrafficTotals {
  name: string;
  online: boolean | null;
  trafficLimit: number;
  trafficLimitType: string | null | undefined;
}

interface HomeAlertInput {
  nodes: readonly HomeAlertNode[];
  /** 到期提醒的来源；费用不对访客公开时传空数组。 */
  renewalNodes: RenewalReminderSource[];
  renewalPreferences: RenewalReminderPreferences;
  now: number;
}

const KIND_ORDER: Record<HomeAlertKind, number> = { offline: 0, traffic: 1, expiry: 2 };

const TONE_ORDER: Record<HomeAlertItem["tone"], number> = { critical: 0, warning: 1 };

function offlineAlert(node: HomeAlertNode): HomeAlertItem | null {
  if (node.online !== false) {
    return null;
  }
  return {
    key: `offline:${node.uuid}`,
    kind: "offline",
    uuid: node.uuid,
    name: node.name,
    detail: "离线",
    tone: "critical",
  };
}

function trafficAlert(node: HomeAlertNode): HomeAlertItem | null {
  const usage = resolveTrafficUsage(
    node.trafficLimitType,
    node.trafficUp,
    node.trafficDown,
    node.trafficLimit,
  );
  if (usage.unlimited || usage.used / usage.limit < TRAFFIC_ALERT_FRACTION) {
    return null;
  }
  const over = usage.used >= usage.limit;
  const percent = Math.floor((usage.used / usage.limit) * 100);
  return {
    key: `traffic:${node.uuid}`,
    kind: "traffic",
    uuid: node.uuid,
    name: node.name,
    detail: over
      ? `流量已超额 · ${formatBytes(usage.used)} / ${formatBytes(usage.limit)}`
      : `流量已用 ${percent}% · 剩 ${formatBytes(usage.remaining)}`,
    tone: over ? "critical" : "warning",
  };
}

function expiryAlerts({ renewalNodes, renewalPreferences, now }: HomeAlertInput): HomeAlertItem[] {
  const reminders = getVisibleRenewalReminders(
    getRenewalReminders(renewalNodes, now, { requireOnlineForExpired: true }),
    renewalPreferences,
    now,
  );
  // 已开自动续费、且离到期还有 3 天以上的不打扰（3 天内或已过期仍提醒）。
  return reminders
    .filter((reminder) => reminder.tone !== "success")
    .map((reminder) => ({
      key: `expiry:${reminder.cycleKey}`,
      kind: "expiry",
      uuid: reminder.uuid,
      name: reminder.name,
      detail: formatRenewalReminderExpiry(reminder.daysRemaining),
      tone: reminder.tone === "critical" ? "critical" : "warning",
      cycleKey: reminder.cycleKey,
    }));
}

/**
 * 首页提醒汇总：离线、流量即将用尽/超额、即将到期（沿用续费提醒的“稍后/本周期不再提醒”）。
 * 排序：严重在前，同级按 离线 → 流量 → 到期，再按名称。
 */
export function buildHomeAlerts(input: HomeAlertInput): HomeAlertItem[] {
  const nodeAlerts = input.nodes
    .flatMap((node) => [offlineAlert(node), trafficAlert(node)])
    .filter((item): item is HomeAlertItem => item != null);
  return [...nodeAlerts, ...expiryAlerts(input)].sort(
    (a, b) =>
      TONE_ORDER[a.tone] - TONE_ORDER[b.tone] ||
      KIND_ORDER[a.kind] - KIND_ORDER[b.kind] ||
      a.name.localeCompare(b.name, "zh-CN"),
  );
}
