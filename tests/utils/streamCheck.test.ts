import { describe, expect, it } from "vitest";
import {
  formatCheckedAgo,
  isStreamCheckStale,
  parseStreamCheck,
  STREAM_SERVICES,
  streamFamilies,
  streamRows,
  stripStreamCheck,
} from "@/utils/streamCheck";

const T = 1_731_100_000; // 固定 Unix 秒，测试不依赖当前时间与时区
const block = (json: string) => `[nodora-stream:v1]${json}[/nodora-stream]`;
const sample = block(
  JSON.stringify({ v: 1, t: T, "4": { nf: "n:US", yt: "y:us", dp: "o:JP", tt: "x", zz: "y:US" }, "6": { nf: "x" } }),
);

describe("parseStreamCheck", () => {
  it("解析两个地址族、状态码与地区，忽略不认识的服务", () => {
    const check = parseStreamCheck(`香港缓存层\n${sample}`);
    expect(check?.checkedAt).toBe(T * 1000);
    expect(check?.families[4]).toEqual({
      nf: { status: "native", region: "US" },
      yt: { status: "unlock", region: "US" },
      dp: { status: "originals", region: "JP" },
      tt: { status: "blocked", region: null },
    });
    expect(check?.families[6]).toEqual({ nf: { status: "blocked", region: null } });
  });

  it("没有块、JSON 坏了、版本不对时返回 null", () => {
    expect(parseStreamCheck("")).toBeNull();
    expect(parseStreamCheck(null)).toBeNull();
    expect(parseStreamCheck("普通备注")).toBeNull();
    expect(parseStreamCheck(block("{not json"))).toBeNull();
    expect(parseStreamCheck(block(JSON.stringify({ v: 2, t: T })))).toBeNull();
    expect(parseStreamCheck(block(JSON.stringify({ v: 1 })))).toBeNull();
  });

  it("有多块时取最后一块（收集器重复追加也能读到最新）", () => {
    const old = block(JSON.stringify({ v: 1, t: T - 100, "4": { nf: "x" } }));
    const check = parseStreamCheck(`${old}\n${sample}`);
    expect(check?.checkedAt).toBe(T * 1000);
  });

  it("未知状态码与非法地区按未检测 / 无地区处理", () => {
    const check = parseStreamCheck(block(JSON.stringify({ v: 1, t: T, "4": { nf: "?:USA", yt: "" } })));
    expect(check?.families[4]).toEqual({
      nf: { status: "unknown", region: null },
      yt: { status: "unknown", region: null },
    });
  });
});

describe("stripStreamCheck", () => {
  it("剥掉标记块与它前面的空白，保留原备注", () => {
    expect(stripStreamCheck(`香港缓存层\n${sample}`)).toBe("香港缓存层");
    expect(stripStreamCheck(`  前置空格保留 ${sample}  `)).toBe("  前置空格保留");
    expect(stripStreamCheck(sample)).toBe("");
    expect(stripStreamCheck(`${sample}\n${sample}`)).toBe("");
    expect(stripStreamCheck("普通备注")).toBe("普通备注");
    expect(stripStreamCheck(undefined)).toBe("");
  });

  it("块里的线路字样不会再被当成备注内容（交给线路识别前先剥离）", () => {
    const remark = `${"CN2 GIA"}\n${block(JSON.stringify({ v: 1, t: T, "4": { nf: "y:US" } }))}`;
    expect(stripStreamCheck(remark)).toBe("CN2 GIA");
  });

  it("兼容已有节点备注里的历史两字母前缀标记块，能正常解析并剥离", () => {
    const legacy = `续费 $39/年\n[ab-stream:v1]${JSON.stringify({ v: 1, t: T, "4": { nf: "n:US", yt: "y:US" } })}[/ab-stream]`;
    expect(stripStreamCheck(legacy)).toBe("续费 $39/年");
    expect(parseStreamCheck(legacy)?.families[4]?.nf).toEqual({ status: "native", region: "US" });
  });
});

describe("streamRows / streamFamilies", () => {
  it("固定列出全部服务，缺项为未检测", () => {
    const check = parseStreamCheck(sample);
    const rows = streamRows(check, 4);
    expect(rows.map((row) => row.id)).toEqual(STREAM_SERVICES.map((service) => service.id));
    expect(rows.find((row) => row.id === "gpt")).toMatchObject({ status: "unknown", region: null });
    expect(streamRows(null, 6).every((row) => row.status === "unknown")).toBe(true);
    expect(streamFamilies(check)).toEqual([4, 6]);
    expect(streamFamilies(null)).toEqual([]);
  });
});

describe("formatCheckedAgo / isStreamCheckStale", () => {
  const at = T * 1000;
  it("按分钟、小时、天写相对时间", () => {
    expect(formatCheckedAgo(at, at + 20_000)).toBe("刚刚");
    expect(formatCheckedAgo(at, at + 5 * 60_000)).toBe("5 分钟前");
    expect(formatCheckedAgo(at, at + 3 * 3_600_000)).toBe("3 小时前");
    expect(formatCheckedAgo(at, at + 50 * 3_600_000)).toBe("2 天前");
    // 本机时钟比节点慢时不出现负数
    expect(formatCheckedAgo(at, at - 60_000)).toBe("刚刚");
  });

  it("超过 48 小时算过期", () => {
    expect(isStreamCheckStale(at, at + 47 * 3_600_000)).toBe(false);
    expect(isStreamCheckStale(at, at + 49 * 3_600_000)).toBe(true);
  });
});
