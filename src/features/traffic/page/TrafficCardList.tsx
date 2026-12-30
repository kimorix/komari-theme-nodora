import { Link } from "react-router";
import { CircleAlert } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { InfoTip } from "@/components/ui/InfoTip";
import { formatBytes } from "@/utils/format";
import { DirectionCompare, PeakReading } from "./trafficCells";
import { TrafficDetailPanel, TrafficDetailToggle } from "./TrafficDetailPanel";
import type { TrafficDetail } from "./trafficPageModel";
import type { TrafficListProps } from "./TrafficTable";
import type { TrafficPageData } from "./useTrafficPage";

/** 手机端：每台节点一张卡片。 */
export function TrafficCardList({ data, expandedUuid, onToggle }: TrafficListProps) {
  return (
    <div className="assets-card-list traffic-card-list">
      {data.details.map((detail) => {
        const { node, stat, total } = detail;
        const expanded = expandedUuid === node.uuid;
        const detailId = `traffic-mobile-detail-${node.uuid}`;
        return (
          <article
            className="traffic-node-card"
            key={node.uuid}
            data-empty={!stat.hasSamples || undefined}
          >
            <header className="traffic-node-card-head">
              <Link to={`/instance/${encodeURIComponent(node.uuid)}`} className="assets-node-link">
                <Flag region={node.region} size={12} />
                <span>{node.name}</span>
              </Link>
              <div className="traffic-node-card-actions">
                <strong>{stat.hasSamples ? formatBytes(total) : "无数据"}</strong>
                <TrafficDetailToggle
                  expanded={expanded}
                  controlsId={detailId}
                  onClick={() => onToggle(node.uuid)}
                />
              </div>
            </header>
            {stat.hasSamples && <CardBody detail={detail} data={data} />}
            {expanded && <TrafficDetailPanel id={detailId} samples={data.samplesOf(node.uuid)} />}
          </article>
        );
      })}
    </div>
  );
}

function CardBody({ detail, data }: { detail: TrafficDetail; data: TrafficPageData }) {
  const { stat } = detail;
  return (
    <>
      {/* 今日、昨日同一格式“↑ 上行 · ↓ 下行”，两行共用列轨对齐；涨跌比的是
          “今日 vs 昨日”，所以放在今日那行。 */}
      <div className="traffic-node-card-rows" data-tip-boundary>
        <div className="traffic-node-card-row is-today">
          <span className="traffic-node-card-row-label">今日</span>
          <span className="traffic-node-card-row-up">↑ {formatBytes(stat.trafficUp)}</span>
          <span className="traffic-node-card-row-down">· ↓ {formatBytes(stat.trafficDown)}</span>
          <span className="traffic-node-card-row-end">
            <DirectionCompare detail={detail} nowMs={data.updatedAt} />
          </span>
        </div>
        <YesterdayRow detail={detail} pending={data.yesterdayPending} />
      </div>
      <dl className="traffic-node-card-peaks">
        <div>
          <dt>上行峰值</dt>
          <dd>
            <span className="traffic-peak-value">
              <PeakReading detail={detail} direction="up" />
            </span>
          </dd>
        </div>
        <div>
          <dt>下行峰值</dt>
          <dd>
            <span className="traffic-peak-value">
              <PeakReading detail={detail} direction="down" />
            </span>
          </dd>
        </div>
      </dl>
    </>
  );
}

function YesterdayRow({ detail, pending }: { detail: TrafficDetail; pending: boolean }) {
  const { yesterday } = detail;
  const stat = yesterday?.stat.hasSamples ? yesterday.stat : null;
  return (
    <div className="traffic-node-card-row is-yesterday">
      <span className="traffic-node-card-row-label">昨日</span>
      {stat ? (
        <>
          <span className="traffic-node-card-row-up">↑ {formatBytes(stat.trafficUp)}</span>
          <span className="traffic-node-card-row-down">· ↓ {formatBytes(stat.trafficDown)}</span>
        </>
      ) : (
        <span className="traffic-node-card-row-up traffic-no-data">{pending ? "…" : "—"}</span>
      )}
      <span className="traffic-node-card-row-end is-start">
        {stat && yesterday?.incomplete && (
          <InfoTip
            triggerClassName="traffic-incomplete-mark"
            label="昨日数据不完整，点按查看说明"
            trigger={<CircleAlert size={14} strokeWidth={2.2} aria-hidden />}
          >
            昨日数据不完整：该节点昨天有一段时间没上报，昨日数值偏小，这里的涨跌仅供参考；总览对比已排除它。
          </InfoTip>
        )}
      </span>
    </div>
  );
}
