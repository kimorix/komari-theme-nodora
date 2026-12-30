import * as React from "react";
import { clsx } from "clsx";
import { Unplug, WifiOff } from "lucide-react";
import { useMetricColorsVersion } from "@/features/nodes/hooks/appliedPalette";
import { latencyInkTone, lossInkTone } from "@/features/nodes/model/metricTone";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { describeLine, describeMissing } from "@/features/ping/pingLineText";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { QualityBars } from "@/features/ping/QualityBars";
import { usePreferences } from "@/hooks/usePreferences";
import type { HomepagePingDisplayLine, PingOverviewBucket } from "@/types/komari";
import {
  hasStalePing,
  PING_STALE_TITLE,
  pingMetricOf,
  pingQualityOf,
  type PingKind,
  type PingQuality,
} from "../pingQuality";
import type { ReadyCardModel } from "../styledReadings";

const BAR_HEIGHT = 9;
/** 丢包到这个比例，延迟数字用提醒色；具体丢包率在标题提示与状态文字里。 */
const LOUD_LOSS_PCT = 1;

/** 线路延迟：配了三网时三列，否则是单条线路的延迟与丢包。 */
export function CardPings({ model }: { model: ReadyCardModel }) {
  if (model.isOffline) {
    return (
      <PingNote>
        <WifiOff size={16} aria-hidden />
        离线期间暂无延迟数据
      </PingNote>
    );
  }
  const lines = model.homepagePingLines;
  if (lines.length === HOMEPAGE_MULTI_PING_TASK_COUNT) {
    return (
      <div className="nc-pings" role="group" aria-label="三网延迟">
        {lines.map((line) => (
          <CarrierCell key={line.taskId} line={line} />
        ))}
      </div>
    );
  }
  if (!model.shouldRenderPingBars) {
    return (
      <PingNote>
        <Unplug size={15} aria-hidden />
        未配置线路监测
      </PingNote>
    );
  }
  return <SingleLine {...pingQualityOf(model)} />;
}

function PingNote({ children }: { children: React.ReactNode }) {
  return <div className="nc-pings is-empty">{children}</div>;
}

const CarrierCell = React.memo(function CarrierCell({ line }: { line: HomepagePingDisplayLine }) {
  const { lastValue, loss } = line;
  const lossy = loss != null && loss >= LOUD_LOSS_PCT;
  const missing =
    line.isAssigned === false ? "未绑定" : describeMissing(line.loadState, "full", "无样本");
  return (
    <PingCell
      kind="latency"
      label={line.taskName}
      value={lastValue == null ? null : String(Math.round(lastValue))}
      unit="ms"
      missing={missing}
      loud={lossy || (lastValue != null && latencyInkTone(lastValue) !== "ok")}
      buckets={line.buckets}
      title={describeLine(line)}
    />
  );
});

/** 只含约 60 秒才变一次的字段，不随每秒的指标刷新重渲染。 */
const SingleLine = React.memo(function SingleLine(quality: PingQuality) {
  const { ping } = quality;
  const loud: Record<PingKind, boolean> = {
    latency: ping.lastValue != null && latencyInkTone(ping.lastValue) !== "ok",
    loss: ping.loss != null && lossInkTone(ping.loss) !== "ok",
  };
  return (
    <div
      className="nc-pings is-single"
      role="group"
      aria-label="延迟与丢包"
      title={hasStalePing(quality) ? PING_STALE_TITLE : undefined}
    >
      {(["latency", "loss"] as const).map((kind) => {
        const { label, value, unit, empty } = pingMetricOf(quality, kind);
        return (
          <PingCell
            key={kind}
            kind={kind}
            label={label}
            value={value}
            unit={unit}
            missing={empty.text}
            loud={loud[kind]}
            buckets={quality.pingBuckets}
            keyboardAccessible
          />
        );
      })}
    </div>
  );
});

interface PingCellProps {
  kind: PingKind;
  label: string;
  value: string | null;
  unit: string;
  /** 没有数值时的说明。 */
  missing: string;
  /** 偏高或有丢包：数字用提醒色。 */
  loud: boolean;
  buckets: PingOverviewBucket[];
  title?: string;
  keyboardAccessible?: boolean;
}

function PingCell({
  kind,
  label,
  value,
  unit,
  missing,
  loud,
  buckets,
  title,
  keyboardAccessible,
}: PingCellProps) {
  const { resolvedAppearance } = usePreferences();
  const redrawKey = `${resolvedAppearance}:${useMetricColorsVersion()}`;
  const [index, setIndex] = React.useState<number | null>(null);
  const bucket = index == null ? null : buckets[index];
  const Bars = kind === "latency" ? LatencyBars : QualityBars;
  return (
    <div className={clsx("nc-ping", loud && "is-loud")} title={title}>
      <div>
        <span>{label}</span>
        <b>
          {value ?? missing}
          {value != null && <small>{unit}</small>}
        </b>
      </div>
      <span className="nc-bars">
        <Bars
          buckets={buckets}
          redrawKey={redrawKey}
          height={BAR_HEIGHT}
          onHoverIndex={setIndex}
          keyboardAccessible={keyboardAccessible}
        />
        <HealthBucketTooltip
          text={bucket ? formatHealthBucketTooltip(bucket, kind) : null}
          index={index}
          count={buckets.length}
        />
      </span>
    </div>
  );
}
