import type { CSSProperties } from "react";
import { useRankMotion } from "./useRankMotion";
import { useBusiestLocations } from "@/features/nodes/hooks/useBusiestLocations";
import { formatByteRateLabel } from "@/utils/format";
import type { BusiestRow } from "./useBusiestRanking";

type Locations = ReturnType<typeof useBusiestLocations>;

interface BusiestListProps {
  rows: readonly BusiestRow[];
  /** 未登录时没有地点数据，传 null。 */
  locations: Locations | null;
}

/** 实时最忙前三名：名称与上下行速率，登录后有数据的节点多一行地点。 */
export function BusiestList({ rows, locations }: BusiestListProps) {
  // HTTP 面板没有同源的地点接口，只能明文跨端口请求；地点真的出现时如实说明。
  const ref = useRankMotion(rows);
  const peak = Math.max(1, ...rows.map((row) => row.netUp + row.netDown));
  const plaintext =
    window.location.protocol !== "https:" &&
    rows.some((row) => locations?.locations[row.uuid]?.length);
  return (
    <section>
      <h2>实时最忙</h2>
      <p>按上下行之和排序，仅统计在线节点</p>
      <ol ref={ref}>
        {rows.map((row) => (
          <li key={row.uuid} data-rank-id={row.uuid} className="tn-row">
            <b title={row.name}>{row.name}</b>
            <strong className="tabular">{formatByteRateLabel(row.netUp + row.netDown)}</strong>
            <span className="tn-track" aria-hidden style={{
              "--up": row.netUp / peak,
              "--total": (row.netUp + row.netDown) / peak,
            } as CSSProperties} />
            <span className="tn-dirs">
              <span className="is-up">↑ {formatByteRateLabel(row.netUp)}</span>
              <span className="is-down">↓ {formatByteRateLabel(row.netDown)}</span>
            </span>
            {locations && <LocationLine uuid={row.uuid} data={locations} />}
          </li>
        ))}
      </ol>
      {plaintext && <p>当前为 HTTP 连接，地点经明文传输</p>}
    </section>
  );
}

/** 没有地点数据时整行省略；明确查询失败时写明，旧数据标出时间。 */
function LocationLine({ uuid, data }: { uuid: string; data: Locations }) {
  const labels = data.locations[uuid];
  if (labels?.length) {
    const age = data.ageLabel(uuid);
    return (
      <small title={data.isError ? "地点服务异常" : undefined}>
        来自 {labels.join("、")}
        {age ? `（${age}的数据）` : ""}
      </small>
    );
  }
  return data.failed.has(uuid) ? <small>地点读取失败</small> : null;
}
