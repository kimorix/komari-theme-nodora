// IP 地址原语：校验、展开、地址族、私网判断、反向解析名、网段归属、前缀规模。
// 从 utils/ipProfile.ts 纯移动抽出（step4-new-r1-w4），不改任何逻辑；
// ipProfile.ts 与 C 段网格都依赖它，故放在叶模块，避免循环引用。

export type IpFamily = 4 | 6;

// ---------------------------------------------------------------- 地址

const IPV4_RE = /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

// 与 String.prototype.trim 去掉的字符集相同（WhiteSpace + LineTerminator）。
const TRIM_CHAR_RE = /\s/;

/**
 * 去空格、方括号与 IPv6 zone（fe80::1%eth0）。必须幂等：调用方常先 cleanIp 再交给
 * ipFamily 等（内部还会再洗一次），只洗一层会让判族的值和实际使用的值不一致，
 * 如 " [ 203.0.113.4 ] " 一次只剩 " 203.0.113.4 "。故反复剥到不再变化为止。
 * 用首尾两个下标原地收缩、最后只 slice 一次，耗时与长度成线性（逐轮 slice+trim
 * 对多层嵌套是平方级，F020）。左端只会越过 "[" 与空白，不会越过 "%"，所以首个
 * "%" 的位置只需找一次；zone 截掉后不再含 "%"，至多截一次。
 */
export function cleanIp(value: string | null | undefined): string {
  const raw = String(value ?? "");
  let start = 0;
  let end = raw.length;
  const trim = () => {
    while (start < end && TRIM_CHAR_RE.test(raw[start])) {
      start++;
    }
    while (end > start && TRIM_CHAR_RE.test(raw[end - 1])) {
      end--;
    }
  };
  trim();
  const zone = raw.indexOf("%", start);
  for (;;) {
    let changed = false;
    if (end - start >= 2 && raw[start] === "[" && raw[end - 1] === "]") {
      start++;
      end--;
      trim();
      changed = true;
    }
    if (zone > start && zone < end) {
      end = zone;
      trim();
      changed = true;
    }
    if (!changed) {
      return raw.slice(start, end);
    }
  }
}

/** 把 IPv6 展开成 8 组 4 位十六进制；非法返回 null。 */
export function expandIpv6(value: string): string[] | null {
  const address = cleanIp(value).toLowerCase();
  if (!address.includes(":") || !/^[0-9a-f:.]+$/.test(address)) {
    return null;
  }
  let head = address;
  let tailV4: number[] = [];
  const lastColon = address.lastIndexOf(":");
  const maybeV4 = address.slice(lastColon + 1);
  if (maybeV4.includes(".")) {
    if (!IPV4_RE.test(maybeV4)) {
      return null;
    }
    const parts = maybeV4.split(".").map(Number);
    tailV4 = [(parts[0] << 8) | parts[1], (parts[2] << 8) | parts[3]];
    head = address.slice(0, lastColon + 1) + "0:0";
  }
  const pieces = head.split("::");
  if (pieces.length > 2) {
    return null;
  }
  const left = pieces[0] ? pieces[0].split(":") : [];
  const right = pieces.length === 2 && pieces[1] ? pieces[1].split(":") : [];
  const missing = 8 - left.length - right.length;
  if (pieces.length === 1 ? missing !== 0 : missing < 1) {
    return null;
  }
  const groups = [...left, ...Array(pieces.length === 2 ? missing : 0).fill("0"), ...right];
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) {
    return null;
  }
  const out = groups.map((group) => group.padStart(4, "0"));
  if (tailV4.length) {
    out[6] = tailV4[0].toString(16).padStart(4, "0");
    out[7] = tailV4[1].toString(16).padStart(4, "0");
  }
  return out;
}

/** 清洗一次并同时给出地址族：isPrivateIp/ptrQueryName/segmentOf 等共用，省掉各处再调 ipFamily 时的二次 cleanIp。 */
function cleanedIpFamily(value: string | null | undefined): {
  address: string;
  family: IpFamily | null;
} {
  const address = cleanIp(value);
  const family = IPV4_RE.test(address) ? 4 : expandIpv6(address) ? 6 : null;
  return { address, family };
}

export function ipFamily(value: string): IpFamily | null {
  return cleanedIpFamily(value).family;
}

/**
 * 缓存键用的归一化地址：IPv6 展开成 8 组 4 位小写十六进制，同一地址的大小写/
 * 压缩写法（2001:DB8::1 与 2001:db8:0:0:0:0:0:1）拼出同一键；IPv4 与非法
 * 地址沿用 cleanIp 原样。全仓画像类缓存键都走它。
 * 缓存键是 SHA-256 哈希：归一化必须在哈希前做——即哈希 normalizeIpForKey(ip)，
 * 不要哈希原样地址。
 */
export function normalizeIpForKey(value: string): string {
  const address = cleanIp(value);
  const groups = expandIpv6(address);
  return groups ? groups.join(":") : address;
}

/** 内网、回环、链路本地、CGNAT、组播等查不出公网画像的地址。 */
function isPrivateIp(value: string): boolean {
  const { address, family } = cleanedIpFamily(value);
  if (family === 4) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168)
    );
  }
  if (family === 6) {
    const groups = expandIpv6(address)!;
    const first = Number.parseInt(groups[0], 16);
    if (groups.every((group) => group === "0000")) {
      return true;
    }
    if (groups.slice(0, 7).every((group) => group === "0000") && groups[7] === "0001") {
      return true;
    }
    // ::ffff:a.b.c.d 映射地址交给 IPv4 那边处理
    if ((first & 0xfe00) === 0xfc00) {
      return true; // fc00::/7
    }
    if ((first & 0xffc0) === 0xfe80) {
      return true; // fe80::/10
    }
    if ((first & 0xff00) === 0xff00) {
      return true; // ff00::/8
    }
    return false;
  }
  return true;
}

/** 能做画像的地址：完整合法（访客拿到的打码地址不算）且是公网地址。 */
export function isProfileableIp(value: string | null | undefined): boolean {
  const { address, family } = cleanedIpFamily(value);
  return Boolean(address) && family != null && !isPrivateIp(address);
}

export function ptrQueryName(value: string): string | null {
  const { address, family } = cleanedIpFamily(value);
  if (family === 4) {
    return `${address.split(".").reverse().join(".")}.in-addr.arpa`;
  }
  if (family === 6) {
    const nibbles = expandIpv6(address)!.join("").split("");
    return `${nibbles.reverse().join(".")}.ip6.arpa`;
  }
  return null;
}

/** IPv4 → a.b.c.0/24；IPv6 → 前 48 位。 */
export function segmentOf(value: string): string | null {
  const { address, family } = cleanedIpFamily(value);
  if (family === 4) {
    return `${address.split(".").slice(0, 3).join(".")}.0/24`;
  }
  if (family === 6) {
    const groups = expandIpv6(address)!.slice(0, 3).map((group) => group.replace(/^0+(?=.)/, ""));
    return `${groups.join(":")}::/48`;
  }
  return null;
}

const SUPERSCRIPT = "⁰¹²³⁴⁵⁶⁷⁸⁹";

/** 前缀规模：/24 → “256 个地址”，IPv6 用 2 的幂。 */
export function prefixSizeLabel(prefix: string | null | undefined): string | null {
  const match = /\/(\d{1,3})$/.exec(String(prefix ?? ""));
  if (!match) {
    return null;
  }
  const length = Number(match[1]);
  const isV6 = String(prefix).includes(":");
  const bits = (isV6 ? 128 : 32) - length;
  if (bits < 0) {
    return null;
  }
  if (!isV6 || bits <= 16) {
    return `${(2 ** bits).toLocaleString("en-US")} 个地址`;
  }
  if (isV6 && bits >= 64) {
    const subnets = bits - 64;
    const power = String(subnets).split("").map((digit) => SUPERSCRIPT[Number(digit)]).join("");
    return subnets === 0 ? "1 个 /64" : `2${power} 个 /64`;
  }
  const power = String(bits).split("").map((digit) => SUPERSCRIPT[Number(digit)]).join("");
  return `2${power} 个地址`;
}
