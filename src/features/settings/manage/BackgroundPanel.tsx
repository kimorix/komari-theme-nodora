import {
  Wallpaper,
} from "lucide-react";
import {
  InstancePanel,
} from "@/components/layout/InstancePanel";
import {
  type BackgroundPosition,
  type BackgroundSize,
  normalizeBackgroundUrl,
  parseBackgroundAlignment,
} from "@/utils/background";
import {
  BACKGROUND_SIZE_OPTIONS,
  BACKGROUND_POSITION_OPTIONS,
  type ThemeDraft,
  type PatchDraft,
} from "./model";
import { ToggleRow } from "./ToggleRow";

export function BackgroundPanel({
  draft,
  patch,
}: {
  draft: ThemeDraft;
  patch: PatchDraft;
}) {
  const draftBgAlignment = parseBackgroundAlignment(draft.backgroundAlignment);
  const setBgSize = (size: BackgroundSize) =>
    patch("backgroundAlignment", `${size},${draftBgAlignment.position}`);
  const setBgPosition = (position: BackgroundPosition) =>
    patch("backgroundAlignment", `${draftBgAlignment.size},${position}`);
  const hasBackgroundMedia =
    draft.enableBackgroundImage &&
    Boolean(
      normalizeBackgroundUrl(draft.backgroundImage) ||
        normalizeBackgroundUrl(draft.backgroundImageMobile),
    );
  return (
    <InstancePanel
      kicker={<><span className="instance-panel-kicker-num">02</span>背景</>}
      title="背景与透明度"
      description="为站点设置自定义背景图，并调节卡片不透明度。"
      aside={<Wallpaper size={16} />}
    >
      <div className="flex flex-col gap-4">
        <ToggleRow
          field="enableBackgroundImage"
          title="启用自定义背景"
          desc="关闭后不加载任何背景图（下方 URL 配置会保留），站点回到纯色主题；再次开启即恢复。"
          checked={draft.enableBackgroundImage}
          onPatch={patch}
        />

        <div className="grid gap-4 md:grid-cols-2">
          <label className="flex min-w-0 flex-col gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              桌面端背景图
            </span>
            <input
              value={draft.backgroundImage}
              onChange={(event) => patch("backgroundImage", event.target.value)}
              placeholder="https://example.com/bg.webp"
              className="surface-inset w-full px-3 py-2 text-[13px] outline-none"
            />
            <span className="text-[11px] text-[var(--text-tertiary)]">
              留空则不显示背景图；可用 <code>浅色图|深色图</code> 分别设置两种外观。
            </span>
          </label>
          <label className="flex min-w-0 flex-col gap-2">
            <span className="text-[12px] font-medium text-[var(--text-secondary)]">
              移动端背景图
            </span>
            <input
              value={draft.backgroundImageMobile}
              onChange={(event) => patch("backgroundImageMobile", event.target.value)}
              placeholder="留空则沿用桌面端背景图"
              className="surface-inset w-full px-3 py-2 text-[13px] outline-none"
            />
            <span className="text-[11px] text-[var(--text-tertiary)]">
              屏宽不超过 720px 时生效；同样支持 <code>浅色图|深色图</code>。
            </span>
          </label>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="surface-inset flex flex-col gap-3 px-4 py-4">
            <div className="text-[13px] font-semibold text-[var(--text-primary)]">缩放方式</div>
            <div className="instance-segmented is-scrollable">
              {BACKGROUND_SIZE_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  data-active={draftBgAlignment.size === value ? "true" : "false"}
                  aria-pressed={draftBgAlignment.size === value}
                  onClick={() => setBgSize(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
          <div className="surface-inset flex flex-col gap-3 px-4 py-4">
            <div className="text-[13px] font-semibold text-[var(--text-primary)]">对齐位置</div>
            <div className="instance-segmented is-scrollable">
              {BACKGROUND_POSITION_OPTIONS.map(({ value, label }) => (
                <button
                  key={value}
                  type="button"
                  data-active={draftBgAlignment.position === value ? "true" : "false"}
                  aria-pressed={draftBgAlignment.position === value}
                  onClick={() => setBgPosition(value)}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="surface-inset flex flex-col gap-3 px-4 py-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              卡片不透明度
            </span>
            <span className="inline-flex items-center gap-1.5">
              <input
                type="number"
                min={0}
                max={100}
                step={1}
                inputMode="numeric"
                value={draft.surfaceOpacity}
                onChange={(event) => {
                  // Number("") === 0,没有这行的话清空输入框(想重新输入)会把值跳成 0。
                  if (event.target.value.trim() === "") {
                    return;
                  }
                  const next = Number(event.target.value);
                  if (!Number.isFinite(next)) {
                    return;
                  }
                  patch("surfaceOpacity", Math.min(100, Math.max(0, Math.round(next))));
                }}
                aria-label="卡片不透明度百分比"
                className="surface-inset w-20 px-3 py-2 text-right text-[13px] tabular outline-none"
              />
              <span className="text-[13px] font-medium text-[var(--text-tertiary)]">%</span>
            </span>
          </div>
          <span className="text-[11px] leading-relaxed text-[var(--text-tertiary)]">
            输入 0–100 的整数。100 = 完全不透明（与默认主题一致），数值越低卡片越通透、越能透出自定义背景。
            {hasBackgroundMedia
              ? " 低于 95 时会自动在背景上叠加可读性遮罩，保证文字清晰；卡片本身保持纯半透明。"
              : " 需先在上方设置自定义背景后才会生效。"}
          </span>
        </div>
      </div>
    </InstancePanel>
  );
}
