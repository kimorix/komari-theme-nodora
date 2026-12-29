import { useMemo, useState, type CSSProperties } from "react";
import { Clapperboard } from "lucide-react";
import { useMinuteClock } from "@/hooks/useClock";
import {
  formatCheckedAgo,
  isStreamCheckStale,
  parseStreamCheck,
  STREAM_STATUS_LABELS,
  streamFamilies,
  streamRows,
  type StreamFamily,
  type StreamRow,
  type StreamServiceId,
} from "./streamCheck";
import { STREAM_BRAND_ICONS, STREAM_FALLBACKS } from "./streamBrandIcons";
import "@/features/ip-profile/styles/stream-unlock.css";

/**
 * IP 画像里 C 段画像下方的「流媒体解锁」。
 * 数据来自节点 public_remark 末尾的检测块（节点自己 curl 测，浏览器测的是访客 IP，不能用）；
 * 没有数据时整块仍显示：各服务“未检测”+ 启用说明，不留空白。
 * preferredFamily 是画像当前看的地址族：有该族结果就先显示它。
 */
export function StreamUnlockCard({
  remark,
  preferredFamily,
}: {
  remark: string | null | undefined;
  preferredFamily: StreamFamily;
}) {
  const check = useMemo(() => parseStreamCheck(remark), [remark]);
  const families = streamFamilies(check);
  const [picked, setPicked] = useState<StreamFamily | null>(null);
  const family =
    picked && families.includes(picked)
      ? picked
      : families.includes(preferredFamily)
        ? preferredFamily
        : (families[0] ?? preferredFamily);
  // 分钟级刷新“N 小时前”即可，不需要秒级时钟。
  const now = useMinuteClock();
  const rows = streamRows(check, family);

  return (
    <section className="ip-profile-card stream-unlock" aria-labelledby="stream-unlock-title">
      <div className="stream-unlock-head">
        <div className="stream-unlock-head-copy">
          <h3 id="stream-unlock-title">
            <Clapperboard size={14} strokeWidth={2} aria-hidden />
            流媒体解锁
          </h3>
          <p className="stream-unlock-meta">
            {check ? (
              <>
                由节点自己检测 · IPv{family} · {formatCheckedAgo(check.checkedAt, now)}
                {isStreamCheckStale(check.checkedAt, now) && (
                  <span className="stream-unlock-stale"> · 可能已过期</span>
                )}
              </>
            ) : (
              "由节点自己检测 · 尚无数据"
            )}
          </p>
        </div>
        {families.length > 1 && (
          <div className="instance-segmented is-segment stream-unlock-family" role="group" aria-label="检测地址">
            {families.map((item) => (
              <button
                key={item}
                type="button"
                data-active={item === family ? "true" : "false"}
                aria-pressed={item === family}
                onClick={() => setPicked(item)}
              >
                IPv{item}
              </button>
            ))}
          </div>
        )}
      </div>

      <ul className="stream-unlock-list">
        {rows.map((row) => (
          <StreamUnlockRow key={row.id} row={row} />
        ))}
      </ul>

      {!check && (
        <p className="ip-profile-muted ip-profile-note stream-unlock-help">
          还没有检测数据。解锁要由节点自己发请求才测得准（浏览器测到的是你的 IP）。站长在主题仓库配置
          <code>KOMARI_URL</code> 与 <code>KOMARI_API_KEY</code> 后，由 GitHub Actions 每 6
          小时经 Komari 远程执行自动检测并写回，做法见 <code>docs/stream-check.md</code>。
        </p>
      )}
    </section>
  );
}

function StreamUnlockRow({ row }: { row: StreamRow }) {
  const label = STREAM_STATUS_LABELS[row.status];
  return (
    <li className="stream-unlock-row">
      <StreamBrandMark id={row.id} name={row.name} />
      <span className="stream-unlock-name">{row.name}</span>
      {row.region && <span className="stream-unlock-region">{row.region}</span>}
      <span className="stream-unlock-status" data-status={row.status}>
        {label}
      </span>
    </li>
  );
}

function StreamBrandMark({ id, name }: { id: StreamServiceId; name: string }) {
  const icon = STREAM_BRAND_ICONS[id];
  if (icon) {
    return (
      <span className="stream-unlock-icon" style={{ "--stream-brand": icon.hex } as CSSProperties} aria-hidden>
        <svg viewBox="0 0 24 24" width="14" height="14" focusable="false">
          <path d={icon.path} fill="currentColor" fillRule={icon.fillRule} />
        </svg>
      </span>
    );
  }
  const fallback = STREAM_FALLBACKS[id];
  return (
    <span
      className="stream-unlock-icon is-letter"
      style={fallback ? ({ "--stream-brand": fallback.hex } as CSSProperties) : undefined}
      aria-hidden
    >
      {fallback?.letter ?? name.charAt(0)}
    </span>
  );
}
