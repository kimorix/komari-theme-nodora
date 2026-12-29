// 「01 视图」分区里的“默认卡片风格”：左边总默认三选一，右边按视图覆盖表，下面是访客自选开关
// 与生效顺序说明。覆盖表只存与总默认不同的视图（保持稀疏，与 normalizeCardStyleByView 同一语义）。
import { clsx } from "clsx";
import {
  CARD_STYLE_AVAILABILITY,
  CARD_STYLE_DESCRIPTIONS,
  CARD_STYLE_LABELS,
  CARD_STYLE_VIEW_LABELS,
  CARD_STYLE_VIEWS,
  CARD_STYLES,
  isCardStyle,
  isCardStyleAvailable,
  normalizeCardStyleByView,
  type CardStyle,
  type CardStyleView,
} from "@/features/nodes/model/cardStyle";
import type { PatchDraft, ThemeDraft } from "./model";
import { ToggleRow } from "./ToggleRow";

const FOLLOW = "follow";

export function CardStyleFields({ draft, patch }: { draft: ThemeDraft; patch: PatchDraft }) {
  const defaultStyle = draft.defaultCardStyle;
  const byView = draft.cardStyleByView;

  const setDefault = (style: CardStyle) => {
    patch("defaultCardStyle", style);
    // 总默认变了，与它相同的覆盖就是多余的，顺手去掉。
    patch("cardStyleByView", normalizeCardStyleByView(byView, style));
  };
  const setOverride = (view: CardStyleView, value: string) => {
    const next = { ...byView };
    if (value === FOLLOW || !isCardStyle(value)) {
      delete next[view];
    }
    else {
      next[view] = value;
    }
    patch("cardStyleByView", normalizeCardStyleByView(next, defaultStyle));
  };

  return (
    <div className="surface-inset flex min-w-0 flex-col gap-4 px-4 py-4 md:col-span-2">
      <div>
        <div className="text-[13px] font-semibold text-[var(--text-primary)]">默认卡片风格</div>
        <div className="mt-1 text-[11px] text-[var(--text-tertiary)]">
          经典是现在的样子；清爽对齐网格、去掉装饰图标；数据数字优先。每个视图可以单独覆盖。
        </div>
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
        <div className="flex min-w-0 flex-col gap-2" role="radiogroup" aria-label="卡片风格总默认">
          {CARD_STYLES.map((style) => {
            const active = defaultStyle === style;
            return (
              <button
                key={style}
                type="button"
                role="radio"
                aria-checked={active}
                className={clsx("theme-card-style-option", active && "is-active")}
                onClick={() => setDefault(style)}
              >
                <span className="theme-card-style-radio" aria-hidden />
                <span className="min-w-0">
                  <span className="block text-[13px] font-semibold">{CARD_STYLE_LABELS[style]}</span>
                  <span className="block text-[11px] text-[var(--text-tertiary)]">{CARD_STYLE_DESCRIPTIONS[style]}</span>
                </span>
              </button>
            );
          })}
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="text-[11px] font-semibold text-[var(--text-secondary)]">按视图覆盖</div>
          {CARD_STYLE_VIEWS.map((view) => {
            const value = byView[view] ?? FOLLOW;
            const effective = byView[view] ?? defaultStyle;
            const missing = !isCardStyleAvailable(view, effective);
            return (
              <label key={view} className="theme-card-style-row">
                <span className="theme-card-style-row-label">{CARD_STYLE_VIEW_LABELS[view]}</span>
                <select
                  value={value}
                  onChange={(event) => setOverride(view, event.target.value)}
                  className="theme-card-style-select"
                  aria-label={`${CARD_STYLE_VIEW_LABELS[view]}的默认风格`}
                >
                  <option value={FOLLOW}>跟随总默认（{CARD_STYLE_LABELS[defaultStyle]}）</option>
                  {CARD_STYLES.map((style) => (
                    <option key={style} value={style} disabled={!CARD_STYLE_AVAILABILITY[view].includes(style)}>
                      {CARD_STYLE_LABELS[style]}
                      {CARD_STYLE_AVAILABILITY[view].includes(style) ? "" : "（暂未提供）"}
                    </option>
                  ))}
                </select>
                {missing && (
                  <span className="theme-card-style-row-note">
                    {CARD_STYLE_VIEW_LABELS[view]}暂未提供{CARD_STYLE_LABELS[effective]}，按经典显示
                  </span>
                )}
              </label>
            );
          })}
        </div>
      </div>
      <ToggleRow
        field="allowVisitorCardStyle"
        title="允许访客自选卡片风格"
        desc="关闭后首页不显示风格选择，所有人按上面的默认；访客已存的选择不删除，重新打开后恢复。"
        checked={draft.allowVisitorCardStyle}
        onPatch={patch}
      />
      <p className="text-[11px] leading-5 text-[var(--text-tertiary)]">
        生效顺序：链接参数 ?card-style= › 访客在本机的选择（允许时）› 按视图覆盖 › 总默认 › 经典。
      </p>
    </div>
  );
}
