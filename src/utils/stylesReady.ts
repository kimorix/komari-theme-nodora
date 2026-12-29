/**
 * 等首屏样式就绪再渲染，否则会闪一下没有样式的页面。
 * 构建时主样式被改成 media="print" 异步加载（见 vite.config.ts 的 asyncEntryCssPlugin），
 * 加载完成或失败都会由标签自己的内联处理改回 media="all"；还是 print 的就是没到。
 * 失败也放行：没样式的页面好过一直转圈。
 */
export function whenStylesReady(doc: Pick<Document, "querySelectorAll"> = document): Promise<void> {
  const pending = [
    ...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"][media="print"]'),
  ];
  return Promise.all(
    pending.map(
      (link) =>
        new Promise<void>((resolve) => {
          link.addEventListener("load", () => resolve(), { once: true });
          link.addEventListener("error", () => resolve(), { once: true });
        }),
    ),
  ).then(() => undefined);
}
