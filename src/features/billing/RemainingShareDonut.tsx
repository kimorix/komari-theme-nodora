import { formatCnyMoney } from "./cost";
import { OTHER_SLICE_KEY, type ShareSlice } from "./assetShare";

// 色板：以 --share-base 为首，依次混入天蓝 / 青绿 / 淡紫等冷色（都是实色，深浅色背景下都看得清）；
// 「其他」固定为灰。同一冷色系比彩虹色更克制，扇区之间留 2.5px 缝区分。
const SHARE_COLORS = [
  "var(--share-base)",
  "color-mix(in srgb, var(--share-base) 55%, #38bdf8)",
  "color-mix(in srgb, var(--share-base) 25%, #2dd4bf)",
  "color-mix(in srgb, var(--share-base) 45%, #c4b5fd)",
  "color-mix(in srgb, var(--share-base) 30%, #93c5fd)",
  "color-mix(in srgb, var(--share-base) 20%, #99f6e4)",
];
const OTHER_COLOR = "color-mix(in srgb, var(--text-tertiary) 38%, transparent)";

function shareColor(slice: ShareSlice, index: number) {
  return slice.key === OTHER_SLICE_KEY ? OTHER_COLOR : SHARE_COLORS[index % SHARE_COLORS.length];
}

const SIZE = 132;
const STROKE = 16;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 2.5;

function percent(share: number) {
  const value = share * 100;
  return `${value >= 10 || value === 0 ? value.toFixed(0) : value.toFixed(1)}%`;
}

/**
 * 剩余价值占比环形图。active 由父组件持有，图、图例与表格行三处联动：
 * 悬停/点击扇区或图例项 → 高亮对应表格行；悬停表格行 → 高亮对应扇区。
 */
export function RemainingShareDonut({
  slices,
  active,
  onActive,
}: {
  slices: ShareSlice[];
  active: string | null;
  onActive: (key: string | null) => void;
}) {
  if (slices.length === 0) {
    return null;
  }
  const current = slices.find((slice) => slice.key === active) ?? null;
  let offset = 0;
  const single = slices.length === 1;

  return (
    <div className="assets-share" onPointerLeave={(event) => event.pointerType === "mouse" && onActive(null)}>
      <div className="assets-share-chart">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          width={SIZE}
          height={SIZE}
          role="img"
          aria-label={`剩余价值占比：${slices.map((slice) => `${slice.name} ${percent(slice.share)}`).join("，")}`}
        >
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            stroke="color-mix(in srgb, var(--text-tertiary) 10%, transparent)"
            strokeWidth={STROKE}
          />
          <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
            {slices.map((slice, index) => {
              const length = slice.share * CIRCUMFERENCE;
              const visible = single ? length : Math.max(length - GAP, 0.8);
              const dash = `${visible} ${CIRCUMFERENCE - visible}`;
              const node = (
                <circle
                  key={slice.key}
                  className="assets-share-arc"
                  data-active={active === slice.key ? "true" : undefined}
                  data-dim={active != null && active !== slice.key ? "true" : undefined}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={shareColor(slice, index)}
                  strokeWidth={STROKE}
                  strokeDasharray={dash}
                  strokeDashoffset={-offset}
                  onPointerEnter={(event) => event.pointerType === "mouse" && onActive(slice.key)}
                  onClick={() => onActive(active === slice.key ? null : slice.key)}
                >
                  <title>{`${slice.name} · ${formatCnyMoney(slice.value)} · ${percent(slice.share)}`}</title>
                </circle>
              );
              offset += length;
              return node;
            })}
          </g>
        </svg>
        <div className="assets-share-center" aria-live="polite">
          {current ? (
            <>
              <strong>{percent(current.share)}</strong>
              <span title={current.name}>{current.name}</span>
            </>
          ) : (
            <>
              <strong>{slices.reduce((count, slice) => count + slice.uuids.length, 0)}</strong>
              <span>台计入</span>
            </>
          )}
        </div>
      </div>
      <ul className="assets-share-legend">
        {slices.map((slice, index) => (
          <li key={slice.key}>
            <button
              type="button"
              data-active={active === slice.key ? "true" : undefined}
              data-dim={active != null && active !== slice.key ? "true" : undefined}
              onPointerEnter={(event) => event.pointerType === "mouse" && onActive(slice.key)}
              onFocus={(event) => event.currentTarget.matches(":focus-visible") && onActive(slice.key)}
              onClick={() => onActive(active === slice.key ? null : slice.key)}
              aria-pressed={active === slice.key}
            >
              <i style={{ background: shareColor(slice, index) }} aria-hidden />
              <span className="assets-share-name">{slice.name}</span>
              <span className="assets-share-pct">{percent(slice.share)}</span>
              <span className="assets-share-amt">{formatCnyMoney(slice.value)}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
