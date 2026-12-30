import * as React from "react";
import { ArrowDown, ArrowUp } from "lucide-react";
import { RatePlot } from "@/features/charts/RatePlot";
import { Gauge } from "@/features/nodes/home/Gauge";
import { RateHistory } from "@/features/nodes/hooks/useDashboard";
import { percentage, resourceLabel } from "@/features/nodes/model/dashboard";
import type { OfflineDisplay } from "@/features/nodes/model/offlineStatus";
import { useLinkedRate } from "@/features/charts/linkedRates";
import { formatByteRate, type ByteRateDisplay } from "@/utils/format";
import type { ReadyCardModel } from "../styledReadings";

const NO_READING = "—";

export function CardMeters({ model }: { model: ReadyCardModel }) {
  const { node, isOffline } = model;
  return (
    <div className="nc-meters">
      <Gauge
        tone="cpu"
        label="CPU"
        value={node.cpuPct}
        detail={`${node.cpu_cores || NO_READING} 核 · 负载 ${node.load1.toFixed(2)}`}
        alarm={!isOffline}
      />
      <Gauge
        tone="ram"
        label="内存"
        value={percentage(node.ramUsed, node.ramTotal)}
        detail={resourceLabel(node.ramUsed, node.ramTotal)}
        alarm={!isOffline}
      />
      <Gauge
        tone="disk"
        label="磁盘"
        value={percentage(node.diskUsed, node.diskTotal)}
        detail={resourceLabel(node.diskUsed, node.diskTotal)}
        alarm={!isOffline}
      />
    </div>
  );
}

interface CardRatesProps {
  model: ReadyCardModel;
  offline: OfflineDisplay | null;
}

/** 实时速率与走势；离线时走势换成最后上报时间。 */
export function CardRates({ model, offline }: CardRatesProps) {
  const { isOffline } = model;
  const samples = React.useContext(RateHistory);
  const point = useLinkedRate(samples?.[model.node.uuid]);
  const upRate = point ? formatByteRate(point.up) : model.upRate;
  const downRate = point ? formatByteRate(point.down) : model.downRate;
  const unavailable = isOffline || point === null;
  return (
    <div className="nc-rates">
      <div className="nc-rate-pair">
        <RateLine rate={unavailable ? null : upRate} up />
        <RateLine rate={unavailable ? null : downRate} />
      </div>
      {isOffline ? (
        <div className="nc-lost" title={offline?.title}>
          <i aria-hidden />
          {offline?.sinceLabel}
        </div>
      ) : (
        <RateTrend model={model} />
      )}
    </div>
  );
}

function RateLine({ rate, up = false }: { rate: ByteRateDisplay | null; up?: boolean }) {
  const Icon = up ? ArrowUp : ArrowDown;
  return (
    <span className="nc-rate">
      <Icon size={16} strokeWidth={2.1} className={up ? "lp-up" : "lp-down"} aria-hidden />
      <span className="sr-only">{up ? "上传" : "下载"}</span>
      <strong>{rate?.value ?? NO_READING}</strong>
      <small>{rate?.unit}</small>
    </span>
  );
}

/** 有历史记录时画带时间的近 1 小时，否则画本次打开后的实时点；加载中只画底线，不拿补零的点冒充走势。 */
export function RateTrend({ model }: { model: ReadyCardModel }) {
  const { node, trafficTrend } = model;
  const samples = React.useContext(RateHistory);
  if (!samples) {
    return <div className="lp-plot is-idle" aria-hidden />;
  }
  const history = samples[node.uuid];
  if (history != null && history.length > 1) {
    return <RatePlot points={history} />;
  }
  const live = trafficTrend.up.map((point, index) => ({
    up: point.value,
    down: trafficTrend.down[index]?.value ?? 0,
    timeMs: index,
  }));
  return <RatePlot points={live} timed={false} />;
}
