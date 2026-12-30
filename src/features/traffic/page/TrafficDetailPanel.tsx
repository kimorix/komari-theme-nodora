import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Spinner } from "@/components/feedback/Spinner";
import type { TodayTrafficSample } from "@/features/traffic/model/trafficStats";

const TrafficRateChart = React.lazy(() =>
  import("@/features/traffic/TrafficRateChart").then((module) => ({
    default: module.TrafficRateChart,
  })),
);

interface TrafficDetailToggleProps {
  expanded: boolean;
  controlsId: string;
  onClick: () => void;
}

export function TrafficDetailToggle({ expanded, controlsId, onClick }: TrafficDetailToggleProps) {
  return (
    <button
      type="button"
      className="traffic-detail-toggle"
      aria-expanded={expanded}
      aria-controls={controlsId}
      onClick={onClick}
    >
      详情
      <ChevronDown size={13} strokeWidth={2.2} aria-hidden />
    </button>
  );
}

/** 展开后的本日上下行曲线；图表分包在第一次展开时才加载。 */
export function TrafficDetailPanel({ id, samples }: { id: string; samples: TodayTrafficSample[] }) {
  return (
    <section id={id} className="traffic-detail-panel" aria-label="本日网络上下行明细">
      <header className="traffic-detail-head">
        <strong>本日网络上下行</strong>
        <span>{samples.length} 个采样</span>
      </header>
      {samples.length === 0 ? (
        <div className="traffic-detail-empty">本日暂无速率采样</div>
      ) : (
        <React.Suspense
          fallback={
            <div className="traffic-chart-loading">
              <Spinner size={18} />
            </div>
          }
        >
          <TrafficRateChart samples={samples} />
        </React.Suspense>
      )}
    </section>
  );
}
