import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { PingOverviewBucket } from "@/types/komari";
import { formatHealthBucketTooltip } from "@/components/node/pingBucketText";

// 锁定延迟条 / 丢包条的对外行为（传给 CanvasStrip 的属性、canvas 绘制序列、键盘读数文案），
// 供两者共用实现时做行为不变的回归基准。CanvasStrip 替换成只记录属性的桩，
// fillRoundedRect 记录绘制参数；safeCanvasColor 原样返回，避免依赖 DOM 解析颜色。
const captured: { props: Record<string, unknown> | null } = { props: null };
const rects: Array<[number, number, number, number, number]> = [];

vi.mock("@/components/node/CanvasStrip", () => ({
  CanvasStrip: (props: Record<string, unknown>) => {
    captured.props = props;
    return null;
  },
  fillRoundedRect: (
    _ctx: unknown,
    x: number,
    y: number,
    width: number,
    height: number,
    radius: number,
  ) => {
    rects.push([x, y, width, height, radius]);
  },
  safeCanvasColor: (color: string) => color,
}));

const { LatencyBars } = await import("@/components/node/LatencyBars");
const { QualityBars } = await import("@/components/node/QualityBars");

function bucket(index: number, value: number | null, loss: number | null, total = 10): PingOverviewBucket {
  return { index, value, loss, total, lost: loss == null ? 0 : Math.round((loss / 100) * total), startAt: 1_700_000_000_000 + index * 60_000, endAt: 1_700_000_060_000 + index * 60_000 };
}

const BUCKETS: PingOverviewBucket[] = [
  bucket(0, 12, 0),
  bucket(1, 88.5, 3),
  bucket(2, null, null, 0),
  bucket(3, 420, 40),
];

function fakeCtx() {
  const ops: Array<[string, unknown]> = [];
  const ctx = {
    set globalAlpha(value: number) {
      ops.push(["alpha", value]);
    },
    set fillStyle(value: string) {
      ops.push(["fill", value]);
    },
  };
  return { ctx: ctx as unknown as CanvasRenderingContext2D, ops };
}

type DrawFn = (
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  interaction: { hoverIndex: number | null; hoverProgress: number },
) => void;

function render(component: typeof LatencyBars, props: Record<string, unknown>) {
  captured.props = null;
  renderToStaticMarkup(createElement(component, { buckets: BUCKETS, ...props }));
  const rendered = captured.props as Record<string, unknown> | null;
  if (!rendered) throw new Error("CanvasStrip not rendered");
  return rendered;
}

function drawOps(props: Record<string, unknown>, hoverIndex: number | null) {
  rects.length = 0;
  const { ctx, ops } = fakeCtx();
  (props.draw as DrawFn)(ctx, 120, 16, { hoverIndex, hoverProgress: 0.5 });
  // 序列化成短字符串，便于逐项对照：alpha/fill 设置序列 + 每根柱 x,y,w,h,r。
  return [
    ...ops.map(([op, value]) => `${op}=${typeof value === "number" ? Number(value.toFixed(4)) : value}`),
    ...rects.map((rect) => `rect=${rect.map((n) => Number(n.toFixed(4))).join(",")}`),
  ];
}

beforeEach(() => {
  rects.length = 0;
});

describe.each([
  ["LatencyBars", LatencyBars, "延迟历史"],
  ["QualityBars", QualityBars, "丢包历史"],
] as const)("%s", (_name, component, label) => {
  it("passes the shared CanvasStrip props", () => {
    const onHoverIndex = () => {};
    const props = render(component, { redrawKey: "k", onHoverIndex });
    expect(props.className).toBe("health-bar-row");
    expect(props.height).toBe(16);
    expect(props.redrawKey).toBe("k");
    expect(props.onHoverIndex).toBe(onHoverIndex);
    expect(props.itemCount).toBeUndefined();
    expect(props.accessibleLabel).toBeUndefined();
    expect(props.getAccessibleText).toBeUndefined();
    expect(render(component, { height: 22 }).height).toBe(22);
  });

  it("exposes keyboard reading only when keyboardAccessible", () => {
    const props = render(component, { keyboardAccessible: true });
    expect(props.itemCount).toBe(BUCKETS.length);
    expect(props.accessibleLabel).toBe(label);
    const text = props.getAccessibleText as (index: number) => string | null;
    expect(text(99)).toBeNull();
    expect(typeof text(0)).toBe("string");
  });

  it("maps hover offset to slot index", () => {
    const props = render(component, {});
    const hover = props.getHoverIndex as (offsetX: number, width: number) => number | null;
    expect([0, 29, 31, 61, 119].map((x) => hover(x, 120))).toMatchInlineSnapshot(`
      [
        0,
        0,
        1,
        2,
        3,
      ]
    `);
  });
});

describe("health bar drawing", () => {
  it("draws latency bars", () => {
    const props = render(LatencyBars, {});
    expect(drawOps(props, null)).toMatchInlineSnapshot(`
      [
        "alpha=0.7238",
        "fill=var(--latency-excellent)",
        "alpha=0.7238",
        "fill=var(--latency-good)",
        "alpha=0.4235",
        "fill=var(--progress-bg)",
        "alpha=0.7238",
        "fill=var(--latency-critical)",
        "alpha=1",
        "rect=0,2.56,28.5,13.44,2",
        "rect=30.5,2.56,28.5,13.44,2",
        "rect=61,12,28.5,4,2",
        "rect=91.5,2.56,28.5,13.44,2",
      ]
    `);
    expect(drawOps(props, 1)).toMatchInlineSnapshot(`
      [
        "alpha=0.7238",
        "fill=var(--latency-excellent)",
        "alpha=0.97",
        "fill=var(--latency-good)",
        "alpha=0.4235",
        "fill=var(--progress-bg)",
        "alpha=0.7238",
        "fill=var(--latency-critical)",
        "alpha=1",
        "rect=0,2.56,28.5,13.44,2",
        "rect=30.5,0,28.5,16,2",
        "rect=61,12,28.5,4,2",
        "rect=91.5,2.56,28.5,13.44,2",
      ]
    `);
  });

  it("draws loss bars", () => {
    const props = render(QualityBars, {});
    expect(drawOps(props, null)).toMatchInlineSnapshot(`
      [
        "alpha=0.7238",
        "fill=var(--latency-excellent)",
        "alpha=0.7238",
        "fill=var(--latency-moderate)",
        "alpha=0.3234",
        "fill=var(--progress-bg)",
        "alpha=0.7238",
        "fill=var(--latency-critical)",
        "alpha=1",
        "rect=0,2.56,28.5,13.44,2",
        "rect=30.5,2.56,28.5,13.44,2",
        "rect=61,2.56,28.5,13.44,2",
        "rect=91.5,2.56,28.5,13.44,2",
      ]
    `);
    expect(drawOps(props, 3)).toMatchInlineSnapshot(`
      [
        "alpha=0.7238",
        "fill=var(--latency-excellent)",
        "alpha=0.7238",
        "fill=var(--latency-moderate)",
        "alpha=0.3234",
        "fill=var(--progress-bg)",
        "alpha=0.97",
        "fill=var(--latency-critical)",
        "alpha=1",
        "rect=0,2.56,28.5,13.44,2",
        "rect=30.5,2.56,28.5,13.44,2",
        "rect=61,2.56,28.5,13.44,2",
        "rect=91.5,0,28.5,16,2",
      ]
    `);
  });

  it("reads keyboard text per metric", () => {
    const latency = render(LatencyBars, { keyboardAccessible: true }).getAccessibleText as (i: number) => string | null;
    const loss = render(QualityBars, { keyboardAccessible: true }).getAccessibleText as (i: number) => string | null;
    // 文案含本地时区时间，直接对照共用格式化函数，测试不依赖运行时区。
    expect(BUCKETS.map((_, i) => latency(i))).toEqual(
      BUCKETS.map((item) => formatHealthBucketTooltip(item, "latency")),
    );
    expect(BUCKETS.map((_, i) => loss(i))).toEqual(
      BUCKETS.map((item) => formatHealthBucketTooltip(item, "loss")),
    );
    expect(latency(0)).not.toBe(loss(0));
  });
});
