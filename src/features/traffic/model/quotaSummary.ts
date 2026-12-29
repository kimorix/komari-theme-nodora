/**
 * 卡片“今日 · 剩余”合并行用的紧凑字节文案。
 * 卡片一行要塞下今日、剩余、已用/上限与重置提示，所以把 formatBytes 的 "221 GB" 压成 "221G"；
 * 数字部分原样保留（"35.0" 不去尾零），与确认过的草图一致，也让同一行的几个数精度读法一致。
 */
const BYTES_LABEL_RE = /^(\d+(?:\.\d+)?)\s*([KMGTPE]?)B$/;

/** "221 GB" → "221G"，"512 B" → "512B"；不认识的格式（如 "∞"、"—"）原样返回。 */
export function compactBytesLabel(label: string): string {
  const match = BYTES_LABEL_RE.exec(label.trim());
  if (!match) {
    return label;
  }
  const [, value, unit] = match;
  return `${value}${unit || "B"}`;
}

/**
 * 已用/上限的紧凑写法：同单位只在末尾写一次（"35.0/256G"），单位不同各写各的（"512M/256G"）；
 * 无上限只给已用量（"35.0G"），避免出现 "/∞" 这种读不出意义的尾巴。
 */
export function compactUsageLabel(usedLabel: string, limitLabel: string | null): string {
  const used = compactBytesLabel(usedLabel);
  if (limitLabel == null) {
    return used;
  }
  const limit = compactBytesLabel(limitLabel);
  const usedMatch = /^(\d+(?:\.\d+)?)([KMGTPEB])$/.exec(used);
  const limitMatch = /^(\d+(?:\.\d+)?)([KMGTPEB])$/.exec(limit);
  if (usedMatch && limitMatch && usedMatch[2] === limitMatch[2]) {
    return `${usedMatch[1]}/${limit}`;
  }
  return `${used}/${limit}`;
}
