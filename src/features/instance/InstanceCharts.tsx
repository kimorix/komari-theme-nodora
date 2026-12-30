import type { ReactNode } from "react";
import { LoadChart } from "@/features/charts/LoadChart";
import { PingChart } from "@/features/charts/PingChart";
import { IpInfoPanel } from "@/features/ip-profile/IpInfoPanel";
import { CopyViewLink } from "./CopyViewLink";
import type { InstanceTab } from "./instanceUrlState";
import { useInstanceView } from "./useInstanceView";

const TABS: Array<{ id: InstanceTab; label: string }> = [
  { id: "load", label: "负载" },
  { id: "ping", label: "Ping" },
  { id: "ip", label: "IP 信息" },
];

interface SegmentedProps<T> {
  label: string;
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  scrollable?: boolean;
}

function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
  scrollable = false,
}: SegmentedProps<T>) {
  return (
    <div
      className={`instance-segmented is-segment${scrollable ? " is-scrollable" : ""}`}
      role="group"
      aria-label={label}
    >
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          data-active={value === option.value ? "true" : "false"}
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** 切走的图表留在页面里只是隐藏，切回来不用重画。 */
function ChartView({ active, children }: { active: boolean; children: ReactNode }) {
  return (
    <div className="instance-chart-view" hidden={!active} aria-hidden={!active}>
      {children}
    </div>
  );
}

/** 详情页图表区：负载 / Ping / IP 信息三个标签页与各自的时间档。 */
export function InstanceCharts({ uuid }: { uuid: string }) {
  const { tab, hours, ranges, available, ipInfo, selectTab, selectRange } = useInstanceView(uuid);

  return (
    <section className="instance-charts" aria-label="历史图表">
      <div className="instance-chart-controls">
        <Segmented
          label="图表类型"
          options={TABS.filter(({ id }) => available[id]).map(({ id, label }) => ({
            value: id,
            label,
          }))}
          value={tab}
          onChange={selectTab}
        />
        <div className="instance-chart-controls-end">
          {tab !== "ip" && (
            <Segmented
              label="时间范围"
              options={ranges[tab]}
              value={hours[tab]}
              onChange={(value) => selectRange(tab, value)}
              scrollable
            />
          )}
          <CopyViewLink />
        </div>
      </div>
      <div className="instance-chart-stage">
        <ChartView active={tab === "load"}>
          <LoadChart uuid={uuid} hours={hours.load} active={tab === "load"} />
        </ChartView>
        <ChartView active={tab === "ping"}>
          {available.ping ? (
            <PingChart uuid={uuid} hours={hours.ping} active={tab === "ping"} />
          ) : null}
        </ChartView>
        <ChartView active={tab === "ip"}>
          {tab === "ip" ? <IpInfoPanel lookups={ipInfo.lookups} /> : null}
        </ChartView>
      </div>
    </section>
  );
}
