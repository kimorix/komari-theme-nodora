import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Calendar, Timer, CircleDollarSign } from "lucide-react";
import { joinTagTitle } from "./nodeCardShared";

export type DisplayStat = { value: string; unit: string };
export type DisplayTag = { label: string; color: string };

// title 已经挂了完整 tag 列表,chip 不带 title 时 hover 会穿透到那一行,于是 hover
// 任意 chip 都能看到全部 tag(包括 fit 阶段被丢掉的),而不只是这个 chip 的 label。
function FooterTagChip({ tag }: { tag: DisplayTag }) {
  return (
    <span data-tag={tag.color} className="dstatus-tag-chip">
      {tag.label}
    </span>
  );
}

function FooterPriceChip({ renewalPrice, titled }: { renewalPrice: string; titled?: boolean }) {
  return (
    <span
      className="dstatus-price-chip"
      title={titled ? `续费价格 ${renewalPrice}` : undefined}
    >
      <CircleDollarSign size={12} strokeWidth={2.2} />
      {renewalPrice}
    </span>
  );
}

export function NodeCardFooter({
  expire,
  expireColor,
  uptime,
  footerTags,
  renewalPrice,
}: {
  expire: DisplayStat;
  expireColor: string;
  uptime: DisplayStat;
  footerTags: DisplayTag[];
  renewalPrice: string | null;
}) {
  const rowRef = useRef<HTMLDivElement>(null);
  const measureRef = useRef<HTMLDivElement>(null);
  const [visibleTagCount, setVisibleTagCount] = useState(footerTags.length);
  const visibleTags = footerTags.slice(0, visibleTagCount);
  // 完整 tag 列表挂在这一行的 tooltip 上;chip 不带自己的 title,hover 会穿透到行上 ——
  // fit 阶段丢掉的 tag 就靠这个保持可见,不用显示"+N"角标。
  const tagTitle = joinTagTitle(footerTags);

  useLayoutEffect(() => {
    const row = rowRef.current;
    const measure = measureRef.current;
    if (!row || !measure) {
      return;
    }

    // chip 间距是个固定的 CSS token,每次 effect 跑读一次就够,不必每个 resize tick 都读。
    const styles = window.getComputedStyle(measure);
    const gap = Number.parseFloat(styles.columnGap || styles.gap || "0") || 0;

    const updateVisibleTags = () => {
      const availableWidth = row.clientWidth;
      const children = Array.from(measure.children) as HTMLElement[];
      const tagWidths = children.slice(0, footerTags.length).map((child) => child.offsetWidth);
      const priceWidth = renewalPrice ? (children[footerTags.length]?.offsetWidth ?? 0) : 0;

      let usedWidth = renewalPrice ? priceWidth : 0;
      let nextVisibleCount = 0;

      for (const width of tagWidths) {
        const nextWidth = usedWidth + (usedWidth > 0 ? gap : 0) + width;
        if (nextWidth > availableWidth) {
          break;
        }
        usedWidth = nextWidth;
        nextVisibleCount += 1;
      }

      // 绝不塌成空行:就算第一个 tag 比价格 chip 之后剩的空间还宽,也照样显示,交给 CSS 省略号截断。
      if (nextVisibleCount === 0 && tagWidths.length > 0) {
        nextVisibleCount = 1;
      }

      setVisibleTagCount((current) =>
        current === nextVisibleCount ? current : nextVisibleCount,
      );
    };

    updateVisibleTags();

    let cancelled = false;
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(updateVisibleTags);
    if (observer) {
      observer.observe(row);
    } else {
      window.addEventListener("resize", updateVisibleTags);
    }
    // 字体替换会在首次绘制后改变 tag 宽度;字体就绪后重新测量一次,
    // 但若卡片在 promise resolve 前已卸载则跳过。
    document.fonts?.ready.then(() => {
      if (!cancelled) {
        updateVisibleTags();
      }
    });

    return () => {
      cancelled = true;
      observer?.disconnect();
      if (!observer) {
        window.removeEventListener("resize", updateVisibleTags);
      }
    };
  }, [footerTags, renewalPrice]);

  const hasChips = footerTags.length > 0 || Boolean(renewalPrice);
  return (
    <div className="server-card-footer">
      {/* 一行收尾:左侧标签与续费价格(放不下的标签收进 tooltip),右侧在线/到期两枚数字。 */}
      <div className="server-card-footer-row">
        <div
          className="dstatus-tags-row"
          ref={rowRef}
          title={footerTags.length > 0 ? tagTitle : undefined}
        >
          {visibleTags.map((tag, index) => (
            <FooterTagChip key={`${tag.label}-${index}`} tag={tag} />
          ))}
          {renewalPrice && <FooterPriceChip renewalPrice={renewalPrice} titled />}
        </div>
        <div className="server-card-meta-inline">
          <FooterStat
            icon={<Timer size={12} strokeWidth={2} />}
            label="在线"
            value={uptime.value}
            unit={uptime.unit}
            color="var(--text-primary)"
          />
          <FooterStat
            icon={<Calendar size={12} strokeWidth={2} />}
            label="到期"
            value={expire.value}
            unit={expire.unit}
            color={expireColor}
          />
        </div>
      </div>
      {hasChips && (
        <div className="dstatus-tags-row dstatus-tags-measure" ref={measureRef} aria-hidden>
          {footerTags.map((tag, index) => (
            <FooterTagChip key={`${tag.label}-${index}`} tag={tag} />
          ))}
          {renewalPrice && <FooterPriceChip renewalPrice={renewalPrice} />}
        </div>
      )}
    </div>
  );
}

export function FooterStat({
  icon,
  label,
  value,
  unit,
  color,
}: {
  label: string;
  value: string;
  unit?: string;
  color: string;
  icon: ReactNode;
}) {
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
