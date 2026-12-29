import { CircleAlert } from "lucide-react";
import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import { formatBytes } from "@/utils/format";
import { rowTrafficView } from "./rowTraffic";
import type { RowTraffic } from "./useListTraffic";

interface ListTrafficTableProps {
  model: ReadyCardModel;
  /** 流量配额已用百分比。 */
  quota: string;
  daily: RowTraffic;
}

/**
 * 流量列：累计 / 当期 / 今日 / 昨日 四行 × 标签 · 上行 · 下行 · 附注 四列对齐的小表，单行不换行。
 * 附注列：累计行放配额占比，今日行放较昨日对比，昨日不完整时标签旁一个小图标（title 说明）。
 * 累计是 vnstat 真累计（cumulativeUp/cumulativeDown），当期是本计费周期用量
 * （node.trafficUp/trafficDown），两者不能混用。
 */
export function ListTrafficTable({ model, quota, daily }: ListTrafficTableProps) {
  const { node, traffic } = model;
  const { today, yesterday, yesterdayReady, incomplete, compare } = rowTrafficView(daily);
  const failed = daily.yesterdayFailed && !yesterdayReady;
  return (
    <div className="node-list-traffic-table">
      <span className="node-list-traffic-label">累计</span>
      <span className="node-list-traffic-num">{formatBytes(node.cumulativeUp)}</span>
      <span className="node-list-traffic-num">{formatBytes(node.cumulativeDown)}</span>
      <span
        className="node-list-traffic-extra"
        style={{ color: traffic.color }}
        title="流量配额已用"
      >
        {quota}
      </span>

      <span className="node-list-traffic-label">当期</span>
      <span className="node-list-traffic-num">{formatBytes(node.trafficUp)}</span>
      <span className="node-list-traffic-num">{formatBytes(node.trafficDown)}</span>
      <span className="node-list-traffic-extra" />

      <span className="node-list-traffic-label">今日</span>
      <span className="node-list-traffic-num">{today.up}</span>
      <span className="node-list-traffic-num">{today.down}</span>
      <span className="node-list-traffic-extra">{compare}</span>

      <span className="node-list-traffic-label">
        昨日
        {incomplete && (
          <span
            className="node-list-traffic-warn"
            title="昨日采样覆盖不足一整天，数据不完整，仅供参考"
            aria-label="昨日数据不完整，仅供参考"
            role="img"
          >
            <CircleAlert size={10} strokeWidth={2.4} aria-hidden />
          </span>
        )}
      </span>
      <span
        className="node-list-traffic-num is-muted"
        title={failed ? "昨日流量查询失败，不是该节点无流量" : undefined}
      >
        {failed ? "查询失败" : yesterday.up}
      </span>
      <span className="node-list-traffic-num is-muted">{yesterday.down}</span>
      <span className="node-list-traffic-extra" />
    </div>
  );
}
