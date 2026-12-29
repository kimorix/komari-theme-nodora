import { Link } from "react-router";
import { Info } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { InfoTip } from "@/components/ui/InfoTip";
import { CompareCell, PeakCell, TodayCell, YesterdayCell } from "./trafficCells";
import { TrafficDetailPanel, TrafficDetailToggle } from "./TrafficDetailPanel";
import type { TrafficDetail } from "./trafficPageModel";
import type { TrafficPageData } from "./useTrafficPage";

export interface TrafficListProps {
  data: TrafficPageData;
  /** 展开曲线的节点；同时只展开一台。 */
  expandedUuid: string | null;
  onToggle: (uuid: string) => void;
}

const COLUMN_COUNT = 7;

/** 桌面表格。固定布局：节点列定宽，五个数值列平分剩余宽度，操作列定宽，列宽不随内容长短跳。 */
export function TrafficTable({ data, expandedUuid, onToggle }: TrafficListProps) {
  return (
    <div className="assets-table-wrap traffic-table-wrap" data-tip-boundary>
      <table className="assets-table traffic-table">
        <colgroup>
          <col className="traffic-col-node" />
          <col />
          <col />
          <col />
          <col />
          <col />
          <col className="traffic-col-action" />
        </colgroup>
        <TableHead basisText={data.basisText} />
        <tbody>
          {data.details.map((detail) => (
            <TrafficRow
              key={detail.node.uuid}
              detail={detail}
              data={data}
              expanded={expandedUuid === detail.node.uuid}
              onToggle={onToggle}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TableHead({ basisText }: { basisText: string }) {
  return (
    <thead>
      <tr>
        <th scope="col">
          <span>节点</span>
        </th>
        <th scope="col" data-numeric>
          <span>今日流量</span>
        </th>
        <th scope="col" data-numeric>
          <span>昨日全天</span>
        </th>
        <th scope="col" data-numeric>
          <span className="traffic-th-tip">
            较昨日同时段
            <InfoTip
              triggerClassName="traffic-th-tip-trigger"
              label="较昨日同时段的口径说明"
              trigger={<Info size={12} strokeWidth={2.2} aria-hidden />}
            >
              {basisText}。昨日数据不完整的节点不作对比；00:30 前采样太少不显示。
            </InfoTip>
          </span>
        </th>
        <th scope="col" data-numeric>
          <span>上行峰值</span>
        </th>
        <th scope="col" data-numeric>
          <span>下行峰值</span>
        </th>
        <th scope="col" data-action>
          <span>
            <span className="sr-only">操作</span>
          </span>
        </th>
      </tr>
    </thead>
  );
}

interface TrafficRowProps {
  detail: TrafficDetail;
  data: TrafficPageData;
  expanded: boolean;
  onToggle: (uuid: string) => void;
}

function TrafficRow({ detail, data, expanded, onToggle }: TrafficRowProps) {
  const { node, stat } = detail;
  const detailId = `traffic-detail-${node.uuid}`;
  return (
    <>
      <tr data-empty={!stat.hasSamples || undefined} data-expanded={expanded || undefined}>
        <td className="traffic-node-cell">
          <Link
            to={`/instance/${encodeURIComponent(node.uuid)}`}
            className="assets-node-link"
            title={node.name}
          >
            <Flag region={node.region} size={14} />
            <span>{node.name}</span>
          </Link>
        </td>
        <td data-numeric>
          <TodayCell {...detail} />
        </td>
        <td data-numeric>
          <YesterdayCell detail={detail} pending={data.yesterdayPending} />
        </td>
        <td data-numeric>
          <CompareCell detail={detail} nowMs={data.updatedAt} />
        </td>
        <td data-numeric>
          <PeakCell detail={detail} direction="up" />
        </td>
        <td data-numeric>
          <PeakCell detail={detail} direction="down" />
        </td>
        <td data-action>
          <TrafficDetailToggle
            expanded={expanded}
            controlsId={detailId}
            onClick={() => onToggle(node.uuid)}
          />
        </td>
      </tr>
      {expanded && (
        <tr className="traffic-detail-row">
          <td colSpan={COLUMN_COUNT}>
            <TrafficDetailPanel id={detailId} samples={data.samplesOf(node.uuid)} />
          </td>
        </tr>
      )}
    </>
  );
}
