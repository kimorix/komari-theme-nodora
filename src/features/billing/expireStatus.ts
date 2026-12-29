import { getExpireDaysRemaining, LONG_TERM_EXPIRE_DAYS } from "@/utils/format";

// 到期提示是文字（卡片标题旁、页脚“到期 N 天”），用状态墨色（DESIGN.md §2）：
// 原来按天数插值的 HSL 黄绿在浅色底上只有 1.6–2.9:1。
// 档位：已到期或 ≤7 天严重；≤30 天提醒；更远用次要正文色；长期（100 年+）视为正常。
const EXPIRE_CRIT_DAYS = 7;
const EXPIRE_WARN_DAYS = 30;

export function getExpireTextColor(iso: string | null | undefined, now = Date.now()): string {
  const daysRemaining = getExpireDaysRemaining(iso, now);
  if (daysRemaining == null) {
    return "var(--text-tertiary)";
  }
  if (daysRemaining > LONG_TERM_EXPIRE_DAYS) {
    return "var(--ink-ok)";
  }
  if (daysRemaining <= EXPIRE_CRIT_DAYS) {
    return "var(--ink-crit)";
  }
  if (daysRemaining <= EXPIRE_WARN_DAYS) {
    return "var(--ink-warn)";
  }
  return "var(--text-secondary)";
}
