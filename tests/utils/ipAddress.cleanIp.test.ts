import { describe, expect, it } from "vitest";
import { profileAddresses } from "@/components/instance/IpProfileSheet";
import { cleanIp, ipFamily, segmentOf } from "@/utils/ipAddress";
import { segmentHosts } from "@/utils/ipProfileSegment";

// 方括号内外带空格、多层方括号、zone 前带空格等脏输入（地址用 TEST-NET 占位）。
const DIRTY_V4 = [" [ 203.0.113.4 ] ", "[ 203.0.113.4 ]", "[[203.0.113.4]]", "[ [203.0.113.4] ]"];
const DIRTY_V6 = [" [ 2001:db8::1 ] ", "[2001:db8::1 %eth0]", "[[2001:db8::1]]"];

describe("cleanIp 幂等（F018）", () => {
  it.each([...DIRTY_V4, ...DIRTY_V6, " 203.0.113.4 ", "[2001:db8::1]", "fe80::1%eth0", "", "abc"])(
    "再洗一次结果不变：%j",
    (input) => {
      const once = cleanIp(input);
      expect(cleanIp(once)).toBe(once);
    },
  );

  it.each(DIRTY_V4)("方括号内外的空格一并去掉：%j", (input) => {
    expect(cleanIp(input)).toBe("203.0.113.4");
  });

  it.each(DIRTY_V6)("IPv6 同样洗干净：%j", (input) => {
    expect(cleanIp(input)).toBe("2001:db8::1");
  });

  it("正常输入行为不变", () => {
    expect(cleanIp(" 203.0.113.4 ")).toBe("203.0.113.4");
    expect(cleanIp("[2001:db8::1]")).toBe("2001:db8::1");
    expect(cleanIp("fe80::1%eth0")).toBe("fe80::1");
    expect(cleanIp(null)).toBe("");
    expect(cleanIp(undefined)).toBe("");
    expect(cleanIp("not-an-ip")).toBe("not-an-ip");
  });
});

describe("segmentHosts 与同模块口径一致（F018）", () => {
  it.each(DIRTY_V4)("脏输入拼出的 256 个地址都是合法 IPv4：%j", (input) => {
    const hosts = segmentHosts(input);
    expect(hosts).toHaveLength(256);
    expect(hosts[4].ip).toBe("203.0.113.4");
    expect(hosts.every(({ ip }) => ipFamily(ip) === 4)).toBe(true);
    expect(segmentOf(input)).toBe("203.0.113.0/24");
  });

  it("判族用的值与拼地址用的值是同一个：非 IPv4 返回空", () => {
    expect(segmentHosts("2001:db8::1")).toEqual([]);
    expect(segmentHosts("[203.0.113.4")).toEqual([]);
    expect(segmentHosts("")).toEqual([]);
  });
});

describe("profileAddresses 返回洗干净的地址（F018 同族）", () => {
  it.each(DIRTY_V4)("v4 脏输入：%j", (input) => {
    expect(profileAddresses(input, null)).toEqual({ v4: "203.0.113.4", v6: null });
  });

  it.each(DIRTY_V6)("v6 脏输入：%j", (input) => {
    expect(profileAddresses(null, input)).toEqual({ v4: null, v6: "2001:db8::1" });
  });
});

describe("cleanIp 长输入耗时线性（F020）", () => {
  // 10 万层嵌套：逐轮 slice+trim 的旧写法耗时随层数平方增长（数百毫秒到数秒），线性写法应在毫秒级。
  const LEVELS = 100_000;
  const CASES: [string, string, string][] = [
    ["多层方括号", `${"[".repeat(LEVELS)}203.0.113.4${"]".repeat(LEVELS)}`, "203.0.113.4"],
    ["方括号内外带空格", `${"[ ".repeat(LEVELS)}2001:db8::1${" ]".repeat(LEVELS)}`, "2001:db8::1"],
    ["先去 zone 再剥括号", `${" [".repeat(LEVELS)}fe80::1${"] ".repeat(LEVELS)}%eth0`, "fe80::1"],
  ];

  it.each(CASES)(
    "%s：10 万层在 150 ms 内洗完且结果正确、幂等",
    (_label, input, expected) => {
      const start = performance.now();
      const once = cleanIp(input);
      const elapsed = performance.now() - start;
      expect(once).toBe(expected);
      expect(cleanIp(once)).toBe(once);
      expect(elapsed).toBeLessThan(150);
    },
    30_000,
  );
});
