import { describe, expect, it } from "vitest";
import {
  applyCardStyleToAll,
  CARD_STYLE_VIEWS,
  countVisitorOverrides,
  joinViewLabels,
  normalizeCardStyle,
  normalizeCardStyleByView,
  parseCardStyleParam,
  parseVisitorCardStyleMap,
  resetVisitorCardStyle,
  resolveCardStyle,
  serializeVisitorCardStyleMap,
  setVisitorCardStyle,
  siteCardStyleFor,
  type CardStyle,
  type CardStyleSiteSettings,
  type CardStyleView,
} from "@/utils/cardStyle";

const ALL: Record<CardStyleView, readonly CardStyle[]> = {
  large: ["classic", "clean", "data"],
  compact: ["classic", "clean", "data"],
  mini: ["classic", "clean", "data"],
  list: ["classic", "clean", "data"],
  split: ["classic", "clean", "data"],
};
// 分期上线时的典型可用表：迷你、列表没有清爽。
const PARTIAL: Record<CardStyleView, readonly CardStyle[]> = {
  ...ALL,
  mini: ["classic", "data"],
  list: ["classic", "data"],
};

const SITE: CardStyleSiteSettings = {
  defaultCardStyle: "classic",
  cardStyleByView: {},
  allowVisitorCardStyle: true,
};

describe("normalize", () => {
  it("总默认非法时回落经典", () => {
    expect(normalizeCardStyle("fancy")).toBe("classic");
    expect(normalizeCardStyle(undefined)).toBe("classic");
    expect(normalizeCardStyle("data")).toBe("data");
  });

  it("按视图覆盖表保持稀疏：丢未知键、非法值、与总默认相同的值", () => {
    expect(normalizeCardStyleByView(null, "classic")).toEqual({});
    expect(normalizeCardStyleByView("data", "classic")).toEqual({});
    expect(normalizeCardStyleByView(["data"], "classic")).toEqual({});
    expect(
      normalizeCardStyleByView(
        { large: "data", compact: "classic", mini: "bogus", stack: "clean", list: "data" },
        "classic",
      ),
    ).toEqual({ large: "data", list: "data" });
    expect(normalizeCardStyleByView({ large: "data", split: "clean" }, "data")).toEqual({ split: "clean" });
  });

  it("站长某视图默认 = 覆盖 ?? 总默认", () => {
    const settings = { defaultCardStyle: "clean" as const, cardStyleByView: { list: "data" as const } };
    expect(siteCardStyleFor("list", settings)).toBe("data");
    expect(siteCardStyleFor("large", settings)).toBe("clean");
  });
});

describe("访客存储", () => {
  it("解析 JSON map，忽略非法内容", () => {
    expect(parseVisitorCardStyleMap(null)).toEqual({});
    expect(parseVisitorCardStyleMap("")).toEqual({});
    expect(parseVisitorCardStyleMap("{oops")).toEqual({});
    expect(parseVisitorCardStyleMap("[1,2]")).toEqual({});
    expect(parseVisitorCardStyleMap("42")).toEqual({});
    expect(parseVisitorCardStyleMap('{"large":"data","stack":"clean","mini":"x"}')).toEqual({ large: "data" });
  });

  it("裸字符串（含 JSON 字符串）当作所有视图都是它", () => {
    const all = Object.fromEntries(CARD_STYLE_VIEWS.map((v) => [v, "data"]));
    expect(parseVisitorCardStyleMap("data")).toEqual(all);
    expect(parseVisitorCardStyleMap('"data"')).toEqual(all);
  });

  it("序列化只含改过的视图，空表返回 null", () => {
    expect(serializeVisitorCardStyleMap({})).toBeNull();
    expect(serializeVisitorCardStyleMap({ split: "clean", large: "data" })).toBe('{"large":"data","split":"clean"}');
  });

  it("set：等于站长默认就删键", () => {
    expect(setVisitorCardStyle({}, "large", "data", "classic")).toEqual({ large: "data" });
    expect(setVisitorCardStyle({ large: "data" }, "large", "classic", "classic")).toEqual({});
    // 站长后来把大卡默认改成数据：访客再点数据也是删键，重新跟随站长。
    expect(setVisitorCardStyle({ large: "clean" }, "large", "data", "data")).toEqual({});
  });

  it("reset 单个视图，不动其它", () => {
    expect(resetVisitorCardStyle({ large: "data", mini: "data" }, "large")).toEqual({ mini: "data" });
  });

  it("计数只算当前设备能看到的视图", () => {
    const map = { large: "data", list: "data" } as const;
    expect(countVisitorOverrides(map, CARD_STYLE_VIEWS)).toBe(2);
    expect(countVisitorOverrides(map, ["large", "compact", "mini", "split"])).toBe(1);
  });
});

describe("URL 参数", () => {
  it("单个风格作用于全部视图", () => {
    expect(parseCardStyleParam("data")).toEqual(Object.fromEntries(CARD_STYLE_VIEWS.map((v) => [v, "data"])));
  });

  it("逐视图写法，忽略非法片段", () => {
    expect(parseCardStyleParam("large:data, split:clean,mini:nope,stack:data")).toEqual({
      large: "data",
      split: "clean",
    });
  });

  it("空或全非法等于没传", () => {
    expect(parseCardStyleParam(null)).toBeNull();
    expect(parseCardStyleParam("  ")).toBeNull();
    expect(parseCardStyleParam("bogus")).toBeNull();
    expect(parseCardStyleParam("large:bogus")).toBeNull();
  });
});

describe("resolveCardStyle 生效顺序", () => {
  const base = { urlMap: null, visitorMap: {}, settings: SITE, availability: ALL };

  it("什么都没设 = 经典（来源：站长总默认）", () => {
    const r = resolveCardStyle({ ...base, view: "large" });
    expect(r).toMatchObject({ style: "classic", source: "site", siteDefault: "classic", visitorOverride: false, skipped: null });
  });

  it("URL › 访客 › 站长按视图 › 站长总默认", () => {
    const settings: CardStyleSiteSettings = { defaultCardStyle: "clean", cardStyleByView: { large: "data" }, allowVisitorCardStyle: true };
    expect(resolveCardStyle({ ...base, settings, view: "compact" }).source).toBe("site");
    expect(resolveCardStyle({ ...base, settings, view: "large" })).toMatchObject({ style: "data", source: "site-view" });
    expect(
      resolveCardStyle({ ...base, settings, view: "large", visitorMap: { large: "classic" } }),
    ).toMatchObject({ style: "classic", source: "visitor", visitorOverride: true, siteDefault: "data" });
    expect(
      resolveCardStyle({ ...base, settings, view: "large", visitorMap: { large: "classic" }, urlMap: { large: "clean" } }),
    ).toMatchObject({ style: "clean", source: "url" });
  });

  it("站长关闭访客自选时忽略访客 map（但不删除）", () => {
    const settings = { ...SITE, allowVisitorCardStyle: false };
    const visitorMap = { large: "data" as const };
    const r = resolveCardStyle({ ...base, settings, visitorMap, view: "large" });
    expect(r).toMatchObject({ style: "classic", source: "site", visitorOverride: false });
    expect(visitorMap).toEqual({ large: "data" });
  });

  it("缺风格时显式跳过并记下 skipped，不悄悄当成已选", () => {
    const r = resolveCardStyle({ ...base, availability: PARTIAL, view: "mini", visitorMap: { mini: "clean" } });
    expect(r).toMatchObject({ style: "classic", source: "site", skipped: "clean", visitorOverride: true });
  });

  it("站长总默认在某视图没实现时退到经典（fallback）", () => {
    const settings = { ...SITE, defaultCardStyle: "clean" as const };
    const r = resolveCardStyle({ ...base, settings, availability: PARTIAL, view: "list" });
    expect(r).toMatchObject({ style: "classic", source: "fallback", skipped: "clean", siteDefault: "clean" });
  });

  it("站长改默认后访客旧键仍优先（访客明确选过）", () => {
    const settings = { ...SITE, defaultCardStyle: "data" as const };
    const r = resolveCardStyle({ ...base, settings, view: "large", visitorMap: { large: "classic" } });
    expect(r).toMatchObject({ style: "classic", source: "visitor" });
  });
});

describe("应用到全部", () => {
  it("跳过没实现的视图，并按站长默认保持稀疏", () => {
    const siteDefaultOf = (view: CardStyleView) => (view === "list" ? "data" : "classic") as CardStyle;
    const r = applyCardStyleToAll({ split: "clean" }, "data", CARD_STYLE_VIEWS, siteDefaultOf, {
      ...PARTIAL,
      split: ["classic", "clean"],
    });
    expect(r.applied).toEqual(["large", "compact", "mini", "list"]);
    expect(r.skipped).toEqual(["split"]);
    // 列表的站长默认就是数据 → 不写；分栏保持访客原来的清爽。
    expect(r.map).toEqual({ large: "data", compact: "data", mini: "data", split: "clean" });
  });

  it("应用经典 = 全部回到站长默认（经典时清空）", () => {
    const r = applyCardStyleToAll({ large: "data", mini: "data" }, "classic", CARD_STYLE_VIEWS, () => "classic", ALL);
    expect(r.map).toEqual({});
    expect(r.skipped).toEqual([]);
  });

  it("视图名顿号串", () => {
    expect(joinViewLabels(["mini", "list"])).toBe("迷你、列表");
  });
});
