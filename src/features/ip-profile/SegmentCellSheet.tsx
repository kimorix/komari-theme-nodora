import * as React from "react";
import { X } from "lucide-react";
import { trapTabKey } from "@/utils/focusTrap";
import { preferredScrollBehavior } from "@/utils/mediaQuery";
import {
  segmentCellStatus,
  type SegmentCellKind,
  type SegmentCellLetter,
  type SegmentRiskFlags,
} from "./ipProfileSegment";
import { RISK_KINDS, type RiskKind } from "./riskLists";

const RISK_ROW_LABELS: Record<RiskKind, string> = {
  tor: "Tor 出口",
  malicious: "恶意（FireHOL Level 1）",
  attacker: "攻击来源（Blocklist.de）",
  reported: "举报（AbuseIPDB）",
};

let sheetOpen = false;

/**
 * 详情浮层是否打开。浮层与抽屉都在 window 上挂 keydown，且抽屉先注册先触发，
 * 只靠浮层 stopPropagation 拦不住抽屉的 Esc；抽屉先查这个标志，开着时不关抽屉。
 */
export function isSegmentCellSheetOpen() {
  return sheetOpen;
}

/** 一格的全部信息。 */
interface SegmentCellDetail {
  ip: string;
  host: number;
  kind: SegmentCellKind;
  letter: SegmentCellLetter | null;
  ptr: string | null;
  risks: SegmentRiskFlags | null;
}

interface RiskListState {
  available: Record<RiskKind, boolean>;
  ready: Record<RiskKind, boolean>;
}

function describePtr({ kind, host, ptr }: SegmentCellDetail) {
  switch (kind) {
    case "reserved":
      return `${host === 0 ? "网络" : "广播"}地址，不反查`;
    case "pending":
      return "反查中…";
    case "unknown":
      return "查询失败";
    case "none":
      return "无记录";
    default:
      return `${kind === "custom" ? "自定义" : "模板"} · ${ptr ?? ""}`;
  }
}

function describeRisk(kind: RiskKind, risks: SegmentRiskFlags | null, state: RiskListState) {
  if (!state.ready[kind]) {
    return "加载中…";
  }
  if (!state.available[kind]) {
    return "未知（名单未加载）";
  }
  return risks?.[kind] ? "是" : "否";
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function RiskRows({ risks, state }: { risks: SegmentRiskFlags | null; state: RiskListState }) {
  const allReady = RISK_KINDS.every((kind) => state.ready[kind]);
  const anyHit = RISK_KINDS.some((kind) => risks?.[kind]);
  // 四张名单都就绪且都没命中时合成一行“未收录”，省得一格干净格列四行“否”。
  if (allReady && !anyHit) {
    const allAvailable = RISK_KINDS.every((kind) => state.available[kind]);
    return (
      <DetailRow
        label="风险名单"
        value={
          allAvailable
            ? "未收录（FireHOL / Blocklist.de / AbuseIPDB / Tor 出口）"
            : "已加载的名单里未收录；部分名单未加载"
        }
      />
    );
  }
  return RISK_KINDS.map((kind) => (
    <DetailRow key={kind} label={RISK_ROW_LABELS[kind]} value={describeRisk(kind, risks, state)} />
  ));
}

function CopyButton({ ip }: { ip: string }) {
  const [copiedIp, setCopiedIp] = React.useState("");
  const copy = () => {
    // 剪贴板失败（非安全上下文、权限拒绝）静默：按钮文案不变，用户仍可长按选中 IP。
    void navigator.clipboard?.writeText(ip).then(
      () => setCopiedIp(ip),
      () => undefined,
    );
  };
  return (
    <button type="button" className="ip-seg-sheet-copy" onClick={copy} aria-label={`复制 ${ip}`}>
      {copiedIp === ip ? "已复制" : "复制"}
    </button>
  );
}

interface SegmentCellSheetProps {
  cell: SegmentCellDetail;
  selfHost: number;
  riskState: RiskListState;
  onClose: () => void;
}

/** 点格子弹出的底部浮层；任何格子都能打开，没数据的格子至少给 IP、复制与状态。 */
export function SegmentCellSheet({ cell, selfHost, riskState, onClose }: SegmentCellSheetProps) {
  const sheetRef = React.useRef<HTMLDivElement | null>(null);
  const isSelf = cell.host === selfHost;
  const status = segmentCellStatus(cell.kind, cell.letter);

  // 不自动聚焦关闭按钮：焦点留在网格上，方向键才能继续逐格移动。
  React.useEffect(() => {
    sheetOpen = true;
    return () => {
      sheetOpen = false;
    };
  }, []);

  React.useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        // 防止后注册的全局 Esc 处理跟着触发；先注册的抽屉另有标志判断。
        event.stopPropagation();
        onClose();
      } else if (event.key === "Tab" && sheetRef.current) {
        trapTabKey(event, sheetRef.current);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  // 浮层是文档流内元素：图例行在视口下沿之外时会半藏着，打开或换格子时把它滚进视野。
  React.useEffect(() => {
    sheetRef.current?.scrollIntoView({ block: "nearest", behavior: preferredScrollBehavior() });
  }, [cell.host]);

  return (
    <div
      ref={sheetRef}
      className="ip-seg-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={`${cell.ip} 详情`}
    >
      <div className="ip-seg-sheet-head">
        <code>{cell.ip}</code>
        {isSelf ? <span className="ip-seg-info-tag" data-self="true">本机</span> : null}
        <CopyButton ip={cell.ip} />
        <button
          type="button"
          className="ip-seg-sheet-close"
          onClick={onClose}
          aria-label="关闭详情"
        >
          <X size={15} strokeWidth={2.2} aria-hidden />
        </button>
      </div>
      <span className="ip-seg-sheet-status" data-tone={status.tone}>
        {status.tone === "clean" ? "✓ " : null}
        {status.label}
      </span>
      <dl className="ip-seg-sheet-rows">
        <DetailRow label="反查 PTR" value={describePtr(cell)} />
        <DetailRow
          label="与本机"
          value={isSelf ? "就是本机" : `同 /24，第 ${cell.host} 格（本机 .${selfHost}）`}
        />
        {cell.kind === "reserved" ? null : <RiskRows risks={cell.risks} state={riskState} />}
      </dl>
    </div>
  );
}
