// 清爽 / 数据风格卡片共用的小部件（DESIGN.md §4.1–§4.3）。
// 数据与格式化一律来自 useNodeCardModel / format.ts / offlineStatus.ts，与经典卡同源；这里只管“皮肤”：
// - 条、柱用纯 DOM（宽 / 高百分比），没有 canvas，不需要 redrawKey；颜色走 CSS 变量，单色指标与
//   自定义指标色（改的都是 --progress-*）自动生效；
// - 可点的东西（24h 按钮、今日流量、V4/V6、路线）直接复用经典卡的同一个组件，入口与弹层全站一致。
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import * as React from "react";
import type { CSSProperties, ReactNode } from "react";
import "@/features/nodes/cards/styles/styled-cards.css";
import "@/features/nodes/cards/styles/styled-cards-data.css";
import "@/features/nodes/cards/styles/styled-list-data.css";
import { NavLink } from "react-router";
import { clsx } from "clsx";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { useUptimeSummary } from "@/features/nodes/hooks/useUptimeSummary";
import { useInViewOnce } from "@/hooks/useInViewOnce";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { resolveLastSeenAt } from "@/features/nodes/model/offlineStatus";
import {
  inkVar,
  latencyHeatColor,
  lossInkTone,
  usageInkTone,
} from "@/features/nodes/model/metricTone";
import { formatBytes } from "@/utils/format";
import type { PingOverviewBucket, TrafficTrendSample } from "@/types/komari";
import { formatPercentValue, joinTagTitle } from "./nodeCardShared";

export type StyledCardModel = ReturnType<typeof useNodeCardModel>;

/** 网格里所有卡片共用的入参。 */
export interface StyledCardProps {
  uuid: string;
  showTodayTraffic: boolean;
  showCosts: boolean;
}

/** 新风格卡片的公共数据：模型、离线文案、24h 可用率（进视口才请求）、今日流量。 */
export function useStyledCard(uuid: string, { includeMultiPing = true, todayTraffic = true } = {}) {
  const themeSettings = useThemeSettings();
  const model = useNodeCardModel(uuid, { includeMultiPing });
  const showUptimeBadge = themeSettings.isReady && themeSettings.showUptimeBadge;
  const [cardRef, inView] = useInViewOnce<HTMLElement>(showUptimeBadge);
  const nodeOffline = model.node?.online === false;
  const offline = useOfflineDisplay(nodeOffline, model.node?.updatedAt);
  const uptime = useUptimeSummary(
    uuid,
    showUptimeBadge && inView,
    nodeOffline ? resolveLastSeenAt(model.node?.updatedAt) : null,
  );
  const today = useNodeTodayTraffic(uuid, todayTraffic);
  const todayStat = today.stat?.hasSamples ? today.stat : null;
  const todayLabel = todayStat ? formatBytes(todayStat.trafficUp + todayStat.trafficDown) : null;
  return {
    themeSettings,
    model,
    offline,
    uptime: showUptimeBadge ? uptime : null,
    cardRef,
    todayLabel,
    showConnections: themeSettings.isReady && themeSettings.showConnections,
  };
}

export function NameLink({ uuid, name, className }: { uuid: string; name: string; className?: string }) {
  return (
    <NavLink viewTransition to={`/instance/${encodeURIComponent(uuid)}`} className={clsx("sc-name", className)} title={name}>
      {name}
    </NavLink>
  );
}

export function StatusDot({ offline }: { offline: boolean }) {
  return <span className={clsx("sc-dot", offline && "is-off")} aria-hidden />;
}

/** 横条：fraction 0–1；离线时灰化。 */
export const Bar = React.memo(function Bar({
  fraction,
  color,
  stale,
  className,
}: {
  fraction: number;
  color: string;
  stale?: boolean;
  className?: string;
}) {
  const pct = Math.max(1.5, Math.min(100, fraction * 100));
  return (
    <span className={clsx("sc-bar", stale && "is-stale", className)} aria-hidden>
      <i style={{ width: `${pct}%`, "--c": color } as CSSProperties} />
    </span>
  );
});

/** 竖柱（迷你数据风格的“天际线”）。 */
export const Tube = React.memo(function Tube({ fraction, color, stale }: { fraction: number; color: string; stale?: boolean }) {
  const pct = Math.max(4, Math.min(100, fraction * 100));
  return (
    <span className={clsx("sc-tube", stale && "is-stale")} aria-hidden>
      <i style={{ height: `${pct}%`, "--c": color } as CSSProperties} />
    </span>
  );
});

/** 流量额度条：整条热度渐变固定铺满，按用量露出（与大卡 / 小卡同一色谱 --traffic-heat-spectrum）。 */
// 无上限节点不再单独分支：fraction 为 0，与“有上限、用量为 0”的节点画法完全相同。
export const QuotaBar = React.memo(function QuotaBar({ fraction, stale }: { fraction: number; stale?: boolean }) {
  const f = Math.max(0.012, Math.min(1, fraction));
  return (
    <span className={clsx("sc-bar sc-quota", stale && "is-stale")} aria-hidden>
      <i style={{ width: `${f * 100}%`, backgroundSize: `${(1 / f) * 100}% 100%` }} />
    </span>
  );
});

/** 实时速率小折线：只画最近的点，没有数据时是一条虚线。 */
export const Spark = React.memo(function Spark({ samples, color }: { samples: readonly TrafficTrendSample[]; color: string }) {
  const values = samples.map((s) => s.value).filter((v) => Number.isFinite(v));
  if (values.length < 2) {
    return (
      <svg className="sc-spark" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden>
        <line x1="0" y1="15" x2="100" y2="15" stroke="var(--progress-bg)" strokeWidth="2" strokeDasharray="3 3" />
      </svg>
    );
  }
  const max = Math.max(...values) || 1;
  const pts = values.map((v, i) => `${((i / (values.length - 1)) * 100).toFixed(2)},${(16 - (v / max) * 13).toFixed(2)}`).join(" ");
  return (
    <svg className="sc-spark" viewBox="0 0 100 18" preserveAspectRatio="none" aria-hidden>
      <polyline points={`0,18 ${pts} 100,18`} fill={`color-mix(in srgb, ${color} 14%, transparent)`} stroke="none" />
      <polyline points={pts} fill="none" stroke={color} strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
    </svg>
  );
});

/** 延迟小柱：每格高度按延迟、颜色按延迟档（图形色）；没有样本的格子画成浅灰短柱。 */
export const PingBars = React.memo(function PingBars({ buckets }: { buckets: readonly PingOverviewBucket[] }) {
  const values = buckets.map((b) => b.value).filter((v): v is number => v != null);
  const max = (values.length ? Math.max(...values) : 1) * 1.05 || 1;
  if (buckets.length === 0) {
    return <span className="sc-pingbars is-empty" aria-hidden />;
  }
  return (
    <span className="sc-pingbars" aria-hidden>
      {buckets.map((b) => (
        <i
          key={b.index}
          style={{
            height: b.value == null ? "30%" : `${30 + (b.value / max) * 70}%`,
            background: b.value == null ? "var(--progress-bg)" : latencyHeatColor(b.value),
          }}
        />
      ))}
    </span>
  );
});

/** 百分比读数：≥75 提醒 / ≥90 严重的墨色；离线灰化。单位小一号。 */
export function Pct({ value, stale, unit = true }: { value: number; stale?: boolean; unit?: boolean }) {
  const tone = stale ? null : usageInkTone(value);
  return (
    <b className={clsx("sc-num", stale && "is-stale")} style={tone ? { color: inkVar(tone) } : undefined}>
      {formatPercentValue(value)}
      {unit && <small>%</small>}
    </b>
  );
}

export function LossText({ loss }: { loss: number | null }) {
  if (loss == null || !Number.isFinite(loss)) {
    return <b className="sc-num is-muted">—</b>;
  }
  return (
    <b className="sc-num" style={{ color: inkVar(lossInkTone(loss)) }}>
      {loss.toFixed(loss >= 10 ? 0 : 1)}%
    </b>
  );
}

/** 离线说明条（大卡 / 摘要专用）：最后上报 · 查看历史 →。 */
export function StaleNote({ uuid, lastSeen }: { uuid: string; lastSeen: string | null }) {
  if (!lastSeen) {
    return null;
  }
  return (
    <div className="sc-stale-note">
      <span>
        最后上报 <b className="tabular">{lastSeen}</b> · 以下为最后已知值
      </span>
      <NavLink viewTransition to={`/instance/${encodeURIComponent(uuid)}`}>查看历史 →</NavLink>
    </div>
  );
}

export function SectionHead({ title, aside, asideTone }: { title: string; aside?: ReactNode; asideTone?: "warn" }) {
  return (
    <div className="sc-sect">
      <span className="sc-eyebrow">{title}</span>
      <span className="sc-sect-line" aria-hidden />
      {aside && <span className={clsx("sc-sect-aside", asideTone === "warn" && "is-warn")}>{aside}</span>}
    </div>
  );
}

/** 三网（或单条 Ping）统一成同一形状，供数据风格逐行渲染。 */
export interface PingRow {
  key: string;
  label: string;
  short: string;
  latency: number | null;
  loss: number | null;
  buckets: readonly PingOverviewBucket[];
}

const CARRIERS: readonly (readonly [RegExp, string])[] = [
  [/电信|telecom/i, "电信"],
  [/联通|unicom/i, "联通"],
  [/移动|mobile|cmcc/i, "移动"],
];

/** 线路名里的运营商；认不出时为空串。 */
export function carrierName(label: string): string {
  return CARRIERS.find(([pattern]) => pattern.test(label))?.[1] ?? "";
}

/**
 * 三网一字简称——全站唯一实现，所有视图 × 风格（含 pingRowsOf 的 row.short）都走这里。
 * 显示名里含运营商名（中英文）就取对应单字：“杭州电信”“中国电信”“上海 Telecom”→“电”；
 * 认不出时取首字符（按码点，不拆代理对），空串返回空串。
 * 只认运营商名，不认 CN2/9929 这类线路代号：代号不等于运营商名，留给站长自定义显示名。
 */
export function carrierShort(label: string): string {
  return Array.from(carrierName(label) || label.trim())[0] ?? "";
}

export function pingRowsOf(model: StyledCardModel): PingRow[] {
  if (!model.node) {
    return [];
  }
  if (model.homepagePingLines.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
    return model.homepagePingLines.map((line) => ({
      key: String(line.taskId),
      label: line.taskName,
      short: carrierShort(line.taskName),
      latency: line.lastValue,
      loss: line.loss,
      buckets: line.buckets,
    }));
  }
  if (!model.shouldRenderPingBars) {
    return [];
  }
  return [
    {
      key: "single",
      label: "延迟",
      short: "延",
      latency: model.ping.lastValue,
      loss: model.ping.loss,
      buckets: model.pingBuckets,
    },
  ];
}

/** 几行里丢包最重的那条（用于“移动丢包 2.4%”这种一句话摘要）。 */
export function worstLoss(rows: readonly PingRow[]): PingRow | null {
  let worst: PingRow | null = null;
  for (const row of rows) {
    if (row.loss == null) {
      continue;
    }
    if (!worst || (worst.loss ?? 0) < row.loss) {
      worst = row;
    }
  }
  return worst;
}

export function Ms({ value, stale }: { value: number | null; stale?: boolean }) {
  if (value == null || stale) {
    return <b className="sc-num is-muted">—</b>;
  }
  return (
    <b className="sc-num">
      {Math.round(value)}
      <small>ms</small>
    </b>
  );
}

/**
 * 标签胶囊：最多露 max 个，其余收成“+N”；完整列表挂在 title 上，信息量与经典的 tag lane 一致
 *（经典靠裁剪 + tooltip，这里显式计数）。
 */
export function TagChips({ tags, max }: { tags: readonly { label: string; color: string }[]; max: number }) {
  if (tags.length === 0) {
    return null;
  }
  const shown = tags.slice(0, max);
  const rest = tags.length - shown.length;
  return (
    <span className="sc-tags" title={joinTagTitle([...tags])}>
      {shown.map((tag, i) => (
        <span key={`${tag.label}-${i}`} className="sc-tag" data-tag={tag.color}>
          {tag.label}
        </span>
      ))}
      {rest > 0 && <span className="sc-tag sc-tag-more">+{rest}</span>}
    </span>
  );
}
