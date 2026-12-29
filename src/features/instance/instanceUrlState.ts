// 详情页视图状态 <-> 网址查询参数。?tab=ping&range=24h 可分享、可刷新恢复；
// 非法值一律回退默认，由调用方按当前可用的标签页 / 时间档再校验一遍。

export type InstanceTab = "load" | "ping" | "ip";

const INSTANCE_TABS: readonly InstanceTab[] = ["load", "ping", "ip"];
export const DEFAULT_INSTANCE_TAB: InstanceTab = "load";

export function parseInstanceTab(raw: string | null | undefined): InstanceTab | null {
  if (!raw) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  return (INSTANCE_TABS as readonly string[]).includes(value) ? (value as InstanceTab) : null;
}

/** 0 = 实时；其余按小时数。24 小时以内写成 "Nh"，整天且超过 24 小时写成 "Nd"。 */
export function formatRangeParam(hours: number): string {
  if (hours <= 0) {
    return "live";
  }
  if (hours > 24 && hours % 24 === 0) {
    return `${hours / 24}d`;
  }
  return `${hours}h`;
}

/** 解析 "live" / "4h" / "7d" / 纯数字（按小时）。非法返回 null。 */
export function parseRangeParam(raw: string | null | undefined): number | null {
  if (raw == null) {
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (!value) {
    return null;
  }
  if (value === "live" || value === "realtime" || value === "0") {
    return 0;
  }
  const match = /^(\d{1,4})([hd]?)$/.exec(value);
  if (!match) {
    return null;
  }
  const amount = Number(match[1]);
  if (!Number.isFinite(amount) || amount <= 0) {
    return null;
  }
  return match[2] === "d" ? amount * 24 : amount;
}

/** 在可选档位里找到网址指定的档位，找不到返回 null（调用方回退默认）。 */
export function pickRange(
  raw: string | null | undefined,
  options: readonly { value: number }[],
): number | null {
  const hours = parseRangeParam(raw);
  if (hours == null) {
    return null;
  }
  return options.some((option) => option.value === hours) ? hours : null;
}

interface ViewParamCheck {
  tab: string | null;
  range: string | null;
  /** 请求的标签页确定不可用（被关闭或没有权限）。 */
  forbidden: boolean;
  /** 当前标签页的可选档位；null 表示还没拿到配置，只检查格式。 */
  rangeOptions: readonly { value: number }[] | null;
}

/** 网址里要清掉的参数名：只列确定非法的。标签页失效时它的时间档一并失效。 */
export function findInvalidViewParams({
  tab,
  range,
  forbidden,
  rangeOptions,
}: ViewParamCheck): string[] {
  const parsedTab = parseInstanceTab(tab);
  const dropTab = tab != null && (parsedTab == null || forbidden);
  const isRangeValid = rangeOptions
    ? pickRange(range, rangeOptions) != null
    : parseRangeParam(range) != null;
  const dropRange = range != null && (dropTab || parsedTab === "ip" || !isRangeValid);
  return [...(dropTab ? ["tab"] : []), ...(dropRange ? ["range"] : [])];
}

/** 首页筛选参数（同事把分组 / 地区写进首页网址）。只认 group / region，空值忽略。 */
interface HomeFilterSummary {
  group: string | null;
  region: string | null;
}

export function readHomeFilters(search: string): HomeFilterSummary {
  const params = new URLSearchParams(search);
  const clean = (value: string | null) => {
    const trimmed = value?.trim();
    return trimmed && trimmed !== "__all__" && trimmed.toLowerCase() !== "all" ? trimmed : null;
  };
  const region = clean(params.get("region"));
  return { group: clean(params.get("group")), region: region ? region.toUpperCase() : null };
}

/** 两位字母地区码前加国旗；已是 emoji 或其他文本原样返回。 */
export function formatRegionLabel(region: string): string {
  if (/^[a-z]{2}$/i.test(region)) {
    const code = region.toUpperCase();
    const flag = String.fromCodePoint(
      ...[...code].map((char) => 0x1f1e6 + char.charCodeAt(0) - 65),
    );
    return `${flag} ${code}`;
  }
  return region;
}
