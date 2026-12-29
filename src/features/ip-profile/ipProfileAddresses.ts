import { cleanIp, isProfileableIp, type IpFamily } from "./ipAddress";

export interface IpProfileAddresses {
  v4: string | null;
  v6: string | null;
}

/** 只有完整的公网地址才给画像入口；访客拿到的空值/打码值一律视为没有。 */
export function profileAddresses(ipv4?: string | null, ipv6?: string | null): IpProfileAddresses {
  const v4 = cleanIp(ipv4);
  const v6 = cleanIp(ipv6);
  return {
    v4: isProfileableIp(v4) && !v4.includes(":") ? v4 : null,
    v6: isProfileableIp(v6) && v6.includes(":") ? v6 : null,
  };
}

/** 有画像可查的地址类型，V4 在前。 */
export function availableFamilies({ v4, v6 }: IpProfileAddresses): IpFamily[] {
  return [...(v4 ? [4 as const] : []), ...(v6 ? [6 as const] : [])];
}
