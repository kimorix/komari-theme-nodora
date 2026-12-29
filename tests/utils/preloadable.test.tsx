import { Suspense } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { preloadable } from "@/utils/preloadable";

function Hello({ name }: { name: string }) {
  return <b>{name}</b>;
}

const render = (Component: ReturnType<typeof preloadable<{ name: string }>>) =>
  renderToString(
    <Suspense fallback={<i>骨架</i>}>
      <Component name="tokyo" />
    </Suspense>,
  );

describe("preloadable", () => {
  it("没预取时先显示占位，预取完成后同步渲染", async () => {
    const load = vi.fn(async () => Hello);
    const Component = preloadable(load);
    expect(render(Component)).toContain("骨架");

    Component.preload();
    await vi.waitFor(() => expect(render(Component)).toContain("tokyo"));
    expect(render(Component)).not.toContain("骨架");
  });

  it("预取失败不抛未处理的拒绝，之后可以重试", async () => {
    const load = vi
      .fn<() => Promise<typeof Hello>>()
      .mockRejectedValueOnce(new Error("404"))
      .mockResolvedValue(Hello);
    const Component = preloadable(load);
    Component.preload();
    await Promise.resolve();
    Component.preload();
    await vi.waitFor(() => expect(render(Component)).toContain("tokyo"));
  });
});
