import * as React from "react";
import type { ReactNode, RefObject } from "react";
import { Calendar, CircleDollarSign, Timer } from "lucide-react";
import { joinTagTitle } from "@/features/nodes/cards/nodeCardShared";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";

type FooterTag = ReadyCardModel["footerTags"][number];

/** 从左到右能放下几枚标签；价格胶囊先占位，第一枚标签放不下也照样显示，交给省略号截断。 */
function countFittingTags(
  tagWidths: readonly number[],
  priceWidth: number,
  gap: number,
  available: number,
): number {
  let used = priceWidth;
  let count = 0;
  for (const width of tagWidths) {
    used += (used > 0 ? gap : 0) + width;
    if (used > available) {
      break;
    }
    count += 1;
  }
  return tagWidths.length > 0 ? Math.max(1, count) : 0;
}

/** 用屏外测量行的真实宽度算出可见标签数，行宽或字体变化时重算。 */
function useFittingTagCount(
  rowRef: RefObject<HTMLDivElement | null>,
  measureRef: RefObject<HTMLDivElement | null>,
  tags: FooterTag[],
  price: string | null,
): number {
  const [count, setCount] = React.useState(tags.length);
  React.useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) {
      return undefined;
    }
    const { columnGap, gap } = window.getComputedStyle(measure);
    const gapWidth = Number.parseFloat(columnGap || gap || "0") || 0;
    const update = () => {
      const widths = Array.from(measure.children, (child) => (child as HTMLElement).offsetWidth);
      const priceWidth = price ? (widths[tags.length] ?? 0) : 0;
      setCount(
        countFittingTags(widths.slice(0, tags.length), priceWidth, gapWidth, row.clientWidth),
      );
    };
    update();

    let cancelled = false;
    const observer = new ResizeObserver(update);
    observer.observe(row);
    // 字体替换会在首次绘制后改变标签宽度，就绪后再量一次。
    void document.fonts?.ready.then(() => {
      if (!cancelled) {
        update();
      }
    });
    return () => {
      cancelled = true;
      observer.disconnect();
    };
  }, [measureRef, price, rowRef, tags]);
  return count;
}

interface ClassicFooterProps {
  model: ReadyCardModel;
  price: string | null;
}

/** 一行收尾：左侧标签与续费价格（放不下的标签收进这一行的 tooltip），右侧在线 / 到期。 */
export function ClassicFooter({ model, price }: ClassicFooterProps) {
  const { cardFooterTags: tags, uptime, expire, expireColor } = model;
  const rowRef = React.useRef<HTMLDivElement>(null);
  const measureRef = React.useRef<HTMLDivElement>(null);
  const visibleCount = useFittingTagCount(rowRef, measureRef, tags, price);
  return (
    <div className="server-card-footer">
      <div className="server-card-footer-row">
        <div
          className="dstatus-tags-row"
          ref={rowRef}
          title={tags.length > 0 ? joinTagTitle(tags) : undefined}
        >
          <Chips tags={tags.slice(0, visibleCount)} price={price} titled />
        </div>
        <div className="server-card-meta-inline">
          <FooterStat
            icon={<Timer size={12} strokeWidth={2} />}
            label="在线"
            {...uptime}
            color="var(--text-primary)"
          />
          <FooterStat
            icon={<Calendar size={12} strokeWidth={2} />}
            label="到期"
            {...expire}
            color={expireColor}
          />
        </div>
      </div>
      {(tags.length > 0 || price) && (
        <div className="dstatus-tags-row dstatus-tags-measure" ref={measureRef} aria-hidden>
          <Chips tags={tags} price={price} />
        </div>
      )}
    </div>
  );
}

interface ChipsProps {
  tags: FooterTag[];
  price: string | null;
  titled?: boolean;
}

/** 可见行与屏外测量行共用，免得改样式时两边走样。 */
function Chips({ tags, price, titled }: ChipsProps) {
  return (
    <>
      {tags.map((tag, index) => (
        <span key={`${tag.label}-${index}`} data-tag={tag.color} className="dstatus-tag-chip">
          {tag.label}
        </span>
      ))}
      {price && (
        <span className="dstatus-price-chip" title={titled ? `续费价格 ${price}` : undefined}>
          <CircleDollarSign size={12} strokeWidth={2.2} />
          {price}
        </span>
      )}
    </>
  );
}

interface FooterStatProps {
  icon: ReactNode;
  label: string;
  value: string;
  unit?: string;
  color: string;
}

export function FooterStat({ icon, label, value, unit, color }: FooterStatProps) {
  return (
    <div className="server-card-meta">
      <div className="server-card-meta-label">
        {icon}
        <span>{label}</span>
      </div>
      <span className="server-card-meta-value tabular" style={{ color }}>
        {value}
        {unit && <span className="server-card-meta-unit">{unit}</span>}
      </span>
    </div>
  );
}
