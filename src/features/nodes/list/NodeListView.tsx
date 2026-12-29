import "@/features/nodes/list/styles/node-list.css";
import { ArrowDown, ArrowUp } from "lucide-react";
import { NodeListRow } from "./NodeListRow";
import { useListTraffic, type NodeListProps } from "./useListTraffic";

/** 列表 · 经典风格：一张可横向滚动的表，整行是去详情页的链接。 */
export function NodeListView({ uuids, showCosts, hiddenUuids }: NodeListProps) {
  const trafficOf = useListTraffic(uuids);
  return (
    <div className="node-list-scroll">
      <div className="node-list">
        <div className="node-list-row node-list-head" aria-hidden>
          <div className="node-list-cell node-list-node">节点</div>
          <div className="node-list-cell col-os">系统</div>
          <div className="node-list-cell col-metric">CPU</div>
          <div className="node-list-cell col-metric">内存</div>
          <div className="node-list-cell col-metric">磁盘</div>
          <div className="node-list-cell col-load">负载</div>
          <div className="node-list-cell col-live">实时</div>
          <div className="node-list-cell col-traffic">
            <span className="node-list-traffic-head">
              <span>流量</span>
              <span className="is-num">
                <ArrowUp size={10} strokeWidth={2.4} aria-hidden />
                上行
              </span>
              <span className="is-num">
                <ArrowDown size={10} strokeWidth={2.4} aria-hidden />
                下行
              </span>
              <span />
            </span>
          </div>
          <div className="node-list-cell col-net">网络</div>
          <div className="node-list-cell col-life">在线 / 到期</div>
        </div>
        {uuids.map((uuid) => (
          <NodeListRow
            key={uuid}
            uuid={uuid}
            showCosts={showCosts}
            dimmed={hiddenUuids.has(uuid)}
            {...trafficOf(uuid)}
          />
        ))}
      </div>
    </div>
  );
}
