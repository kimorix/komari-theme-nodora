import { describe, expect, it } from "vitest";
import { whenStylesReady } from "@/utils/stylesReady";

function docWith(links: EventTarget[]) {
  return { querySelectorAll: () => links } as unknown as Document;
}

describe("whenStylesReady", () => {
  it("没有待加载的样式时立即放行", async () => {
    await expect(whenStylesReady(docWith([]))).resolves.toBeUndefined();
  });

  it("全部加载完才放行，失败也算完成", async () => {
    const first = new EventTarget();
    const second = new EventTarget();
    let ready = false;
    const done = whenStylesReady(docWith([first, second])).then(() => {
      ready = true;
    });
    first.dispatchEvent(new Event("load"));
    await Promise.resolve();
    await Promise.resolve();
    expect(ready).toBe(false);
    second.dispatchEvent(new Event("error"));
    await done;
    expect(ready).toBe(true);
  });
});
