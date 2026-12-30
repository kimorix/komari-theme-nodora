import type { NodeInfo } from "@/types/komari";
import { getExpireDaysRemaining, resolveExpireTimestamp } from "@/utils/format";
import { DAY_MS } from "@/utils/time";
import { isRecord } from "@/utils/guards";

export const RENEWAL_WARNING_DAYS = 7;
export const RENEWAL_SNOOZE_DAYS = 1;
export const RENEWAL_SNOOZE_MS = RENEWAL_SNOOZE_DAYS * DAY_MS;

export type RenewalReminderSource = Pick<
  NodeInfo,
  | "uuid"
  | "name"
  | "weight"
  | "price"
  | "currency"
  | "billing_cycle"
  | "auto_renewal"
  | "expired_at"
> & {
  online?: boolean | null;
};

interface RenewalReminderItem {
  uuid: string;
  name: string;
  cycleKey: string;
  expiresAt: number;
  daysRemaining: number;
  autoRenewal: boolean;
  tone: "critical" | "warning" | "success";
}

export interface RenewalReminderPreferences {
  dismissedCycles: string[];
  snoozedUntil: Record<string, number>;
}

interface RenewalReminderOptions {
  requireOnlineForExpired?: boolean;
}

export const EMPTY_RENEWAL_REMINDER_PREFERENCES: RenewalReminderPreferences = {
  dismissedCycles: [],
  snoozedUntil: {},
};

/** 3 天内到期（含已过期）为紧急；其余按是否开了自动续费区分。 */
const CRITICAL_RENEWAL_DAYS = 3;

function renewalTone(daysRemaining: number, autoRenewal: boolean): RenewalReminderItem["tone"] {
  if (daysRemaining <= CRITICAL_RENEWAL_DAYS) {
    return "critical";
  }
  return autoRenewal ? "success" : "warning";
}

function toRenewalReminder(
  node: RenewalReminderSource,
  now: number,
  options: RenewalReminderOptions,
): RenewalReminderItem | null {
  const expiresAt = resolveExpireTimestamp(node.expired_at);
  // 与节点卡、列表和资产页共用同一套向下取整口径，避免同屏出现 2 天/3 天。
  const daysRemaining = expiresAt == null ? null : getExpireDaysRemaining(expiresAt, now);
  if (expiresAt == null || daysRemaining == null || daysRemaining > RENEWAL_WARNING_DAYS) {
    return null;
  }
  // 首页可要求过期节点必须明确在线：状态尚未返回（null/undefined）时先不展示，
  // 避免刷新时红点短暂出现；资产风险视图不启用此门槛，继续展示真实到期数据。
  if (daysRemaining < 0 && options.requireOnlineForExpired && node.online !== true) {
    return null;
  }
  return {
    uuid: node.uuid,
    name: node.name?.trim() || node.uuid,
    cycleKey: `${node.uuid}:${expiresAt}`,
    expiresAt,
    daysRemaining,
    autoRenewal: node.auto_renewal,
    tone: renewalTone(daysRemaining, Boolean(node.auto_renewal)),
  };
}

export function getRenewalReminders(
  nodes: RenewalReminderSource[],
  now = Date.now(),
  options: RenewalReminderOptions = {},
): RenewalReminderItem[] {
  const reminders = nodes
    .map((node) => toRenewalReminder(node, now, options))
    .filter((item): item is RenewalReminderItem => item != null);

  return reminders.sort(
    (a, b) => a.daysRemaining - b.daysRemaining || a.name.localeCompare(b.name, "zh-CN"),
  );
}

export function formatRenewalReminderExpiry(daysRemaining: number) {
  if (daysRemaining < 0) {
    return `已过期 ${Math.abs(daysRemaining)} 天`;
  }
  if (daysRemaining === 0) {
    return "今日到期";
  }
  return `${daysRemaining} 天后到期`;
}

/** 周期键 `${uuid}:${expiresAt}` 里带的到期时间戳；解析不出时返回 null（不误删未知格式）。 */
function cycleExpiresAt(cycleKey: string): number | null {
  const separator = cycleKey.lastIndexOf(":");
  if (separator <= 0) {
    return null;
  }
  const value = Number(cycleKey.slice(separator + 1));
  return Number.isFinite(value) ? value : null;
}

/** 该周期是否已过期：到期时间戳在 now 之前（周期已结束，键再也不会命中当前提醒）。 */
function isExpiredCycleKey(cycleKey: string, now: number): boolean {
  const expiresAt = cycleExpiresAt(cycleKey);
  return expiresAt != null && expiresAt < now;
}

/**
 * 淘汰过期周期：只保留当前与未来周期；snoozedUntil 里已过期的静默时段也一并清掉
 * （过期静默本就不再生效）。解析不出的旧键保留，不误删。
 */
export function pruneRenewalReminderPreferences(
  preferences: RenewalReminderPreferences,
  now = Date.now(),
): RenewalReminderPreferences {
  return {
    dismissedCycles: preferences.dismissedCycles.filter((key) => !isExpiredCycleKey(key, now)),
    snoozedUntil: Object.fromEntries(
      Object.entries(preferences.snoozedUntil).filter(
        ([key, until]) => !isExpiredCycleKey(key, now) && until > now,
      ),
    ),
  };
}

export function getVisibleRenewalReminders(
  reminders: RenewalReminderItem[],
  preferences: RenewalReminderPreferences,
  now = Date.now(),
) {
  const dismissed = new Set(preferences.dismissedCycles);
  return reminders.filter(
    (item) =>
      !dismissed.has(item.cycleKey) &&
      !(Number(preferences.snoozedUntil[item.cycleKey]) > now),
  );
}

// 本地存储键统一用 "komaritheme:" 前缀。
export const RENEWAL_REMINDER_STORAGE_KEY = "komaritheme:renewal-reminders:v1";
/** 同一页面内偏好变化时派发（storage 事件只在其他标签页触发）。 */
export const RENEWAL_REMINDER_CHANGE_EVENT = "komaritheme:renewal-reminders-change";

export function readRenewalReminderPreferences(): RenewalReminderPreferences {
  if (typeof window === "undefined") {
    return EMPTY_RENEWAL_REMINDER_PREFERENCES;
  }
  try {
    const raw = window.localStorage.getItem(RENEWAL_REMINDER_STORAGE_KEY);
    const parsed = JSON.parse(raw || "null") as Partial<RenewalReminderPreferences> | null;
    return pruneRenewalReminderPreferences({
      dismissedCycles: Array.isArray(parsed?.dismissedCycles)
        ? parsed.dismissedCycles.filter((value): value is string => typeof value === "string")
        : [],
      snoozedUntil:
        isRecord(parsed?.snoozedUntil)
          ? Object.fromEntries(
              Object.entries(parsed.snoozedUntil)
                .filter(([key, value]) => key.length > 0 && Number.isFinite(Number(value)))
                .map(([key, value]) => [key, Number(value)]),
            )
          : {},
    });
  } catch {
    return EMPTY_RENEWAL_REMINDER_PREFERENCES;
  }
}

export function storeRenewalReminderPreferences(value: RenewalReminderPreferences) {
  try {
    window.localStorage.setItem(
      RENEWAL_REMINDER_STORAGE_KEY,
      JSON.stringify(pruneRenewalReminderPreferences(value)),
    );
  } catch {
    // 隐私模式或存储配额异常时仍允许本次页面内关闭，持久化失败不打断提醒交互。
  }
  try {
    window.dispatchEvent(new Event(RENEWAL_REMINDER_CHANGE_EVENT));
  } catch {
    // 派发失败只影响同页其他提醒入口的即时刷新。
  }
}

/** 这些周期过一天再提醒。 */
export function snoozeRenewalCycles(cycleKeys: readonly string[], now = Date.now()) {
  const preferences = readRenewalReminderPreferences();
  const until = now + RENEWAL_SNOOZE_MS;
  storeRenewalReminderPreferences({
    ...preferences,
    snoozedUntil: {
      ...preferences.snoozedUntil,
      ...Object.fromEntries(cycleKeys.map((key) => [key, until])),
    },
  });
}

/** 这些周期不再提醒；续费后到期日变了会重新提醒。 */
export function dismissRenewalCycles(cycleKeys: readonly string[]) {
  const preferences = readRenewalReminderPreferences();
  storeRenewalReminderPreferences({
    ...preferences,
    dismissedCycles: [...new Set([...preferences.dismissedCycles, ...cycleKeys])],
  });
}
