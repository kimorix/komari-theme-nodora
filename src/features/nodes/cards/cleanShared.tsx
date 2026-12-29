// 清爽风格专用的小工具。三网简称统一在 shared.tsx 的 carrierShort。

/**
 * “820 GB”这类格式化好的读数：数字 + 小一号灰色单位（DESIGN.md §3.1 清爽字阶的“单位”档），
 * 不再让单位和数字同字号同字重。stale 时整体灰化；没有空格的串原样输出。
 */
export function NumUnit({ text, stale, className }: { text: string; stale?: boolean; className?: string }) {
  const cut = text.lastIndexOf(" ");
  const cls = ["sc-num", stale ? "is-stale" : null, className].filter(Boolean).join(" ");
  if (cut <= 0) {
    return <b className={cls}>{text}</b>;
  }
  return (
    <b className={cls}>
      {text.slice(0, cut)}
      <small>{text.slice(cut + 1)}</small>
    </b>
  );
}
