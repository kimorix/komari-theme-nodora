import * as React from "react";
import type { CSSProperties } from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { NodeStatus } from "@/features/nodes/cards/classic/CardIdentity";
import { useNodeCardModel } from "@/features/nodes/hooks/useNodeCardModel";
import { useOfflineDisplay } from "@/features/nodes/hooks/useOfflineDisplay";
import { arcAt, firstArcToShow, ringArcs, type RingArc } from "@/features/nodes/model/healthRing";
import { useResetOnHide } from "@/hooks/useResetOnHide";
import type { NodeHealth } from "@/features/nodes/model/nodeHealth";
import "@/features/nodes/cards/styles/classic-card.css";
import "@/features/nodes/home/styles/health-ring.css";

const RING_RADIUS = 53;
const RING_SIZE = 120;
const FULL_CIRCLE = 360;
/** 三位数的台数改用小一号字。 */
const WIDE_COUNT = 99;

interface HealthRingProps {
  onlineNodes: number;
  totalNodes: number;
  health: ReadonlyMap<string, NodeHealth>;
}

/** 指针相对圆心的角度，从 12 点方向顺时针 0–360。 */
function pointerAngle(event: React.MouseEvent<HTMLElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - box.left - box.width / 2;
  const y = event.clientY - box.top - box.height / 2;
  return ((Math.atan2(x, -y) * 180) / Math.PI + FULL_CIRCLE) % FULL_CIRCLE;
}

/** 选中的那一格；点外面、焦点离开或 Esc 取消。 */
function usePickedArc(arcs: readonly RingArc[]) {
  const [key, setKey] = React.useState<string | null>(null);
  const rootRef = React.useRef<HTMLDivElement>(null);
  useResetOnHide(React.useCallback(() => setKey(null), []));
  const index = arcs.findIndex((arc) => arc.key === key);
  const open = index >= 0;
  React.useEffect(() => {
    if (!open) {
      return undefined;
    }
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node | null)) {
        setKey(null);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      setKey(null);
      if (rootRef.current?.contains(document.activeElement)) {
        rootRef.current.querySelector("button")?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown, true);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const onClick = (event: React.MouseEvent<HTMLElement>) => {
    // 键盘触发的点击没有坐标：先看有问题的，再按一次看下一格。
    if (event.detail === 0) {
      const next = open ? arcs[(index + 1) % arcs.length] : firstArcToShow(arcs);
      setKey(next?.key ?? null);
      return;
    }
    const hit = arcAt(arcs, pointerAngle(event))?.key ?? null;
    setKey(hit === key ? null : hit);
  };
  const onBlur = (event: React.FocusEvent) => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) {
      setKey(null);
    }
  };
  return { picked: open ? arcs[index] : null, rootProps: { ref: rootRef, onBlur }, onClick };
}

/** 每台一格的状态圆环：点一格看是哪台、什么状态，再点一次收起。 */
export function HealthRing({ onlineNodes, totalNodes, health }: HealthRingProps) {
  const arcs = React.useMemo(() => ringArcs(health), [health]);
  const { picked, rootProps, onClick } = usePickedArc(arcs);
  const panelId = React.useId();
  return (
    <div className="ov-ring-box" {...rootProps}>
      <button
        type="button"
        className="ov-ring"
        data-wide={totalNodes > WIDE_COUNT}
        aria-label={`共 ${totalNodes} 台，${onlineNodes} 台在线，逐台查看状态`}
        aria-expanded={picked != null}
        aria-controls={panelId}
        onClick={onClick}
      >
        <svg viewBox={`0 0 ${RING_SIZE} ${RING_SIZE}`} data-picking={picked != null} aria-hidden>
          {arcs.map((arc) => (
            <circle
              key={arc.key}
              data-state={arc.state}
              data-picked={arc.key === picked?.key}
              cx={RING_SIZE / 2}
              cy={RING_SIZE / 2}
              r={RING_RADIUS}
              pathLength={FULL_CIRCLE}
              strokeDasharray={`${arc.length} ${FULL_CIRCLE - arc.length}`}
              strokeDashoffset={-arc.start}
              style={{ "--at": arc.start / FULL_CIRCLE } as CSSProperties}
            />
          ))}
        </svg>
        <span>
          <b>
            {onlineNodes}
            <small> / {totalNodes}</small>
          </b>
          在线节点
        </span>
      </button>
      <div id={panelId} role="status">
        {picked && (
          <ul key={picked.key} className="ov-ring-panel">
            {picked.uuids.map((uuid) => (
              <RingNode key={uuid} uuid={uuid} />
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** 一台节点：国旗、名称与状态，点一下进详情。 */
function RingNode({ uuid }: { uuid: string }) {
  // 告警原因要和卡片一致，所以同样带上三网。
  const model = useNodeCardModel(uuid, { includeMultiPing: true });
  const offline = useOfflineDisplay(model.node?.online === false, model.node?.updatedAt);
  if (!model.node) {
    return null;
  }
  const { name, region } = model.node;
  return (
    <li>
      <Link to={`/instance/${encodeURIComponent(uuid)}`}>
        <Flag region={region} size={16} />
        <b title={name}>{name || uuid}</b>
        <NodeStatus model={model} offline={offline} />
        <ChevronRight size={15} aria-hidden />
      </Link>
    </li>
  );
}
