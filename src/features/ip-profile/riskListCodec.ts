// 风险表的紧凑缓存格式：解析后的结构以二进制 base64 存，命中时直接解码，不再逐行解析原文。

import { buildRanges, toCidrBlock, type CidrBlock, type RiskListData } from "./riskListParser";

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 0x8000;
  for (let index = 0; index < bytes.length; index += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(index, index + CHUNK));
  }
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) {
      bytes[index] = binary.charCodeAt(index);
    }
    return bytes;
  } catch {
    return null;
  }
}

/**
 * 紧凑编码：[ip 数量 u32, cidr 数量 u32, ip…u32（升序）, (网络 u32, 前缀 u32)…] 再 base64。
 * 掩码由前缀现算，不存。解码比逐行解析原文便宜得多，缓存命中不再全量重解析。
 */
export function encodeRiskList(data: RiskListData): string {
  const ips = [...data.ips].sort((a, b) => a - b);
  const bytes = new Uint8Array(8 + ips.length * 4 + data.cidrs.length * 8);
  const view = new DataView(bytes.buffer);
  view.setUint32(0, ips.length);
  view.setUint32(4, data.cidrs.length);
  ips.forEach((ip, index) => view.setUint32(8 + index * 4, ip));
  data.cidrs.forEach((cidr, index) => {
    const offset = 8 + ips.length * 4 + index * 8;
    view.setUint32(offset, cidr.network);
    view.setUint32(offset + 4, cidr.prefix);
  });
  return bytesToBase64(bytes);
}

/**
 * 紧凑解码：长度或前缀不合法返回 null（缓存损坏，调用方重新拉取）。
 * 非字符串输入（缓存损坏）直接返回 null，不抛错。
 * ranges 用 buildRanges 从 cidrs 重建，解码出的表可直接进 riskListContainsValue。
 */
export function decodeRiskList(value: unknown): RiskListData | null {
  if (typeof value !== "string") {
    return null;
  }
  const bytes = base64ToBytes(value);
  if (!bytes || bytes.length < 8) {
    return null;
  }
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const ipCount = view.getUint32(0);
  const cidrCount = view.getUint32(4);
  if (bytes.length !== 8 + ipCount * 4 + cidrCount * 8) {
    return null;
  }
  const ips = new Set<number>();
  for (let index = 0; index < ipCount; index += 1) {
    ips.add(view.getUint32(8 + index * 4));
  }
  const cidrs: CidrBlock[] = [];
  for (let index = 0; index < cidrCount; index += 1) {
    const offset = 8 + ipCount * 4 + index * 8;
    const prefix = view.getUint32(offset + 4);
    if (prefix > 32) {
      return null;
    }
    cidrs.push(toCidrBlock(view.getUint32(offset), prefix));
  }
  return { ips, cidrs, ranges: buildRanges(cidrs) };
}
