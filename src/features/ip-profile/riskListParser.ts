// 风险表（IP / CIDR 名单）的解析与查询。单表可达 13 万行，解析只走下标、不逐行建子串。

export interface CidrBlock {
  network: number;
  prefix: number;
  mask: number;
}

interface AddressRange {
  start: number;
  end: number;
}

/**
 * 一张风险表解析后的样子：单个 IP 存成 32 位整数进 Set，CIDR 段存 [网络地址, 前缀长度, 掩码]
 * （掩码解析时一次性算好，查询时不再现算）；ranges 是 CIDR 转成的 [start, end] 整数区间，
 * 按 start 排序、重叠/相邻合并后供二分查找用——256 格批量查询时不再对每条 CIDR 线性扫描。
 * cidrs 保留原始解析结果（对外可见字段不变），ranges 只作查询加速，语义与逐条比对完全一致。
 * ranges 可选：手写构造可省略，查询时按 cidrs 重建；两个紧凑解码器
 * 仍用 buildRanges 重建它。
 */
export interface RiskListData {
  ips: Set<number>;
  cidrs: CidrBlock[];
  ranges?: AddressRange[];
}

const CODE_DOT = 46;
const CODE_ZERO = 48;
const CODE_NINE = 57;
const COMMENT_MARK = "#";
const IPV4_OCTETS = 4;

function isWhitespace(code: number) {
  return code <= 32;
}

/** [start, end) 去掉首尾空白后的下标范围。 */
function trimRange(text: string, start: number, end: number): [number, number] {
  let from = start;
  let to = end;
  while (from < to && isWhitespace(text.charCodeAt(from))) {
    from += 1;
  }
  while (to > from && isWhitespace(text.charCodeAt(to - 1))) {
    to -= 1;
  }
  return [from, to];
}

/** 从 start 起连续数字的结束下标。 */
function digitsEnd(text: string, start: number, end: number) {
  let index = start;
  while (index < end) {
    const code = text.charCodeAt(index);
    if (code < CODE_ZERO || code > CODE_NINE) {
      break;
    }
    index += 1;
  }
  return index;
}

/** 解析 [start, end) 这一段数字为 IPv4 的一节；空、超过 3 位或大于 255 时返回 null。 */
function parseOctet(text: string, start: number, end: number): number | null {
  const length = end - start;
  if (length === 0 || length > 3) {
    return null;
  }
  let value = 0;
  for (let index = start; index < end; index += 1) {
    value = value * 10 + (text.charCodeAt(index) - CODE_ZERO);
  }
  return value <= 255 ? value : null;
}

/** 在 [start, end) 区间内解析 IPv4，首尾空白忽略；格式不对返回 null。 */
function parseIpv4Range(text: string, start: number, end: number): number | null {
  const [from, to] = trimRange(text, start, end);
  let index = from;
  let result = 0;
  for (let part = 0; part < IPV4_OCTETS; part += 1) {
    if (part > 0) {
      if (text.charCodeAt(index) !== CODE_DOT) {
        return null;
      }
      index += 1;
    }
    const octetEnd = digitsEnd(text, index, to);
    const octet = parseOctet(text, index, octetEnd);
    if (octet == null) {
      return null;
    }
    result = result * 256 + octet;
    index = octetEnd;
  }
  return index === to ? result : null;
}

export function ipv4ToInt(value: string): number | null {
  return parseIpv4Range(value, 0, value.length);
}

/** 由前缀长度得出掩码并对齐网络地址。 */
export function toCidrBlock(address: number, prefix: number): CidrBlock {
  const mask = prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
  return { network: (address & mask) >>> 0, prefix, mask };
}

/**
 * 解析 `地址/前缀`。前缀必须是 1–32 的数字：空前缀（`1.2.3.0/`）绝不能按
 * Number("") === 0 算成 /0；显式写出的 /0 覆盖全网，只能是列表损坏或投毒，一并丢弃。
 */
function parseCidrRange(text: string, start: number, slash: number, end: number): CidrBlock | null {
  const address = parseIpv4Range(text, start, slash);
  const rawPrefix = text.slice(slash + 1, end).trim();
  const prefix = /^[+-]?\d+$/.test(rawPrefix) ? Number(rawPrefix) : 0;
  return address != null && prefix >= 1 && prefix <= 32 ? toCidrBlock(address, prefix) : null;
}

/**
 * 解析一张风险表：# 开头是注释、空行跳过；带 / 的是 CIDR（如 1.10.16.0/20），其余是单个 IP。
 * indexOf 逐行找换行，不 split 建十几万元素的数组；格式不对的行直接跳过，不抛错。
 * CIDR 另转成排序合并后的 [start, end] 区间供二分查找。
 */
export function parseRiskList(text: string): RiskListData {
  const ips = new Set<number>();
  const cidrs: CidrBlock[] = [];

  const parseLine = (start: number, end: number) => {
    const slash = text.indexOf("/", start);
    if (slash === -1 || slash >= end) {
      const ip = parseIpv4Range(text, start, end);
      if (ip != null) {
        ips.add(ip);
      }
      return;
    }
    const block = parseCidrRange(text, start, slash, end);
    if (block) {
      cidrs.push(block);
    }
  };

  let position = 0;
  while (position < text.length) {
    const newline = text.indexOf("\n", position);
    const lineEnd = newline === -1 ? text.length : newline;
    const [start, end] = trimRange(text, position, lineEnd);
    if (start < end && text[start] !== COMMENT_MARK) {
      parseLine(start, end);
    }
    position = lineEnd + 1;
  }
  return { ips, cidrs, ranges: buildRanges(cidrs) };
}

/** CIDR 转 [start, end] 区间：按 start 排序，重叠或相邻的合并成一条（并集不变，查询结果与逐条比对一致）。
 * /0 条目（prefix === 0 或 mask === 0）覆盖全网，直接丢弃——旧缓存里仍可能有这类条目
 * （紧凑解码器也会调这里），查询层不能只信解析层。 */
export function buildRanges(cidrs: CidrBlock[]): AddressRange[] {
  const intervals = cidrs
    .filter(({ prefix, mask }) => prefix !== 0 && mask !== 0)
    .map(({ network, mask }) => ({ start: network >>> 0, end: (network | ~mask) >>> 0 }));
  intervals.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: AddressRange[] = [];
  for (const interval of intervals) {
    const last = merged[merged.length - 1];
    // 相邻也合并（end+1 == 下一条 start 时中间没有空隙，并集不变）；end 最大 2^32-1，+1 不会溢出 JS 安全整数。
    if (last && interval.start <= last.end + 1) {
      if (interval.end > last.end) {
        last.end = interval.end;
      }
    } else {
      merged.push({ ...interval });
    }
  }
  return merged;
}

/** 区间二分查找：取 start <= value 的最后一条区间，看 value 是否落在它的 [start, end] 内。 */
function rangeContains(ranges: AddressRange[], value: number): boolean {
  let low = 0;
  let high = ranges.length - 1;
  let candidate = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (ranges[mid].start <= value) {
      candidate = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return candidate >= 0 && value <= ranges[candidate].end;
}

/** 已解析成整数的 IP 是否在某张表里：先查 Set，再对合并区间二分查找（O(log n)，不再线性扫 CIDR）。
 * ranges 缺失时（手写构造）按 cidrs 现场重建。 */
export function riskListContainsValue(data: RiskListData, value: number): boolean {
  if (data.ips.has(value)) {
    return true;
  }
  return rangeContains(data.ranges ?? buildRanges(data.cidrs), value);
}
