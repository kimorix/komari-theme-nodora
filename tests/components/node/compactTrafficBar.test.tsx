// 经典小卡 / 大卡流量额度行（1.8.959，用户 2026-11-12 要求）：无上限节点与有上限走同一组件同一结构——
// 写“剩余 ∞”、已用/∞，轨道与有上限同一条（fraction 0 → 填充 0%），不再有 is-unlimited 分支 / 虚线。
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CompactTrafficBar } from "@/components/node/CompactNodeCard";
import { UsageMeter } from "@/components/node/NodeReadings";
import { NodeTrafficQuota } from "@/components/node/NodeTrafficQuota";
import type { StyledCardModel } from "@/components/node/styled/shared";

/** 去掉标签与属性，只留可见文字。 */
const visibleText = (html: string) => html.replace(/<[^>]*>/g, "");

const reset = { label: "5天后重置", title: "", day: 16, date: "2026-11-16" };
const unlimited = {
  fraction: 0,
  color: "var(--status-success)",
  remainingLabel: "∞",
  detail: "66.0 GB / ∞",
  typeLabel: "上行+下行",
  unlimited: true,
  usageCompact: "66.0G/∞",
};
const limited = {
  ...unlimited,
  fraction: 0.23,
  remainingLabel: "197 GB",
  detail: "59.0 GB / 256 GB",
  unlimited: false,
  usageCompact: "59.0/256G",
};

const shape = (html: string) =>
  html
    .replace(/>[^<]*</g, "><")
    .replace(/ (title|style|aria-label)="[^"]*"/g, "");

describe("CompactTrafficBar", () => {
  it("无上限 + 在线天数：剩余 ∞、66.0G/∞ · 重置，填充 0%，无 is-unlimited", () => {
    const out = renderToStaticMarkup(
      <CompactTrafficBar traffic={unlimited} uptimeLabel="在线：5天" reset={reset} todayLabel="320 MB" cumulativeLabel="91.1 GB" />,
    );
    expect(out).not.toContain("is-unlimited");
    expect(out).toContain("compact-node-gauge-track");
    expect(out).toContain("--compact-gauge-fill:0%");
    expect(visibleText(out)).toContain("剩余∞");
    expect(visibleText(out)).toContain("66.0G/∞");
    expect(out).toContain("5天后重置");
    // 1.8.961：额度行第三项是 vnstat 真累计，与今日、剩余同一格式。
    expect(visibleText(out)).toContain("累计91.1G");
  });

  it("额度行三项顺序固定：今日 · 剩余 · 累计", () => {
    const out = renderToStaticMarkup(
      <CompactTrafficBar traffic={limited} uptimeLabel="" reset={reset} todayLabel="320 MB" cumulativeLabel="91.1 GB" />,
    );
    const text = visibleText(out);
    expect(text.indexOf("今日")).toBeLessThan(text.indexOf("剩余"));
    expect(text.indexOf("剩余")).toBeLessThan(text.indexOf("累计"));
    expect(text).toContain("今日320M");
    expect(text).toContain("剩余197G");
    expect(text).toContain("累计91.1G");
  });

  it.each([
    ["在线天数 + 重置", { uptimeLabel: "在线：5天", reset, todayLabel: "320 MB" }],
    ["无在线天数 / 无重置 / 今日未就绪", { uptimeLabel: "", reset: null, todayLabel: null }],
  ] as const)("%s：有上限与无上限的 DOM 结构完全一致", (_n, p) => {
    const a = renderToStaticMarkup(<CompactTrafficBar traffic={unlimited} {...p} cumulativeLabel="91.1 GB" />);
    const b = renderToStaticMarkup(<CompactTrafficBar traffic={limited} {...p} cumulativeLabel="91.1 GB" />);
    expect(shape(a)).toEqual(shape(b));
  });
});

describe("NodeTrafficQuota（经典大卡）", () => {
  const base = {
    typeLabel: "上行+下行",
    reset,
    todayUp: 200 * 1024 * 1024,
    todayDown: 120 * 1024 * 1024,
    cumulativeLabel: "91.1 GB",
    showTodayUsage: true,
  };

  it("无上限：剩余 ∞、66.0G/∞，同一条轨道且遮罩从 0% 盖满", () => {
    const out = renderToStaticMarkup(
      <NodeTrafficQuota {...base} litCount={0} remainingLabel="∞" detail="66.0 GB / ∞" usageCompact="66.0G/∞" />,
    );
    expect(out).not.toContain("is-unlimited");
    expect(out).toContain('class="traffic-quota-track"');
    expect(out).toContain("traffic-quota-fill");
    expect(out).toMatch(/traffic-quota-cover" style="left:0%"/);
    expect(visibleText(out)).toContain("剩余∞");
    expect(visibleText(out)).toContain("66.0G/∞");
    // 1.8.961：额度行第三项是 vnstat 真累计，与今日、剩余同一格式。
    expect(visibleText(out)).toContain("累计91.1G");
  });

  it("有上限与无上限的 DOM 结构完全一致", () => {
    const a = renderToStaticMarkup(
      <NodeTrafficQuota {...base} litCount={0} remainingLabel="∞" detail="66.0 GB / ∞" usageCompact="66.0G/∞" />,
    );
    const b = renderToStaticMarkup(
      <NodeTrafficQuota {...base} litCount={4} remainingLabel="197 GB" detail="59.0 GB / 256 GB" usageCompact="59.0/256G" />,
    );
    expect(shape(a)).toEqual(shape(b));
    expect(b).toContain("剩余");
  });
});

describe("UsageMeter（1.9.17 卡片流量额度平铺）", () => {
  type LoadedCardModel = Extract<StyledCardModel, { node: object }>;
  const baseModel = {
    node: { uuid: "n1" },
    traffic: limited,
    trafficReset: reset,
    monthly: true,
    cumulativeLabel: "91.1 GB",
  } as unknown as LoadedCardModel;

  it("卡片非展开态：同时展示月流量、累计、今日、剩余与重置倒计时", () => {
    const out = renderToStaticMarkup(<UsageMeter model={baseModel} showTotal todayLabel="627 MB" />);
    const text = visibleText(out);
    expect(text).toContain("月流量 59.0 GB / 256 GB");
    expect(text).toContain("累计 91.1 GB");
    expect(text).toContain("今日 627 MB");
    expect(text).toContain("剩余 197 GB");
    expect(text).toContain("5天后重置");
  });

  it("昨日用量排在今日与剩余之间；不完整时标 ≥，没有数据时不显示", () => {
    const render = (yesterday: { label: string; incomplete: boolean } | null) =>
      visibleText(
        renderToStaticMarkup(<UsageMeter model={baseModel} todayLabel="627 MB" yesterday={yesterday} />),
      );
    const full = render({ label: "4.81 GB", incomplete: false });
    expect(full).toMatch(/今日 627 MB.*昨日 4\.81 GB.*剩余 197 GB/);
    expect(full).not.toContain("≥");
    expect(render({ label: "4.81 GB", incomplete: true })).toContain("昨日 ≥ 4.81 GB");
    expect(render(null)).not.toContain("昨日");
  });

  it("无重置日与无当期基线：标为计费用量，右侧回退展示计费方向", () => {
    const out = renderToStaticMarkup(
      <UsageMeter
        model={{ ...baseModel, traffic: unlimited, trafficReset: null, monthly: false }}
        showTotal={false}
        todayLabel={null}
      />,
    );
    const text = visibleText(out);
    expect(text).toContain("计费用量 66.0 GB / ∞");
    expect(text).not.toContain("累计");
    expect(text).not.toContain("今日");
    expect(text).toContain("剩余 ∞");
    expect(text).toContain("上行+下行");
  });
});
