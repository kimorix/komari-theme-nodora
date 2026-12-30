import * as React from "react";
import type { KeyboardEvent } from "react";
import { clsx } from "clsx";
import { Check, RotateCcw } from "lucide-react";
import "@/features/nodes/toolbar/styles/view-style.css";
import "@/features/nodes/toolbar/styles/view-style-previews.css";
import "@/features/nodes/toolbar/styles/view-style-sheet.css";
import {
  CARD_STYLE_DESCRIPTIONS,
  CARD_STYLE_LABELS,
  CARD_STYLE_SHORT_LABELS,
  CARD_STYLE_VIEW_LABELS,
  CARD_STYLES,
  countVisitorOverrides,
  type CardStyle,
  type CardStyleView,
} from "@/features/nodes/model/cardStyle";
import {
  cardStyleViewOf,
  NODE_VIEW_LABELS,
  type ViewStyleSwitch,
} from "@/features/nodes/hooks/useViewStyleSwitch";
import { haptic } from "@/utils/haptics";
import type { NodeViewMode } from "@/features/settings/themeSettings";
import { VIEW_ICONS } from "./viewIcons";

/**
 * 单选组的键盘行为（roving tabindex）：←→/↑↓ 移动并选中（原生 radio 的行为），Home/End 到两端，
 * 置灰项跳过。焦点只停在选中项上，Tab 在组与组之间跳。
 */
function useRadioKeys<T extends string>(
  items: readonly T[],
  current: T | null,
  onSelect: (value: T) => void,
  isDisabled: (value: T) => boolean = () => false,
) {
  return (event: KeyboardEvent<HTMLElement>) => {
    const enabled = items.filter((item) => !isDisabled(item));
    if (enabled.length === 0) {
      return;
    }
    const index = current == null ? -1 : enabled.indexOf(current);
    let next: T | undefined;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = enabled[(index + 1 + enabled.length) % enabled.length];
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = enabled[(index - 1 + enabled.length) % enabled.length];
        break;
      case "Home":
        next = enabled[0];
        break;
      case "End":
        next = enabled[enabled.length - 1];
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next == null) {
      return;
    }
    onSelect(next);
    const group = event.currentTarget;
    window.requestAnimationFrame(() => {
      group.querySelector<HTMLElement>(`[data-value="${next}"]`)?.focus();
    });
  };
}

/** 风格示意图：不用截图（体积、明暗各一套），用几条色块画出三种风格的“骨架”。 */
function StyleThumb({ style }: { style: CardStyle }) {
  const rows = [
    { c: "var(--progress-cpu)", w: 32 },
    { c: "var(--progress-memory)", w: 64 },
    { c: "var(--progress-disk)", w: 48 },
    { c: "var(--progress-load)", w: 22 },
  ];
  return (
    <span className="vsp-thumb" data-style={style} aria-hidden>
      <span className="vsp-thumb-card">
        <span className="vsp-thumb-title">
          {style === "data" && <i className="vsp-thumb-dot" />}
          <i className="vsp-thumb-name" />
          {style === "data" ? <i className="vsp-thumb-big" /> : <i className="vsp-thumb-pill" />}
        </span>
        <span className="vsp-thumb-tags">
          <i />
          <i />
          {style === "classic" && <i />}
        </span>
        <span className="vsp-thumb-rows">
          {rows.map((row, i) => (
            <span key={i} className="vsp-thumb-row">
              {style === "classic" && <i className="vsp-thumb-icon" style={{ background: row.c }} />}
              <i className="vsp-thumb-label" />
              <span className="vsp-thumb-bar">
                <i style={{ width: `${row.w}%`, background: row.c }} />
              </span>
              <i className="vsp-thumb-num" />
              {style === "data" && <i className="vsp-thumb-num is-detail" />}
            </span>
          ))}
        </span>
      </span>
    </span>
  );
}

interface ViewChoicesProps {
  ctl: ViewStyleSwitch;
  variant: "popover" | "sheet";
}

/** 视图单选组，带各视图当前风格的角标。 */
function ViewChoices({ ctl, variant }: ViewChoicesProps) {
  const { views, mode, cardStyle } = ctl;
  const viewGroupId = React.useId();
  const viewGroupRef = React.useRef<HTMLDivElement | null>(null);
  const showStyles = cardStyle.allowVisitor;

  // 桌面弹层打开时焦点落在当前视图上；抽屉里它排在地区、排序之后，焦点先留在抽屉头部。
  React.useEffect(() => {
    if (variant !== "popover") {
      return undefined;
    }
    const raf = window.requestAnimationFrame(() => {
      viewGroupRef.current?.querySelector<HTMLElement>('[aria-checked="true"]')?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [variant]);

  const pickView = (next: NodeViewMode) => {
    if (variant === "sheet") {
      haptic("light");
    }
    ctl.selectView(next);
  };
  const onViewKeys = useRadioKeys(views, mode, pickView);

  const badgeFor = (view: NodeViewMode) => {
    const sv = cardStyleViewOf(view);
    if (!showStyles || !sv) {
      return null;
    }
    const r = cardStyle.resolve(sv);
    return (
      <span
        className={clsx("vsp-badge", r.visitorOverride && "is-custom")}
        title={`${CARD_STYLE_VIEW_LABELS[sv]}：${CARD_STYLE_LABELS[r.style]}${r.visitorOverride ? "（你改过）" : "（站长默认）"}`}
      >
        {CARD_STYLE_SHORT_LABELS[r.style]}
      </span>
    );
  };

  return (
    <>
      <div className="vsp-head">
        <span className="vsp-cap" id={viewGroupId}>
          视图
        </span>
        {showStyles && (
          <span className="vsp-legend">
            角标是各视图当前风格 · <span className="vsp-badge is-custom">数</span> 实心＝你改过
          </span>
        )}
      </div>
      <div
        ref={viewGroupRef}
        className="vsp-views"
        role="radiogroup"
        aria-labelledby={viewGroupId}
        onKeyDown={onViewKeys}
        data-count={views.length}
      >
        {views.map((view) => {
          const Icon = VIEW_ICONS[view];
          const active = view === mode;
          const sv = cardStyleViewOf(view);
          const styleName = showStyles && sv ? `，风格${CARD_STYLE_LABELS[cardStyle.styleFor(sv)]}` : "";
          return (
            <button
              key={view}
              type="button"
              role="radio"
              aria-checked={active}
              aria-label={`${NODE_VIEW_LABELS[view]}${styleName}`}
              tabIndex={active ? 0 : -1}
              data-value={view}
              className={clsx("vsp-view", active && "is-active")}
              onClick={() => pickView(view)}
            >
              <Icon size={variant === "sheet" ? 18 : 16} aria-hidden />
              <span className="vsp-view-label">{NODE_VIEW_LABELS[view]}</span>
              {badgeFor(view)}
            </button>
          );
        })}
      </div>
    </>
  );
}

export interface ViewStylePanelProps extends ViewChoicesProps {
  /** 视图在别处切换时只显示卡片风格。 */
  showViews?: boolean;
}

export function ViewStylePanel({ ctl, variant, showViews = true }: ViewStylePanelProps) {
  const { views, mode, cardStyle } = ctl;
  const styleGroupId = React.useId();
  const styleView = cardStyleViewOf(mode);
  const showStyles = cardStyle.allowVisitor;
  const resolved = styleView ? cardStyle.resolve(styleView) : null;
  const currentStyle = resolved?.style ?? null;
  const styleViews = views.map(cardStyleViewOf).filter((v): v is CardStyleView => v != null);
  const overrides = countVisitorOverrides(cardStyle.visitorMap, styleViews);
  const viewLabel = NODE_VIEW_LABELS[mode];

  const pickStyle = (style: CardStyle) => {
    if (!styleView) {
      return;
    }
    if (variant === "sheet") {
      haptic("light");
    }
    ctl.selectStyle(styleView, style);
  };
  const onStyleKeys = useRadioKeys(
    CARD_STYLES,
    currentStyle,
    pickStyle,
    (style) => !styleView || !cardStyle.isAvailable(styleView, style),
  );

  return (
    <div className={clsx("vsp", `is-${variant}`)}>
      {showViews && <ViewChoices ctl={ctl} variant={variant} />}
      {showStyles && (
        <>
          <div className="vsp-head is-styles">
            <span className="vsp-cap" id={styleGroupId}>
              「{viewLabel}」的卡片风格
            </span>
            {styleView && currentStyle && (
              <button type="button" className="vsp-link" onClick={() => ctl.applyToAll(currentStyle)}>
                把「{CARD_STYLE_LABELS[currentStyle]}」应用到全部视图
              </button>
            )}
          </div>
          {styleView ? (
            <div
              className="vsp-styles"
              role="radiogroup"
              aria-labelledby={styleGroupId}
              onKeyDown={onStyleKeys}
            >
              {CARD_STYLES.map((style) => {
                const available = cardStyle.isAvailable(styleView, style);
                const active = style === currentStyle;
                const isSiteDefault = resolved?.siteDefault === style;
                return (
                  <button
                    key={style}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    aria-disabled={!available || undefined}
                    tabIndex={active ? 0 : -1}
                    data-value={style}
                    className={clsx("vsp-style", active && "is-active", !available && "is-unavailable")}
                    onClick={() => available && pickStyle(style)}
                    aria-label={`${CARD_STYLE_LABELS[style]}${isSiteDefault ? "，站长默认" : ""}${available ? `，${CARD_STYLE_DESCRIPTIONS[style]}` : "，暂未提供"}`}
                  >
                    <StyleThumb style={style} />
                    <span className="vsp-style-text">
                      <span className="vsp-style-name">
                        {CARD_STYLE_LABELS[style]}
                        {isSiteDefault && <span className="vsp-tag">站长默认</span>}
                      </span>
                      <span className="vsp-style-desc">
                        {available ? CARD_STYLE_DESCRIPTIONS[style] : `${viewLabel}暂未提供`}
                      </span>
                    </span>
                    {active && (
                      <span className="vsp-style-check" aria-hidden>
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ) : (
            <p className="vsp-note">「{viewLabel}」没有可选的卡片风格。</p>
          )}
          {resolved?.skipped && (
            <p className="vsp-note">
              「{viewLabel}」暂未提供{CARD_STYLE_LABELS[resolved.skipped]}，按{CARD_STYLE_LABELS[resolved.style]}显示。
            </p>
          )}
          {cardStyle.urlMap && (
            <p className="vsp-note">链接里带了 card-style 参数，页面按链接显示；你的选择在去掉参数后生效。</p>
          )}
          <div className="vsp-foot">
            {styleView && (
              <button
                type="button"
                className="vsp-reset"
                disabled={cardStyle.visitorMap[styleView] == null}
                onClick={() => ctl.resetView(styleView)}
              >
                <RotateCcw size={13} aria-hidden />
                {cardStyle.visitorMap[styleView] == null
                  ? `${viewLabel}已是站长默认`
                  : `恢复${viewLabel}默认（${CARD_STYLE_LABELS[cardStyle.siteDefaultFor(styleView)]}）`}
              </button>
            )}
            <button type="button" className="vsp-link" disabled={overrides === 0} onClick={ctl.resetAll}>
              {overrides === 0 ? "没有改过的视图" : `全部恢复（${overrides} 个视图）`}
            </button>
            {variant === "popover" && (
              <span className="vsp-keys" aria-hidden>
                <kbd>←</kbd>
                <kbd>→</kbd> 切换 · <kbd>Tab</kbd> 换组 · <kbd>Esc</kbd> 关闭
              </span>
            )}
          </div>
        </>
      )}
    </div>
  );
}
