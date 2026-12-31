import { ONLINE_STATUS_LABELS, onlineStatus } from "@/features/nodes/model/onlineStatus";
import * as React from "react";
import { Search } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { resolveOsInfo } from "@/utils/osInfo";
import { OfflineBadge } from "@/features/nodes/badges/OfflineBadge";
import { UptimeBadge } from "@/features/nodes/badges/UptimeBadge";
import { useStyledCard } from "@/features/nodes/hooks/useStyledCard";
import { pingRowsOf, type PingRow } from "@/features/nodes/cards/shared";
import { HealthBucketTooltip } from "@/features/ping/HealthBucketTooltip";
import { LatencyBars } from "@/features/ping/LatencyBars";
import { formatHealthBucketTooltip } from "@/features/ping/pingBucketText";
import { useDarkDepthVersion } from "@/features/nodes/hooks/darkDepth";
import { useAppearance } from "@/hooks/useAppearance";
import { useHomepagePingOverview } from "@/features/nodes/hooks/useHomepagePingOverview";
import { useHomeNodeSummaries } from "@/hooks/useNode";
import { useRateHistory, useResources } from "@/features/nodes/hooks/useDashboard";
import { useNodeHealth } from "@/features/nodes/hooks/useNodeHealth";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { formatBytes, formatByteRateLabel } from "@/utils/format";
import { percentage } from "@/features/nodes/model/dashboard";
import { summarizeOverviewNodes } from "@/features/nodes/model/homeOverview";
import { NodeResources, NodeState, UsageMeter } from "./NodeReadings";
import { TrafficChart } from "./TrafficChart";
import type { SwitchableNode } from "./useSwitchableNodes";
import "@/features/instance/styles/instance-focus.css";

interface FocusProps {
  uuid: string;
  nodes: SwitchableNode[];
  onSelect: (node: SwitchableNode) => void;
}

function FleetStrip() {
  const visible = useVisibleNodes();
  const resources = useResources(visible);
  const summaries = useHomeNodeSummaries();
  const ids = React.useMemo(() => new Set(visible.map((n) => n.uuid)), [visible]);
  const fleet = summarizeOverviewNodes(summaries.filter((n) => ids.has(n.uuid)));
  const pct = (value: number | null) => (value == null ? "—" : `${value.toFixed(1)}%`);
  const metrics = [
    ["在线节点", `${fleet.onlineNodes} / ${fleet.totalNodes}`],
    ["平均 CPU", pct(resources.count ? resources.cpu : null)],
    ["内存", pct(percentage(resources.ram, resources.ramTotal))],
    ["磁盘", pct(percentage(resources.disk, resources.diskTotal))],
    ["实时上传", formatByteRateLabel(fleet.netUp)],
    ["实时下载", formatByteRateLabel(fleet.netDown)],
  ];
  return (
    <dl className="focus-strip" aria-label="全部节点概况">
      {metrics.map(([label, value]) => {
        const [number, ...unit] = value.split(" ");
        return (
          <div key={label}>
            <dt>{label}</dt>
            <dd>
              {number} <small>{unit.join(" ")}</small>
            </dd>
          </div>
        );
      })}
    </dl>
  );
}

function NodePicker({ uuid, nodes, onSelect }: FocusProps) {
  const [query, setQuery] = React.useState("");
  const selected = React.useRef<HTMLButtonElement>(null);
  const os = useVisibleNodes();
  const systems = React.useMemo(() => new Map(os.map((n) => [n.uuid, resolveOsInfo(n.os).name])), [os]);
  const matches = nodes.filter((n) =>
    [n.name, n.group, n.region].join(" ").toLowerCase().includes(query.trim().toLowerCase()),
  );
  React.useEffect(() => {
    const el = selected.current;
    const list = el?.parentElement;
    if (!el || !list) {
      return;
    }
    // 只滚动节点栏，不打断历史图表位置恢复。
    list.scrollTop = el.offsetTop - (list.clientHeight - el.offsetHeight) / 2;
    list.scrollLeft = el.offsetLeft - (list.clientWidth - el.offsetWidth) / 2;
  }, [uuid, query]);
  return (
    <nav className="focus-picker lp-panel" aria-label="快速切换节点">
      <label>
        <Search size={16} />
        <input
          type="search"
          value={query}
          placeholder="搜索节点"
          aria-label="搜索节点"
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
      </label>
      <div>
        {matches.map((n) => (
          <button
            key={n.uuid}
            ref={uuid === n.uuid ? selected : undefined}
            aria-current={uuid === n.uuid ? "page" : undefined}
            onClick={() => onSelect(n)}
          >
            <Flag region={n.region} size={18} />
            <span>
              {n.name}
              <small>{[n.group, systems.get(n.uuid)].filter(Boolean).join(" · ")}</small>
            </span>
            <i
              className="lp-dot"
              data-online={String(n.online)}
              aria-label={ONLINE_STATUS_LABELS[onlineStatus(n.online)]}
              role="img"
            />
          </button>
        ))}
        {!matches.length && <p role="status">没有匹配的节点</p>}
      </div>
    </nav>
  );
}

function FocusLatency({ row }: { row: PingRow }) {
  const [index, setIndex] = React.useState<number | null>(null);
  const bucket = index == null ? null : row.buckets[index];
  const depthVersion = useDarkDepthVersion();
  const theme = useAppearance();
  return (
    <span className="focus-samples">
      <LatencyBars
        buckets={row.buckets}
        height={32}
        redrawKey={`${depthVersion}:${theme}`}
        keyboardAccessible
        onHoverIndex={setIndex}
      />
      <HealthBucketTooltip
        index={index}
        count={row.buckets.length}
        text={bucket ? formatHealthBucketTooltip(bucket, bucket.lost ? "loss" : "latency") : null}
      />
    </span>
  );
}

function FocusBoard({ uuid }: { uuid: string }) {
  useHomepagePingOverview(uuid);
  const { model, offline, uptime, cardRef } = useStyledCard(uuid);
  const ids = React.useMemo(() => [uuid], [uuid]);
  const history = useRateHistory(ids, !!model.node);
  const verdict = useNodeHealth(ids, history).get(uuid);
  if (!model.node) {
    return (
      <section className="focus-board lp-panel" aria-busy>
        正在加载节点数据…
      </section>
    );
  }
  const { node, expire, isOffline } = model;
  const rows = pingRowsOf(model);
  return (
    <article className="focus-board lp-panel" ref={cardRef} data-offline={isOffline}>
      <div className="lp-logo">
        <span className="lp-flag">
          <Flag region={node.region} size={36} />
        </span>
        <div className="lp-identity">
          <h1 title={node.name}>{node.name || uuid}</h1>
          <div className="lp-meta">
            {model.osName} · {node.cpu_cores || "—"} 核 · {formatBytes(node.ramTotal)}
          </div>
        </div>
        {offline ? (
          <OfflineBadge display={offline} variant="compact" />
        ) : (
          <NodeState model={model} verdict={verdict} />
        )}
      </div>
      <div className="focus-meta">
        {offline ? (
          <span className="is-note">{offline.lastSeenLabel && `最后上报 ${offline.lastSeenLabel} · `}以下为最后已知值</span>
        ) : (
          <span>
            在线{" "}
            <b>
              {model.uptime.value}
              {model.uptime.unit}
            </b>
          </span>
        )}
        {uptime && (
          <span>
            24h 可用率 <UptimeBadge uuid={uuid} summary={uptime} density="compact" />
          </span>
        )}
        <span>
          到期{" "}
          <b>
            {expire.value}
            {expire.unit}
          </b>
        </span>
      </div>
      <NodeResources node={node} />
      <TrafficChart
        history={history}
        netUp={isOffline ? null : node.netUp}
        netDown={isOffline ? null : node.netDown}
      />
      <div className="focus-network">
        {rows.length > 0 && (
          <section className="focus-ping">
            <h2>{rows.length === 3 ? "三网 Ping" : "Ping 延迟"}</h2>
            {rows.map((row) => (
              <div key={row.key}>
                <span title={row.label}>{row.label}</span>
                <FocusLatency row={row} />
                <b>{isOffline || row.latency == null ? "—" : `${Math.round(row.latency)} ms`}</b>
              </div>
            ))}
          </section>
        )}
        <UsageMeter model={model} expanded />
      </div>
    </article>
  );
}

/** 桌面详情的首屏：全部节点概况、节点栏与当前节点。 */
export function InstanceFocus(props: FocusProps) {
  const settings = useThemeSettings();
  return (
    <>
      {settings.showHomeOverview && <FleetStrip />}
      <div className="focus-layout" data-single={!props.nodes.length}>
        {props.nodes.length > 0 && <NodePicker {...props} />}
        <FocusBoard uuid={props.uuid} />
      </div>
    </>
  );
}
