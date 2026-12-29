import * as React from "react";
import { ScanSearch } from "lucide-react";
import { preferredScrollBehavior } from "@/utils/mediaQuery";
import {
  buildSegmentActiveAnnouncement,
  countSegmentLetters,
  segmentCellKind,
  segmentCellLetter,
  segmentHosts,
} from "./ipProfileSegment";
import { SegmentCellSheet } from "./SegmentCellSheet";
import { hasPartialSegmentGrid, readSegmentGrid } from "./segmentGridCache";
import { SegmentGridHead } from "./SegmentGridHead";
import { SegmentLegend } from "./SegmentLegend";
import { SEGMENT_COLUMNS } from "./segmentNavigation";
import { useSegmentGridRefresh } from "./segmentRefresh";
import { useSegmentAnnouncer } from "./useSegmentAnnouncer";
import { useSegmentGrid } from "./useSegmentGrid";
import { useSegmentRisks } from "./useSegmentRisks";
import { useSegmentSelection } from "./useSegmentSelection";

/** 等待反查的格子依次脉冲，同一行内每格错开的时间。 */
const PENDING_STAGGER_MS = 40;

interface SegmentGridProps {
  ip: string;
  /** 第三方查询开关：关着时只读本机缓存，不发任何请求。 */
  thirdPartyEnabled: boolean;
  /** C 段真正展开（点开、重新检测或命中缓存直接可见）时通知外层查 ASN 宣告数。 */
  onExpand: () => void;
}

/** 用户点开时把本机那一格滚到视口中间；命中缓存直接显示时不打扰面板滚动位置。 */
function useScrollToSelf(gridElement: HTMLElement | null, requested: boolean) {
  React.useEffect(() => {
    if (requested) {
      gridElement
        ?.querySelector<HTMLElement>('[data-self="true"]')
        ?.scrollIntoView({ block: "center", behavior: preferredScrollBehavior() });
    }
  }, [gridElement, requested]);
}

/**
 * C 段画像入口：没有缓存时先给“查看”按钮，点开或有缓存才显示网格。
 * 有缓存（哪怕含失败格）就显示，开关关着也一样；没缓存又关着时给不可用提示。
 */
export function SegmentGrid({ ip, thirdPartyEnabled, onExpand }: SegmentGridProps) {
  const [opened, setOpened] = React.useState(false);
  const visible = (opened && thirdPartyEnabled) || readSegmentGrid(ip) != null;

  // 有缓存时网格直接可见、没有“查看”按钮可点，也要通知外层。
  const onExpandRef = React.useRef(onExpand);
  React.useEffect(() => {
    onExpandRef.current = onExpand;
  });
  React.useEffect(() => {
    if (visible && thirdPartyEnabled) {
      onExpandRef.current();
    }
  }, [visible, thirdPartyEnabled]);

  if (segmentHosts(ip).length === 0) {
    return null;
  }
  if (visible) {
    return (
      <SegmentGridView ip={ip} opened={opened} thirdPartyEnabled={thirdPartyEnabled} />
    );
  }
  if (!thirdPartyEnabled) {
    return (
      <p className="ip-profile-muted ip-profile-note">第三方查询已关闭，C 段反查不可用。</p>
    );
  }
  return (
    <button type="button" className="ip-profile-action" onClick={() => setOpened(true)}>
      <ScanSearch size={14} strokeWidth={2} aria-hidden />
      查看 C 段画像 · 反查 256 个地址
    </button>
  );
}

interface SegmentGridViewProps {
  ip: string;
  /** 用户点“查看”打开的（而不是读到缓存直接显示）。 */
  opened: boolean;
  thirdPartyEnabled: boolean;
}

/**
 * /24 的 256 个地址排成 16×16，每格印一个字母：PTR 反查先出（p 有 PTR、空白是干净格），
 * 四张免费风险名单拉到后再按 B>A>T>R>p 叠加。
 */
function SegmentGridView({ ip, opened, thirdPartyEnabled }: SegmentGridViewProps) {
  const hosts = React.useMemo(() => segmentHosts(ip), [ip]);
  const addresses = React.useMemo(() => hosts.map((item) => item.ip), [hosts]);
  const selfHost = Number(ip.split(".")[3]);
  const gridId = React.useId();
  const [gridElement, setGridElement] = React.useState<HTMLElement | null>(null);
  const gridRef = React.useRef<HTMLElement | null>(null);
  const attachGrid = React.useCallback((element: HTMLElement | null) => {
    gridRef.current = element;
    setGridElement(element);
  }, []);

  // 缓存齐全时只展示，不发请求；缺格、点“查看”或“重新检测”才扫描。
  const [scanning, setScanning] = React.useState(() => opened || hasPartialSegmentGrid(ip));
  const grid = useSegmentGrid(ip, scanning, thirdPartyEnabled);
  const risks = useSegmentRisks(addresses, thirdPartyEnabled);
  const { active, openHost, close, gridHandlers } = useSegmentSelection(selfHost, gridRef);
  useScrollToSelf(gridElement, opened);
  // 顶栏“重新查询”时关掉详情浮层：里面的 PTR/风险是旧扫描的数据。
  useSegmentGridRefresh(ip, true, close);

  const cells = React.useMemo(
    () =>
      hosts.map(({ host, ip: address }) => {
        const result = grid.results[host];
        const kind = segmentCellKind(host, address, result);
        const flags = risks.flags?.[host] ?? null;
        return {
          ip: address,
          host,
          kind,
          letter: segmentCellLetter(kind, flags),
          ptr: result?.ptr ?? null,
          risks: flags,
        };
      }),
    [grid.results, hosts, risks.flags],
  );
  const letterCounts = React.useMemo(
    () => countSegmentLetters(cells.map((cell) => cell.letter), cells.map((cell) => cell.kind)),
    [cells],
  );
  const activeCell = cells[active];
  const announcement = useSegmentAnnouncer({
    done: grid.done,
    unknownCount: letterCounts["!"],
    lastUpdate: grid.lastUpdate,
    activeText: buildSegmentActiveAnnouncement(
      activeCell.ip,
      activeCell.letter,
      activeCell.kind,
      active === selfHost,
    ),
  });

  // PTR 重扫 + 失败的风险名单重拉。
  const rescan = () => {
    close();
    setScanning(true);
    risks.reload();
    grid.rescan();
  };

  return (
    <div className="ip-seg">
      <SegmentGridHead
        grid={grid}
        thirdPartyEnabled={thirdPartyEnabled}
        failedRiskKinds={risks.failedKinds}
        onRetryRisks={risks.reload}
        onRescan={rescan}
      />
      <div
        ref={attachGrid}
        className="ip-seg-grid"
        role="grid"
        aria-rowcount={SEGMENT_COLUMNS}
        aria-colcount={SEGMENT_COLUMNS}
        aria-activedescendant={`${gridId}-cell-${active}`}
        tabIndex={0}
        aria-label={`${addresses[0]} 至 ${addresses[255]}，方向键逐格查看，Home/End 行首行尾，PageUp/PageDown 上下翻行，回车查看详情`}
        aria-busy={!grid.done}
        {...gridHandlers}
      >
        {cells.map(({ host, kind, letter }) => (
          // data-host 供事件委托取格子；tabIndex={-1} 让浮层关闭后能把焦点还给格子。
          <span
            key={host}
            id={`${gridId}-cell-${host}`}
            role="gridcell"
            tabIndex={-1}
            className="ip-seg-cell"
            data-host={host}
            data-kind={kind}
            data-letter={letter ?? undefined}
            data-self={host === selfHost ? "true" : undefined}
            data-active={host === active && host !== selfHost ? "true" : undefined}
            style={
              kind === "pending"
                ? { animationDelay: `${(host % SEGMENT_COLUMNS) * PENDING_STAGGER_MS}ms` }
                : undefined
            }
          >
            {letter}
          </span>
        ))}
      </div>
      <span key={announcement.seq} className="sr-only" role="status" aria-live="polite">
        {announcement.text}
      </span>
      <SegmentLegend counts={letterCounts} riskAvailable={risks.available} />
      {openHost != null ? (
        <SegmentCellSheet
          cell={cells[openHost]}
          selfHost={selfHost}
          riskState={risks}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
