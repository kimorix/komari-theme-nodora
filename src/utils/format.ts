import { DAY_MS, EPOCH_MS_THRESHOLD, SECOND_MS } from "@/utils/time";

const UNITS = ["B", "KB", "MB", "GB", "TB", "PB"] as const;
/** 时分 formatter（与 Traffic 的旧 TIME_FORMATTER 同款，时:分）。 */
export const CLOCK_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});
/** 时分秒 formatter（与 InstanceDetails/InstanceHero 的旧 TIME_FORMATTER 同款）。 */
export const CLOCK_TIME_WITH_SECONDS_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});
/** 两位小数 formatter：billing 的价格与 cost 的人民币金额共用同一口径（zh-CN，两位小数）。 */
export const TWO_DECIMAL_NUMBER_FORMATTER = new Intl.NumberFormat("zh-CN", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const TRAFFIC_RATE_THRESHOLDS: Array<{ unit: Exclude<TrafficRateUnit, "bps">; divisor: number }> = [
  { unit: "Tbps", divisor: 1_000_000_000_000 },
  { unit: "Gbps", divisor: 1_000_000_000 },
  { unit: "Mbps", divisor: 1_000_000 },
  { unit: "Kbps", divisor: 1_000 },
];
export const LONG_TERM_EXPIRE_DAYS = 36500;

type ExpireTone = "ok" | "warn" | "critical" | "long" | "none";
type TrafficRateUnit = "bps" | "Kbps" | "Mbps" | "Gbps" | "Tbps";

interface TrafficRateDisplay {
  value: string;
  unit: TrafficRateUnit;
}

export function trimFixed(value: number, digits: number): string {
  if (!Number.isFinite(value)) {
    return "0";
  }
  return value
    .toFixed(digits)
    .replace(/\.0+$/, "")
    .replace(/(\.\d*?[1-9])0+$/, "$1");
}

export function joinDisplayParts(parts: Array<string | null | undefined>) {
  return parts
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part))
    .join(" · ");
}

export function formatBytes(n: number | undefined | null): string {
  if (!n || n < 0 || !Number.isFinite(n)) {
    return "0 B";
  }
  let idx = 0;
  let v = n;
  while (v >= 1024 && idx < UNITS.length - 1) {
    v /= 1024;
    idx += 1;
  }
  // 本档四舍五入后到了 1024(如 1048575 B → "1024 KB")时进位到下一档,显示 "1.00 MB"。
  if (idx < UNITS.length - 1 && Number(formatBytesAmount(v, idx)) >= 1024) {
    v /= 1024;
    idx += 1;
  }
  return `${formatBytesAmount(v, idx)} ${UNITS[idx]}`;
}

function formatBytesAmount(v: number, idx: number): string {
  if (idx === 0) {
    return String(Math.round(v));
  }
  if (v >= 100) {
    return v.toFixed(0);
  }
  return v.toFixed(v >= 10 ? 1 : 2);
}

/** 数字补零到两位，用于拼时钟/日期字符串。 */
export function pad2(value: number) {
  return String(value).padStart(2, "0");
}

/** 上下行流量方向串：`↑ 1.20 GB · ↓ 3.40 GB`。 */
export function formatTrafficDirs(trafficUp: number, trafficDown: number): string {
  return `↑ ${formatBytes(trafficUp)} · ↓ ${formatBytes(trafficDown)}`;
}

/** 只显示时分（本地时区），用于峰值时间、更新时间等场景。 */
export function formatClockTime(timeMs: number | null | undefined): string {
  if (timeMs == null || !Number.isFinite(timeMs)) {
    return "—";
  }
  return CLOCK_TIME_FORMATTER.format(timeMs);
}

function formatRateValue(value: number): string {
  if (value >= 100) {
    return Math.round(value).toString();
  }
  if (value >= 10) {
    return trimFixed(value, 1);
  }
  // 以 bitsPerSec / divisor 的形式调用:value 通常 >= 1;只有进位到上一档时(999.5+ → 下一档)
  // 会略小于 1,两位小数四舍五入后显示为 "1"。
  return trimFixed(value, 2);
}

function formatTrafficRate(bytesPerSec: number | undefined | null): TrafficRateDisplay {
  if (!bytesPerSec || !Number.isFinite(bytesPerSec) || bytesPerSec <= 0) {
    return {
      value: "0",
      unit: "bps",
    };
  }

  const bitsPerSec = bytesPerSec * 8;
  // 阈值从大到小排列;本档四舍五入后到 1000(如 999.6 Kbps → "1000")时进位到上一档("1 Mbps")。
  for (let index = 0; index < TRAFFIC_RATE_THRESHOLDS.length; index += 1) {
    const { unit, divisor } = TRAFFIC_RATE_THRESHOLDS[index];
    if (bitsPerSec >= divisor) {
      const value = formatRateValue(bitsPerSec / divisor);
      const larger = index > 0 ? TRAFFIC_RATE_THRESHOLDS[index - 1] : undefined;
      if (larger && Number(value) >= 1000) {
        return { value: formatRateValue(bitsPerSec / larger.divisor), unit: larger.unit };
      }
      return { value, unit };
    }
  }

  const value = bitsPerSec >= 100 ? Math.round(bitsPerSec).toString() : trimFixed(bitsPerSec, 1);
  if (Number(value) >= 1000) {
    const kbps = TRAFFIC_RATE_THRESHOLDS[TRAFFIC_RATE_THRESHOLDS.length - 1];
    return { value: formatRateValue(bitsPerSec / kbps.divisor), unit: kbps.unit };
  }
  return { value, unit: "bps" };
}

export function formatTrafficRateLabel(bytesPerSec: number | undefined | null): string {
  const rate = formatTrafficRate(bytesPerSec);
  return `${rate.value} ${rate.unit}`;
}

export interface ByteRateDisplay {
  value: string;
  unit: string;
}

// formatBytes 的拆量纲版：["1.20", "GB"]，供 formatByteRate / formatCompactBytes 共用。
function formatBytesParts(value: number | undefined | null): [string, string] {
  const [amount, unit = "B"] = formatBytes(value).split(" ");
  return [amount, unit];
}

/** 紧凑字节串：去掉量纲与数字间的空格、量纲只留首字母，如 1.2G。 */
export function formatCompactBytes(value: number): string {
  const [amount, unit] = formatBytesParts(value);
  return `${amount}${unit[0]}`;
}

// 按字节算的速率(KB/s · MB/s · GB/s · TB/s)——和 formatBytes 同一套 1024 进制,只是加了 "/s" 后缀。
// 用在传输速度按字节比按比特更自然的地方(如首页实时带宽和节点卡速度),而不是 bps/Kbps/Mbps。
export function formatByteRate(bytesPerSec: number | undefined | null): ByteRateDisplay {
  const [value, unit] = formatBytesParts(bytesPerSec);
  return { value, unit: `${unit}/s` };
}

export function formatByteRateLabel(bytesPerSec: number | undefined | null): string {
  const { value, unit } = formatByteRate(bytesPerSec);
  return `${value} ${unit}`;
}

export function formatUptimeDays(seconds: number): { value: string; unit: string } {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return { value: "—", unit: "" };
  }
  const days = seconds / 86400;
  if (days >= 1) {
    return { value: Math.floor(days).toString(), unit: "天" };
  }
  const hours = seconds / 3600;
  if (hours >= 1) {
    return { value: Math.floor(hours).toString(), unit: "小时" };
  }
  // 不足 1 分钟向上取整,避免刚上线显示成「0 分钟」而 <=0 又显示「—」的口径分裂。
  const minutes = Math.max(1, Math.floor(seconds / 60));
  return { value: minutes.toString(), unit: "分钟" };
}

/**
 * 卡片「在线」时长（秒）：按节点入面板日期（created_at）算，重启不清零；
 * created_at 缺失或不可解析时回退到系统 uptime。
 * 后端无时区的时间串按 UTC 解析，避免按浏览器时区误读。
 */
export function onlineSeconds(
  createdAt: string | number | null | undefined,
  uptimeSeconds: number,
  now = Date.now(),
): number {
  if (createdAt != null) {
    const raw = String(createdAt).trim();
    const normalized =
      raw !== "" && !/^-?\d+$/.test(raw) && !/(Z|[+-]\d{2}:?\d{2})$/.test(raw)
        ? `${raw.replace(" ", "T")}Z`
        : raw;
    const ts = resolveExpireTimestamp(normalized);
    if (ts != null && Number.isFinite(now) && now > ts) {
      return (now - ts) / 1000;
    }
  }
  return uptimeSeconds;
}

// 将 `expired_at` 解析为毫秒；空值、Go 零时和 0/-1 哨兵均表示无到期。
export function resolveExpireTimestamp(
  iso: string | number | null | undefined,
): number | null {
  if (iso == null) {
    return null;
  }
  const raw = String(iso).trim();
  if (raw === "") {
    return null;
  }
  if (/^-?\d+$/.test(raw)) {
    const n = Number(raw);
    if (n <= 0) {
      return null; // 0 / -1 "无到期" 哨兵值
    }
    return n < EPOCH_MS_THRESHOLD ? n * SECOND_MS : n; // unix 秒 vs. 毫秒
  }
  const ts = Date.parse(raw);
  if (Number.isNaN(ts) || ts <= 0) {
    return null; // 无法解析或 Go 零时
  }
  return ts;
}

export function getExpireDaysRemaining(
  iso: string | number | null | undefined,
  now = Date.now(),
): number | null {
  const ts = resolveExpireTimestamp(iso);
  if (ts == null || !Number.isFinite(now)) {
    return null;
  }
  return Math.floor((ts - now) / DAY_MS);
}

function resolveExpireTone(days: number | null | undefined): ExpireTone {
  if (days == null || !Number.isFinite(days)) {
    return "none";
  }
  if (days > LONG_TERM_EXPIRE_DAYS) {
    return "long";
  }
  if (days > 30) {
    return "ok";
  }
  if (days > 7) {
    return "warn";
  }
  return "critical";
}

export function formatExpireDays(
  iso: string | null | undefined,
  now = Date.now(),
): { value: string; unit: string; tone: ExpireTone } {
  const days = getExpireDaysRemaining(iso, now);
  const tone = resolveExpireTone(days);
  if (days == null) {
    return { value: "—", unit: "", tone };
  }
  if (tone === "long") {
    return { value: "长期", unit: "", tone };
  }
  if (days > 0) {
    return { value: days.toString(), unit: "天", tone };
  }
  if (days === 0) {
    return { value: "今日", unit: "", tone };
  }
  return { value: "已过期", unit: "", tone };
}

function inferPlainTagColor(label: string): string {
  const normalized = label.trim().toLowerCase();

  if (/(cn2gia|9929|cmin2)/i.test(normalized)) {
    return "blue";
  }

  if (/(163pp|163|4837|cmi)/i.test(normalized)) {
    return "green";
  }

  return "violet";
}

/** 把 `tag1<color>;tag2<color2>` 解析成 [{ label, color }]。 */
export function parseTags(raw: string | undefined | null): Array<{ label: string; color: string }> {
  if (!raw) {
    return [];
  }
  return raw
    .split(";")
    .map((s) => s.trim())
    .filter(Boolean)
    .map((item) => {
      const m = item.match(/^(.*?)<([a-zA-Z]+)>$/);
      if (m) {
        return { label: m[1].trim(), color: m[2].toLowerCase() };
      }
      return { label: item, color: inferPlainTagColor(item) };
    });
}
