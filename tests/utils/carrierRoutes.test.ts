import { describe, expect, it } from "vitest";
import {
  availableTransitCarriers,
  detectCarrierRoutes,
  findRouteLine,
  formatCarrierRoutesTitle,
  formatRouteValue,
  heroRouteSegments,
  isCarrierRouteTag,
  isSymmetricRoute,
  cardCarrierRoutes,
  hasDistinctOutbound,
  routeLegLines,
  formatRouteLegLine,
  splitRouteTextByDirection,
  normalizeMultiPingNodeRoutes,
  parseRouteValue,
  resolveCarrierRoutes,
  ROUTE_LINE_GROUPS,
  routeLegChipText,
  judgeRouteLeg,
} from "@/utils/carrierRoutes";

const labels = (routes: ReturnType<typeof resolveCarrierRoutes>) =>
  routes.map((route) => `${route.carrier}:${route.label}:${route.tier}:${route.source}`);

describe("detectCarrierRoutes", () => {
  it("recognizes common spellings per carrier", () => {
    const found = detectCarrierRoutes(["CN2GIA", "AS9929", "cmin2"]);
    expect(found.ct?.label).toBe("CN2 GIA");
    expect(found.cu?.label).toBe("9929");
    expect(found.cm?.label).toBe("CMIN2");
  });

  it("does not confuse CMI with CMIN2, or CN2 with CN2 GIA/GT", () => {
    expect(detectCarrierRoutes(["CMIN2"]).cm?.label).toBe("CMIN2");
    expect(detectCarrierRoutes(["移动CMI"]).cm?.label).toBe("CMI");
    expect(detectCarrierRoutes(["CN2 GT"]).ct?.label).toBe("CN2 GT");
    expect(detectCarrierRoutes(["cn2-gia"]).ct?.label).toBe("CN2 GIA");
    expect(detectCarrierRoutes(["CN2"]).ct?.label).toBe("CN2");
  });

  it("keeps the highest tier when one carrier matches several routes", () => {
    expect(detectCarrierRoutes(["163", "CN2 GIA"]).ct?.label).toBe("CN2 GIA");
    expect(detectCarrierRoutes(["4837 / 9929"]).cu?.label).toBe("9929");
  });

  it("requires token boundaries so numbers inside other values do not match", () => {
    expect(detectCarrierRoutes(["10.0.163.1", "1630 Mbps", "X99290"])).toEqual({});
    expect(detectCarrierRoutes(["unicmi", "cn2x"])).toEqual({});
  });

  it("matches inside Chinese remarks", () => {
    const found = detectCarrierRoutes(["香港缓存 · 电信163回程 移动CMNET"]);
    expect(found.ct?.label).toBe("163");
    expect(found.cm?.label).toBe("CMNET");
    expect(found.cu).toBeUndefined();
  });
});

describe("isCarrierRouteTag", () => {
  it("flags tags that only describe a route", () => {
    expect(isCarrierRouteTag("CN2 GIA")).toBe(true);
    expect(isCarrierRouteTag("电信CN2GIA")).toBe(true);
    expect(isCarrierRouteTag("9929 精品")).toBe(true);
    expect(isCarrierRouteTag("三网 CMIN2")).toBe(true);
    expect(isCarrierRouteTag("AS4837")).toBe(true);
  });

  it("keeps ordinary tags and mixed tags", () => {
    expect(isCarrierRouteTag("边缘")).toBe(false);
    expect(isCarrierRouteTag("三网优化")).toBe(false);
    expect(isCarrierRouteTag("CN2 GIA 1Gbps")).toBe(false);
    expect(isCarrierRouteTag("")).toBe(false);
  });
});

describe("resolveCarrierRoutes", () => {
  it("auto-detects from tags and remark in carrier order", () => {
    expect(
      labels(resolveCarrierRoutes({ tags: ["CMI", "边缘", "CN2 GIA"], remark: "联通4837" })),
    ).toEqual([
      "ct:CN2 GIA:premium:auto",
      "cu:4837:optimized:auto",
      "cm:CMI:optimized:auto",
    ]);
  });

  it("lets settings override per carrier and falls back to detection for blanks", () => {
    expect(
      labels(
        resolveCarrierRoutes({
          tags: ["163", "4837", "CMNET"],
          override: ["CN2 GT", "", "CMIN2"],
        }),
      ),
    ).toEqual([
      "ct:CN2 GT:optimized:settings",
      "cu:4837:optimized:auto",
      "cm:CMIN2:premium:settings",
    ]);
  });

  it("hides a carrier when settings say '-' or 无", () => {
    expect(
      labels(resolveCarrierRoutes({ tags: ["CN2 GIA", "9929"], override: ["-", "无", ""] })),
    ).toEqual([]);
  });

  it("returns nothing without any source", () => {
    expect(resolveCarrierRoutes({})).toEqual([]);
    expect(resolveCarrierRoutes({ tags: ["数据库"], remark: "主数据库副本" })).toEqual([]);
  });

  it("builds a one-line-per-carrier tooltip", () => {
    const routes = resolveCarrierRoutes({ tags: ["CN2 GIA", "CMNET"] });
    expect(formatCarrierRoutesTitle(routes)).toBe("回程路线\n电信 CN2 GIA(精品)\n移动 CMNET(普通)");
    expect(formatCarrierRoutesTitle([])).toBe("");
  });
});

describe("heroRouteSegments", () => {
  // 去回程不同线的例子:电信去程 CN2 GIA / 回程 163(经移动转接);联通、移动去回同线。
  const routes = resolveCarrierRoutes({
    override: ["163（经移动转接）", "9929", "CMIN2", "CN2 GIA", "9929", "CMIN2"],
  });

  it("merges symmetric legs into one with a 双向 mark", () => {
    const segments = heroRouteSegments(routes);
    const cu = segments.find((segment) => segment.carrier === "cu");
    expect(cu?.symmetric).toBe(true);
    expect(cu?.legs).toEqual([
      { direction: "back", label: "9929", tier: "premium", cross: false, ownerViaName: null, transitName: null },
    ]);
    expect(cu?.hasPremium).toBe(true);
    const cm = segments.find((segment) => segment.carrier === "cm");
    expect(cm?.symmetric).toBe(true);
    expect(cm?.legs).toEqual([
      { direction: "back", label: "CMIN2", tier: "premium", cross: false, ownerViaName: null, transitName: null },
    ]);
  });

  it("keeps outbound and return as two legs when they differ", () => {
    const segments = heroRouteSegments(routes);
    const ct = segments.find((segment) => segment.carrier === "ct");
    expect(ct?.symmetric).toBe(false);
    expect(ct?.legs).toEqual([
      { direction: "out", label: "CN2 GIA", tier: "premium", cross: false, ownerViaName: null, transitName: null },
      { direction: "back", label: "163", tier: "standard", cross: true, ownerViaName: null, transitName: "移动" },
    ]);
    expect(ct?.hasPremium).toBe(true);
  });

  it("shows a single leg without a 双向 mark when only one direction exists", () => {
    const backOnly = heroRouteSegments(resolveCarrierRoutes({ tags: ["163"] }));
    expect(backOnly).toHaveLength(1);
    expect(backOnly[0]?.symmetric).toBe(false);
    expect(backOnly[0]?.legs).toEqual([
      { direction: "back", label: "163", tier: "standard", cross: false, ownerViaName: null, transitName: null },
    ]);
    expect(backOnly[0]?.hasPremium).toBe(false);
    const outOnly = heroRouteSegments(
      resolveCarrierRoutes({ tags: ["去程 CN2 GIA"] }),
    );
    expect(outOnly).toHaveLength(1);
    expect(outOnly[0]?.symmetric).toBe(false);
    expect(outOnly[0]?.legs).toEqual([
      { direction: "out", label: "CN2 GIA", tier: "premium", cross: false, ownerViaName: null, transitName: null },
    ]);
    expect(outOnly[0]?.hasPremium).toBe(true);
  });

  it("returns nothing without routes", () => {
    expect(heroRouteSegments([])).toEqual([]);
  });
});

describe("parseRouteValue / formatRouteValue", () => {
  it("splits main line and transit carrier", () => {
    expect(parseRouteValue("163（经移动转接）")).toEqual({ main: "163", transit: "cm" });
    expect(parseRouteValue("163（经9929转接）")).toEqual({ main: "163", transit: "cu" });
    expect(parseRouteValue("163")).toEqual({ main: "163", transit: null });
    expect(parseRouteValue("163（经电信转接）")).toEqual({ main: "163", transit: "ct" });
  });

  it("round-trips main line and transit", () => {
    expect(formatRouteValue("163", "cm")).toBe("163（经移动转接）");
    expect(formatRouteValue("163", null)).toBe("163");
  });

  it("parses transit with a suffix before the closing bracket", () => {
    // “转接”后带后缀的写法以前不匹配：transit 丢了、整段括号原文留在 label 里再被截断。
    expect(parseRouteValue("163（经移动转接，延迟高）")).toEqual({ main: "163", transit: "cm" });
    expect(parseRouteValue("163（经移动转接,延迟高）")).toEqual({ main: "163", transit: "cm" });
    expect(parseRouteValue("163(经联通转接，绕路）")).toEqual({ main: "163", transit: "cu" });
    expect(parseRouteValue("9929（经电信转接后走 163）")).toEqual({ main: "9929", transit: "ct" });
  });

  it("keeps the suffixed bracket out of the card label", () => {
    const routes = resolveCarrierRoutes({
      override: ["163（经移动转接，延迟高）", "9929", "CMIN2"],
    });
    expect(routes[0]).toMatchObject({ carrier: "ct", label: "163", transit: "cm" });
    expect(routes[0]?.label).not.toContain("转接");
  });

  it("keeps transit out of the card label and into the tooltip only", () => {
    const routes = resolveCarrierRoutes({
      override: ["163（经移动转接）", "9929", "CMIN2"],
    });
    expect(routes[0]).toMatchObject({ carrier: "ct", label: "163", transit: "cm" });
    expect(formatCarrierRoutesTitle(routes)).toBe(
      "回程路线\n电信 163（经移动转接）(普通)\n联通 9929(精品)\n移动 CMIN2(精品)",
    );
  });

  it("normalizes a transit line name to its carrier", () => {
    const routes = resolveCarrierRoutes({
      override: ["163（经9929转接）", "4837（经电信转接）", "CMNET（经电信转接）"],
    });
    expect(routes.map((route) => route.transit)).toEqual(["cu", "ct", "ct"]);
  });
});

describe("findRouteLine", () => {
  it("maps AS9929 to the 9929 line", () => {
    expect(findRouteLine("AS9929")).toMatchObject({ label: "9929", carrier: "cu" });
    expect(findRouteLine("cn2 gia")).toMatchObject({ label: "CN2 GIA", carrier: "ct" });
    expect(findRouteLine("自建专线")).toBeUndefined();
  });

  it("offers transit carriers except the main line owner", () => {
    expect(availableTransitCarriers("ct")).toEqual(["cu", "cm"]);
    expect(availableTransitCarriers(null)).toEqual(["ct", "cu", "cm"]);
  });
});

describe("ROUTE_LINE_GROUPS", () => {
  it("covers all 15 lines in carrier order with bare CN2 after CN2 GT", () => {
    expect(ROUTE_LINE_GROUPS.map((group) => group.carrier)).toEqual(["ct", "cu", "cm"]);
    expect(ROUTE_LINE_GROUPS[0].lines).toEqual([
      "CN2 GIA",
      "CN2 GT",
      "CN2",
      "AS4809",
      "163",
      "AS4134",
    ]);
    expect(ROUTE_LINE_GROUPS[1].lines).toEqual(["9929", "CUII", "4837", "AS9929"]);
    expect(ROUTE_LINE_GROUPS[2].lines).toEqual(["CMIN2", "CMI", "CMNET"]);
  });
});

describe("normalizeMultiPingNodeRoutes", () => {
  it("trims, pads, sorts and drops empty rows", () => {
    expect(
      normalizeMultiPingNodeRoutes({
        " sg ": [" CN2 GT ", "", "CMIN2"],
        empty: ["", " ", ""],
        short: ["9929"],
        bad: "CN2",
        "": ["CN2"],
      }),
    ).toEqual({
      sg: ["CN2 GT", "", "CMIN2"],
      short: ["9929", "", ""],
    });
    expect(Object.keys(normalizeMultiPingNodeRoutes({ b: ["1"], a: ["2"] }))).toEqual(["a", "b"]);
  });

  it("is backward compatible with missing or malformed values", () => {
    expect(normalizeMultiPingNodeRoutes(undefined)).toEqual({});
    expect(normalizeMultiPingNodeRoutes(null)).toEqual({});
    expect(normalizeMultiPingNodeRoutes([])).toEqual({});
    expect(normalizeMultiPingNodeRoutes({ a: [1, null, "CMI"] })).toEqual({ a: ["", "", "CMI"] });
  });

  it("caps very long labels", () => {
    const long = "x".repeat(60);
    expect(normalizeMultiPingNodeRoutes({ a: [long] }).a[0]).toHaveLength(24);
  });
});

describe("去程 / 回程", () => {
  const legs = (routes: ReturnType<typeof resolveCarrierRoutes>) =>
    routes.map((route) => `${route.carrier}:${route.out?.label ?? "_"}>${route.back?.label ?? "_"}`);

  it("splitRouteTextByDirection 按前缀切分，无前缀视为回程", () => {
    expect(splitRouteTextByDirection("去程CN2 GIA 回程9929")).toEqual({ back: ["9929"], out: ["CN2 GIA "] });
    expect(splitRouteTextByDirection("去程:9929")).toEqual({ back: [], out: ["9929"] });
    expect(splitRouteTextByDirection("CMIN2")).toEqual({ back: ["CMIN2"], out: [] });
    expect(splitRouteTextByDirection("双程 9929")).toEqual({ back: ["9929"], out: ["9929"] });
  });

  it("从标签识别去程与回程，无前缀的照旧是回程", () => {
    expect(legs(resolveCarrierRoutes({ tags: ["去程CN2 GIA", "回程CMIN2", "163", "去程：9929"] }))).toEqual([
      "ct:CN2 GIA>163",
      "cu:9929>_",
      "cm:_>CMIN2",
    ]);
  });

  it("只有去程时主显示用去程；回程优先作为主显示", () => {
    const [cu] = resolveCarrierRoutes({ tags: ["去程:9929"] });
    expect(cu.label).toBe("9929");
    expect(cu.back).toBeNull();
    const [ct] = resolveCarrierRoutes({ tags: ["去程163", "CN2 GIA"] });
    expect(ct.label).toBe("CN2 GIA");
    expect(ct.tier).toBe("premium");
  });

  it("设置六项：前三回程、后三去程，'-' 只隐藏该方向", () => {
    expect(
      legs(
        resolveCarrierRoutes({
          tags: ["去程163", "9929"],
          override: ["CN2 GIA", "", "", "-", "4837", "CMI"],
        }),
      ),
    ).toEqual(["ct:_>CN2 GIA", "cu:4837>9929", "cm:CMI>_"]);
  });

  it("旧版三项设置仍按回程生效", () => {
    expect(legs(resolveCarrierRoutes({ tags: ["去程163"], override: ["CN2 GT", "", ""] }))).toEqual(["ct:163>CN2 GT"]);
  });

  it("isSymmetricRoute 与悬停提示", () => {
    const routes = resolveCarrierRoutes({ tags: ["双程9929", "去程163", "CN2 GIA"] });
    expect(isSymmetricRoute(routes[1])).toBe(true);
    expect(isSymmetricRoute(routes[0])).toBe(false);
    expect(formatCarrierRoutesTitle(routes)).toBe(
      "三网线路\n电信 去程 163(普通) · 回程 CN2 GIA(精品)\n联通 双程 9929(精品)",
    );
  });

  it("双向前缀标签仍视为纯路线标签", () => {
    expect(isCarrierRouteTag("去程CN2 GIA")).toBe(true);
    expect(isCarrierRouteTag("去程:9929")).toBe(true);
    expect(isCarrierRouteTag("回程CMIN2")).toBe(true);
  });

  it("normalize 保留去程，去程全空时只存三项", () => {
    expect(normalizeMultiPingNodeRoutes({ a: ["CN2 GIA", "", "", "163", "", ""] })).toEqual({
      a: ["CN2 GIA", "", "", "163", "", ""],
    });
    expect(normalizeMultiPingNodeRoutes({ a: ["CN2 GIA", "", "", "", "", ""] })).toEqual({ a: ["CN2 GIA", "", ""] });
    expect(normalizeMultiPingNodeRoutes({ a: ["", "", "", "", "9929", ""] })).toEqual({
      a: ["", "", "", "", "9929", ""],
    });
  });

  it("去程也支持转接括号，转接只进悬停提示、不影响对称判断", () => {
    const [ct] = resolveCarrierRoutes({ override: ["163", "", "", "163（经移动转接）", "", ""] });
    expect(ct.out?.transit).toBe("cm");
    expect(ct.back?.transit).toBeNull();
    expect(isSymmetricRoute(ct)).toBe(true);
    expect(formatCarrierRoutesTitle([ct])).toBe(
      "三网线路\n电信 去程 163（经移动转接）(普通) · 回程 163(普通)",
    );
  });

  it("routeLegChipText：自家线路写线路名，归属别家只写“经X”", () => {
    const [ct] = resolveCarrierRoutes({ override: ["CN2 GIA", "", "", "9929", "", ""] });
    expect(routeLegChipText(ct, ct.out!)).toBe("经联通");
    expect(routeLegChipText(ct, ct.back!)).toBe("CN2 GIA");
    // 只是经别家转接、主线仍是自家线路：卡片保留线路名，转接只进提示
    const [transit] = resolveCarrierRoutes({ override: ["163（经移动转接）", "", ""] });
    expect(routeLegChipText(transit, transit.back!)).toBe("163");
  });

  it("卡片主线取回程、只配去程时取去程：去程-only 的运营商也上卡片", () => {
    const routes = resolveCarrierRoutes({ tags: ["去程:9929", "CN2 GIA", "去程163"] });
    expect(routes.map((route) => route.carrier)).toEqual(["ct", "cu"]);
    expect(cardCarrierRoutes(routes).map((route) => route.carrier)).toEqual(["ct", "cu"]);
    expect(cardCarrierRoutes(routes).find((route) => route.carrier === "cu")?.label).toBe("9929");
    expect(cardCarrierRoutes([])).toEqual([]);
  });

  it("hasDistinctOutbound：去程与回程主线不同才标记", () => {
    const [different] = resolveCarrierRoutes({ override: ["CN2 GIA", "", "", "163", "", ""] });
    expect(hasDistinctOutbound(different)).toBe(true);
    // 去回相同(只差转接)不标
    const [same] = resolveCarrierRoutes({ override: ["163", "", "", "163（经移动转接）", "", ""] });
    expect(hasDistinctOutbound(same)).toBe(false);
    // 未配去程不标
    const [backOnly] = resolveCarrierRoutes({ override: ["CN2 GIA", "", ""] });
    expect(hasDistinctOutbound(backOnly)).toBe(false);
    // 只有去程(卡片上不显示)也不标
    const [outOnly] = resolveCarrierRoutes({ override: ["", "", "", "", "9929", ""] });
    expect(hasDistinctOutbound(outOnly)).toBe(false);
  });

  it("routeLegLines：去程在前、回程在后，带转接与跨网归属", () => {
    const [ct] = resolveCarrierRoutes({
      override: ["CN2 GIA（经联通转接）", "", "", "163（经移动转接）", "", ""],
    });
    const lines = routeLegLines(ct);
    expect(lines.map((line) => line.direction)).toEqual(["out", "back"]);
    expect(lines.map(formatRouteLegLine)).toEqual(["去程 163（经移动转接）", "回程 CN2 GIA（经联通转接）"]);
    // 经别家转接即跨网：CN2 GIA 也不再算精品
    expect(lines.map((line) => line.tier)).toEqual(["standard", "standard"]);
    expect(lines.map((line) => line.cross)).toEqual([true, true]);

    const [cross] = resolveCarrierRoutes({ override: ["9929", "", ""] });
    expect(routeLegLines(cross).map(formatRouteLegLine)).toEqual(["回程 9929（跨网·经联通）"]);

    // 去回相同也分两行写全
    const [sym] = resolveCarrierRoutes({ override: ["CN2 GIA", "", "", "CN2 GIA", "", ""] });
    expect(routeLegLines(sym).map(formatRouteLegLine)).toEqual(["去程 CN2 GIA", "回程 CN2 GIA"]);

    const [outOnly] = resolveCarrierRoutes({ override: ["", "", "", "", "9929", ""] });
    expect(routeLegLines(outOnly).map(formatRouteLegLine)).toEqual(["去程 9929"]);
  });

  it("识别 10099", () => {
    expect(labels(resolveCarrierRoutes({ tags: ["AS10099"] }))).toEqual(["cu:10099:premium:auto"]);
  });
});

describe("judgeRouteLeg：只有自家精品线才算精品", () => {
  it("联通走移动 CMIN2 → 普通、经移动；移动走 CMIN2 → 精品", () => {
    expect(judgeRouteLeg("cu", "CMIN2")).toEqual({ tier: "standard", via: "cm" });
    expect(judgeRouteLeg("cm", "CMIN2")).toEqual({ tier: "premium", via: null });
    expect(judgeRouteLeg("ct", "9929")).toEqual({ tier: "standard", via: "cu" });
    expect(judgeRouteLeg("ct", "AS58807")).toEqual({ tier: "standard", via: "cm" });
    expect(judgeRouteLeg("cu", "4837")).toEqual({ tier: "optimized", via: null });
  });

  it("同一标签里写了多条线路时自家优先", () => {
    expect(judgeRouteLeg("ct", "CN2 GIA + CMIN2")).toEqual({ tier: "premium", via: null });
    expect(judgeRouteLeg("cm", "CN2 GIA + CMIN2")).toEqual({ tier: "premium", via: null });
  });

  it("不认识的线路按普通、不算跨网", () => {
    expect(judgeRouteLeg("cm", "自建专线")).toEqual({ tier: "standard", via: null });
    expect(judgeRouteLeg("ct", "AS4809")).toEqual({ tier: "premium", via: null });
    expect(judgeRouteLeg("cu", "CUII")).toEqual({ tier: "premium", via: null });
    expect(judgeRouteLeg("ct", "AS4134")).toEqual({ tier: "standard", via: null });
  });

  it("经别家转接 → 普通，via 取转接方；转接写的是自家则不影响", () => {
    expect(judgeRouteLeg("cu", "9929", "cm")).toEqual({ tier: "standard", via: "cm" });
    expect(judgeRouteLeg("cu", "9929", "cu")).toEqual({ tier: "premium", via: null });
    // 线路本身已跨网时以归属方为准
    expect(judgeRouteLeg("cu", "CMIN2", "ct")).toEqual({ tier: "standard", via: "cm" });
  });

  it("卡片、提示、弹窗、详情页、去程/回程都用同一结果", () => {
    const [cu] = resolveCarrierRoutes({ override: ["", "CMIN2", "", "", "移动CMIN2", ""] });
    expect(cu.carrier).toBe("cu");
    expect(cu.tier).toBe("standard");
    expect(cu.via).toBe("cm");
    expect(cu.back?.tier).toBe("standard");
    expect(cu.out?.tier).toBe("standard");
    expect(routeLegChipText(cu, cu.back!)).toBe("经移动");
    expect(formatCarrierRoutesTitle([cu])).toBe(
      "三网线路\n联通 去程 移动CMIN2（跨网·经移动）(普通) · 回程 CMIN2（跨网·经移动）(普通)",
    );
    const [segment] = heroRouteSegments([cu]);
    expect(segment.hasPremium).toBe(false);
    expect(segment.legs.every((leg) => leg.cross && leg.ownerViaName === "移动")).toBe(true);
    expect(routeLegLines(cu).map(formatRouteLegLine)).toEqual([
      "去程 移动CMIN2（跨网·经移动）",
      "回程 CMIN2（跨网·经移动）",
    ]);

    const [cm] = resolveCarrierRoutes({ override: ["", "", "CMIN2"] });
    expect(cm.tier).toBe("premium");
    expect(cm.via).toBeNull();
    expect(routeLegChipText(cm, cm.back!)).toBe("CMIN2");
    expect(heroRouteSegments([cm])[0].hasPremium).toBe(true);
  });

  it("手填“xxx（经xx转接）”同样按此规则", () => {
    const [cu] = resolveCarrierRoutes({ override: ["", "9929（经移动转接）", ""] });
    expect(cu.tier).toBe("standard");
    expect(cu.via).toBe("cm");
    expect(formatCarrierRoutesTitle([cu])).toBe("回程路线\n联通 9929（经移动转接）(普通)");
  });

  it("自动识别的线路也走同一判定（自动识别只会归到线路自身运营商，仍是精品）", () => {
    const routes = resolveCarrierRoutes({ tags: ["CMIN2"] });
    expect(labels(routes)).toEqual(["cm:CMIN2:premium:auto"]);
    expect(routes[0].via).toBeNull();
  });
});
