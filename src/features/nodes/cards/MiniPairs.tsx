import type { ReactNode } from "react";
import { useNodeTodayTraffic } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useNodeYesterdayTraffic } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import { yesterdayUsage } from "@/features/traffic/model/yesterdayUsage";
import { formatBytes } from "@/utils/format";
import { NumUnit } from "./cleanShared";
import { Count, type ReadyCardModel } from "./styledReadings";
import "@/features/nodes/cards/styles/mini-pairs.css";

interface PairProps {
  label: ReactNode;
  title?: string;
  children: ReactNode;
}

/** 迷你卡的一格：左边名称、右边读数；放进 .mini-pairs 里两列对齐。 */
export function Pair({ label, title, children }: PairProps) {
  return (
    <span title={title}>
      <span>{label}</span>
      {children}
    </span>
  );
}

/** 今日与昨日用量；没有采样的那项不显示。 */
export function DayPairs({ uuid }: { uuid: string }) {
  const { stat } = useNodeTodayTraffic(uuid, true);
  const yesterday = yesterdayUsage(useNodeYesterdayTraffic(uuid, true));
  return (
    <>
      {stat?.hasSamples && (
        <Pair label="今日">
          <NumUnit text={formatBytes(stat.trafficUp + stat.trafficDown)} />
        </Pair>
      )}
      {yesterday && (
        <Pair label="昨日" title={yesterday.hint}>
          <NumUnit text={yesterday.text} />
        </Pair>
      )}
    </>
  );
}

export function ConnectionPairs({ model }: { model: ReadyCardModel }) {
  const { node, isOffline } = model;
  return (
    <>
      <Pair label="TCP" title="TCP 连接数">
        <Count value={node.connectionsTcp} stale={isOffline} />
      </Pair>
      <Pair label="UDP" title="UDP 连接数">
        <Count value={node.connectionsUdp} stale={isOffline} />
      </Pair>
    </>
  );
}
