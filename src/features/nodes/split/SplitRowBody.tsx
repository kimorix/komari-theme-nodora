// 分栏左侧列表行的清爽 / 数据皮肤（经典行仍在 NodeSplitView.SplitRow 里）。
// 外壳（listbox option / 手机按钮、选中、灰化）由 SplitRow 统一负责，这里只画格子；
// 数据都由 SplitRow 从 useNodeCardModel / useUptimeSummary 取好传进来，与经典行同源。
import { clsx } from "clsx";
import "@/features/nodes/cards/styled-cards-entry";
import { ChevronRight } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { formatCompactBytes } from "@/utils/format";
import { inkVar, uptimeInkTone, usageInkTone } from "@/features/nodes/model/metricTone";
import { uptimeCell } from "@/features/nodes/model/styledViews";
import { formatPercentValue } from "@/features/nodes/cards/nodeCardShared";
import type { StyledCardModel } from "@/features/nodes/cards/shared";

type SplitNode = NonNullable<StyledCardModel["node"]>;

export interface SplitRowBodyProps {
  node: SplitNode;
  subtitle: string;
  offline: boolean;
  offlineBadge: string | null;
  lastSeenLabel: string | null;
  uptimePct: number | null;
  mobile: boolean;
}

function PctText({ value, className }: { value: number; className?: string }) {
  const tone = usageInkTone(value);
  return (
    <b className={clsx("sc-num", className)} style={tone ? { color: inkVar(tone) } : undefined}>
      {formatPercentValue(value)}
      <small>%</small>
    </b>
  );
}

function UptimeText({ pct, className }: { pct: number | null; className?: string }) {
  const cell = uptimeCell(pct);
  return (
    <span
      className={clsx("sc-num nsr-up", className)}
      style={pct != null ? { color: inkVar(uptimeInkTone(pct)) } : undefined}
      title="24 小时可用率"
    >
      {cell.text}
      {cell.unit && <small>{cell.unit}</small>}
    </span>
  );
}

function MiniBar({ pct }: { pct: number }) {
  return (
    <span className="nsr-bar" aria-hidden>
      <i style={{ width: `${Math.max(2, Math.min(100, pct))}%` }} />
    </span>
  );
}

/**
 * 清爽行（设计稿 md · clean）：两行。名称独占第一行（旗 + 名，不带装饰图标）；
 * 第二行地区 + CPU 细条 / 数字 + ↑↓ 速率（文字箭头）；24h 可用率跨两行右对齐。
 */
export function SplitRowCleanBody({ node, subtitle, offline, offlineBadge, lastSeenLabel, uptimePct, mobile }: SplitRowBodyProps) {
  return (
    <>
      <span className={clsx("node-split-dot", offline && "is-off")} aria-hidden />
      <span className="nsr-main">
        <span className="nsr-l1">
          <Flag region={node.region} size={14} decorative />
          <span className="nsr-name" title={node.name}>{node.name}</span>
        </span>
        <span className="nsr-l2">
          {!mobile && <span className="nsr-sub">{subtitle}</span>}
          {offline ? (
            <span className="nsr-off">
              {offlineBadge ?? "离线"}
              {mobile && lastSeenLabel && <span className="nsr-dim"> · 最后 {lastSeenLabel}</span>}
            </span>
          ) : (
            <span className="nsr-metrics">
              <MiniBar pct={node.cpuPct} />
              <PctText value={node.cpuPct} />
              <span className="nsr-rate"><em className="cc-up">↑</em>{formatCompactBytes(node.netUp)}</span>
              <span className="nsr-rate"><em className="cc-dn">↓</em>{formatCompactBytes(node.netDown)}</span>
            </span>
          )}
        </span>
      </span>
      <UptimeText pct={uptimePct} />
      {mobile && <ChevronRight size={16} className="node-split-chev" aria-hidden />}
    </>
  );
}

/**
 * 数据行（设计稿 md · data）：单行 38px 账本，列宽与表头同一网格：
 * 名称 | CPU（数字 + 发丝条）| 内存 | ↓ 下行 | 24h。离线行把中间三列合成“离线 3h11m · 最后 hh:mm”。
 * 手机去掉内存列，保留 CPU / 下行 / 24h。
 */
export function SplitRowDataBody({ node, offline, offlineBadge, lastSeenLabel, uptimePct, mobile }: SplitRowBodyProps) {
  return (
    <>
      <span className={clsx("node-split-dot", offline && "is-off")} aria-hidden />
      <span className="nsr-l1">
        <Flag region={node.region} size={14} decorative />
        <span className="nsr-name" title={node.name}>{node.name}</span>
      </span>
      {offline ? (
        <span className="nsr-offcell">
          <b>{offlineBadge ?? "离线"}</b>
          {!mobile && lastSeenLabel && <span className="nsr-dim">最后 {lastSeenLabel}</span>}
        </span>
      ) : (
        <>
          <span className="nsr-cpu">
            <PctText value={node.cpuPct} />
            <MiniBar pct={node.cpuPct} />
          </span>
          {!mobile && (
            <span className="nsr-mem">
              <PctText value={node.ramPct} />
            </span>
          )}
          <span className="nsr-dn sc-num">
            <em className="cc-dn">↓</em>
            {formatCompactBytes(node.netDown)}
          </span>
        </>
      )}
      <UptimeText pct={uptimePct} />
      {mobile && <ChevronRight size={15} className="node-split-chev" aria-hidden />}
    </>
  );
}
