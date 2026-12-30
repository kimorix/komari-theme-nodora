import * as React from "react";
import type { ReactNode } from "react";
import { Activity, ChevronRight, History } from "lucide-react";
import { Link } from "react-router";
import { Flag } from "@/components/ui/Flag";
import { useBusiestLocations } from "@/features/nodes/hooks/useBusiestLocations";
import { useToolbarPlacement } from "@/features/nodes/hooks/useToolbarPlacement";
import { useAuth } from "@/hooks/useAuth";
import { useHoverCard } from "@/hooks/useHoverCard";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { formatByteRateLabel } from "@/utils/format";
import { TIGHT_HEADER_QUERY } from "@/utils/mediaQuery";
import { useRankRelay } from "./useRankMotion";
import { BusiestList } from "./BusiestList";
import { useBusiestRanking, type BusiestRow } from "./useBusiestRanking";
import { useTopTraffic, type TopNodeSource, type TopTrafficItem } from "./useTopTraffic";
import "@/features/nodes/home/styles/top-nodes.css";

export type { TopNodeSource } from "./useTopTraffic";

interface TopNodesProps {
  nodes: readonly TopNodeSource[];
  /** 顶栏里一行排开；工具行里两行叠放，整块点开。 */
  placement: "header" | "toolbar";
}

/** 实时最忙与昨日最多：直接显示第一名，悬停或点按看前三名与今日最多。没有数据的项不显示。 */
export function TopNodes({ nodes, placement }: TopNodesProps) {
  const busiest = useBusiestRanking();
  const { yesterday, today } = useTopTraffic(nodes);
  const tight = useMediaQuery(TIGHT_HEADER_QUERY);
  const usage = [yesterday, today].filter((item) => item !== null);
  // 昨日没有数据（如刚接入）时用今日最多顶上，不让入口消失。
  const lead = usage[0];
  if (busiest.length === 0 && !lead) {
    return null;
  }
  if (placement === "toolbar") {
    return (
      <div className="tn is-toolbar">
        <BusiestCard rows={busiest} usage={usage}>
          {busiest[0] && <BusiestReading row={busiest[0]} />}
          {lead && <UsageReading item={lead} />}
          <ChevronRight className="tn-next" size={16} aria-hidden />
        </BusiestCard>
      </div>
    );
  }
  // 顶栏窄时只留一项，昨日最多收进它的卡片。
  const merged = tight && busiest.length > 0;
  return (
    <div className="tn is-header">
      {busiest[0] && (
        <BusiestCard rows={busiest} usage={merged ? usage : []}>
          <BusiestReading row={busiest[0]} />
        </BusiestCard>
      )}
      {lead && !merged && <UsageCard item={lead} usage={usage} />}
    </div>
  );
}

interface ReadingProps {
  live?: boolean;
  label: string;
  name: string;
  value: string;
}

function Reading({ label, name, value, live = false }: ReadingProps) {
  const Icon = live ? Activity : History;
  const [number, unit] = value.split(" ");
  return (
    <span className="tn-reading" data-live={live}>
      <Icon size={16} aria-hidden />
      <span>{label}</span>
      <b title={name}>{name}</b>
      <span className="tabular">{number} <small>{unit}</small></span>
    </span>
  );
}

function BusiestReading({ row }: { row: BusiestRow }) {
  return (
    <Reading
      key={row.uuid}
      live
      label="实时最忙"
      name={row.name}
      value={formatByteRateLabel(row.netUp + row.netDown)}
    />
  );
}

function UsageReading({ item }: { item: TopTrafficItem }) {
  return <Reading label={item.label} name={item.node.name} value={item.total} />;
}

interface BusiestCardProps {
  rows: readonly BusiestRow[];
  /** 一并列在卡片里的用量排行。 */
  usage: readonly TopTrafficItem[];
  children: ReactNode;
}

function BusiestCard({ rows, usage, children }: BusiestCardProps) {
  const { open, rootProps, onButtonClick } = useHoverCard<HTMLDivElement>();
  useToolbarPlacement(rootProps.ref, open);
  const relay = useRankRelay(open, rows[0]?.uuid);
  const { data: me } = useAuth();
  const loggedIn = me?.logged_in === true;
  const uuids = React.useMemo(() => rows.map((row) => row.uuid), [rows]);
  const locations = useBusiestLocations(loggedIn && open, uuids);
  const panelId = React.useId();
  return (
    <div className="tn-item" {...rootProps}>
      <button
        type="button"
        className="tn-trigger"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onButtonClick}
      >
        {children}
      </button>
      <svg ref={relay} className="tn-relay" aria-hidden>
        <path pathLength="100" strokeDasharray="13 110" />
        <path pathLength="100" strokeDasharray=".4 110" />
      </svg>
      {open && (
        <div id={panelId} className="tn-panel" role="group" aria-label="节点排行" tabIndex={-1}>
          {rows.length > 0 && <BusiestList rows={rows} locations={loggedIn ? locations : null} />}
          {usage.length > 0 && <UsageList items={usage} />}
        </div>
      )}
    </div>
  );
}

/** 用量最多的节点：点一下进节点详情，悬停看上下行与今日最多。 */
function UsageCard({ item, usage }: { item: TopTrafficItem; usage: readonly TopTrafficItem[] }) {
  const { open, rootProps, onLinkClick } = useHoverCard<HTMLDivElement>();
  useToolbarPlacement(rootProps.ref, open);
  return (
    <div className="tn-item" {...rootProps}>
      <Link className="tn-trigger" to={detailPath(item)} onClick={onLinkClick}>
        <UsageReading item={item} />
      </Link>
      {open && (
        <div className="tn-panel" role="group" aria-label="用量排行" tabIndex={-1}>
          <UsageList items={usage} />
        </div>
      )}
    </div>
  );
}

function UsageList({ items }: { items: readonly TopTrafficItem[] }) {
  return (
    <section>
      <h2>用量最多</h2>
      {items.map((item) => (
        <Link key={item.label} className="tn-row" to={detailPath(item)}>
          <span className="tn-day">{item.label}</span>
          <Flag region={item.node.region} size={13} />
          <b title={item.node.name}>{item.node.name}</b>
          <strong className="tabular">{item.total}</strong>
          <span className="tn-dirs">{item.dirs}</span>
          {item.note && <small>{item.note}</small>}
        </Link>
      ))}
    </section>
  );
}

function detailPath({ node }: TopTrafficItem): string {
  return `/instance/${encodeURIComponent(node.uuid)}`;
}
