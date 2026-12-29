import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type MouseEvent,
  type PointerEvent,
  type RefObject,
} from "react";
import { RotateCcw, ScanSearch, X } from "lucide-react";
import { readSegmentGrid, SEGMENT_GRID_REFRESH_EVENT, useSegmentGrid } from "./useIpProfile";
import {
  SEGMENT_LETTER_LABELS,
  buildSegmentActiveAnnouncement,
  buildSegmentDoneAnnouncement,
  countSegmentKinds,
  countSegmentLetters,
  segmentCellKind,
  segmentCellLetter,
  segmentHosts,
  segmentPositionInPrefix,
  type SegmentCellKind,
  type SegmentCellLetter,
  type SegmentRiskFlags,
} from "./ipProfileModel";
import {
  RISK_LIST_SOURCES,
  loadRiskLists,
  lookupSegmentRisks,
  riskListsAvailable,
  type RiskKind,
  type RiskLists,
} from "./riskLists";
import { segmentCellStatus } from "./ipProfileSegment";

const COLUMNS = 16;
/** 图例顺序：□（空白干净格，占多数，放第一位）、p、T、B、A、R、×、!。 */
const LEGEND_LETTERS: SegmentCellLetter[] = ["□", "p", "T", "B", "A", "R", "×", "!"];
/** 图例里带风险字母的格子对应哪个风险表（拉取失败时该字母不显示、不计数）。 */
const LETTER_RISK_KIND: Record<SegmentCellLetter, RiskKind | null> = {
  "□": null,
  p: null,
  T: "tor",
  B: "malicious",
  A: "attacker",
  R: "reported",
  "×": null,
  "!": null,
};
/** 完成提示停留多久（草图：toast 2 秒），之后回到“上次检测 HH:MM”。 */
const SCAN_TOAST_MS = 2000;
const SCAN_TIME_FORMATTER = new Intl.DateTimeFormat("zh-CN", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
});

/** 图例点开后的补充说明：标签本身（SEGMENT_LETTER_LABELS）太短，再补半句。 */
const LEGEND_TIP_DETAILS: Record<SegmentCellLetter, string> = {
  "□": "该地址无反向域名记录且无风险标记，是干净格",
  p: "该地址有反向域名记录；空白格表示无 PTR 且无风险（干净）",
  T: "该地址是 Tor 出口节点",
  B: "在 FireHOL Level 1 恶意名单中",
  A: "在 Blocklist.de 攻击名单中",
  R: "近 30 天内被 AbuseIPDB 举报过",
  "×": "保留地址：.0 是网络地址，.255 是广播地址",
  "!": "PTR 反查未返回结果，可点 C 段顶部的刷新图标重新检测",
};

/**
 * 宣告前缀条带：一条细轨代表整个宣告前缀，亮起的一小段是本 /24 所在位置。
 * 前缀本身就是 /24 或更细时不画（网格已经说明一切）。
 * 网格永远按 /24 画：宣告前缀 ≠24 时加一句越界提示，免得把局部当成全部——
 * 前缀比 /24 粗（/20）时当前只显示其中一个 /24；比 /24 细（/25）时网格一半地址
 * 在宣告前缀之外。只加提示，不改网格本身的 /24 结构。
 */
export function PrefixStrip({ prefix, ip }: { prefix: string | null; ip: string }) {
  const position = segmentPositionInPrefix(prefix, ip);
  const prefixMatch = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(String(prefix ?? "").trim());
  const prefixLength = prefixMatch ? Number(prefixMatch[2]) : null;
  if (prefixLength == null || prefixLength === 24 || prefixLength < 0 || prefixLength > 32) {
    return null;
  }
  if (prefixLength > 24) {
    // /25 及更细：segmentPositionInPrefix 不画条带，只剩提示。网格 256 格里只有
    // 2^(24-长度) 个地址落在宣告前缀内（/25 是 128 个），其余都在宣告范围之外。
    const inside = 256 / 2 ** (prefixLength - 24);
    return (
      <div className="ip-seg-strip" role="note">
        <p className="ip-seg-strip-note">
          宣告前缀 /{prefixLength} 比 /24 更细：网格仅 {inside} 个地址在宣告前缀之内，其余地址超出宣告范围
        </p>
      </div>
    );
  }
  const total = 2 ** (24 - prefixLength);
  const width = position ? Math.max(100 / position.total, 1.6) : 0;
  const left = position ? Math.min((position.index / position.total) * 100, 100 - width) : 0;
  const blocks = position && position.total <= 32 ? position.total : 0;
  return (
    <div className="ip-seg-strip" role="note" aria-label={`本 /24 位于宣告前缀 ${prefix} 的第 ${position ? position.index + 1 : "?"} 段，共 ${total} 段`}>
      {position ? (
        <div className="ip-seg-strip-track" aria-hidden>
          {blocks > 0 ? (
            Array.from({ length: blocks }, (_, index) => (
              <span key={index} data-self={index === position.index ? "true" : undefined} />
            ))
          ) : (
            <i style={{ left: `${left}%`, width: `${width}%` }} />
          )}
        </div>
      ) : null}
      <div className="ip-seg-strip-meta">
        <span>本 /24 在宣告前缀中的位置</span>
        <span>
          第 {position ? (position.index + 1).toLocaleString("en-US") : "?"} / {total.toLocaleString("en-US")} 个 /24
        </span>
      </div>
      <p className="ip-seg-strip-note">
        宣告前缀 /{prefixLength}，当前网格只显示其中一个 /24（共 {total.toLocaleString("en-US")} 个 /24）
      </p>
    </div>
  );
}

/** 底部详情浮层是否打开：浮层与抽屉都在 window 上挂 keydown，且抽屉先注册先触发，
 * 只靠浮层 stopPropagation 拦不住抽屉的 Esc；抽屉的 Esc 处理先查这个标志，开着时不关抽屉。 */
let segmentSheetOpen = false;
export function isSegmentCellSheetOpen() {
  return segmentSheetOpen;
}

/** 点格子弹出的底部浮层：一格的全部五维（IP、PTR、Tor、恶意、攻击来源、举报）。 */
function SegmentCellSheet({
  ip,
  host,
  selfHost,
  letter,
  kind,
  ptr,
  risks,
  available,
  riskReady,
  isSelf,
  sheetRef,
  onClose,
}: {
  ip: string;
  host: number;
  selfHost: number;
  letter: SegmentCellLetter | null;
  kind: SegmentCellKind;
  ptr: string | null;
  risks: SegmentRiskFlags | null;
  available: Record<RiskKind, boolean>;
  riskReady: Record<RiskKind, boolean>;
  isSelf: boolean;
  sheetRef: RefObject<HTMLDivElement | null>;
  onClose: () => void;
}) {
  // 不自动聚焦 × 按钮：焦点留在网格上，方向键才能继续逐格移动；
  // × 仍可用 Tab 到达、可用 Esc 关闭。顺带登记浮层打开标志，供抽屉的 Esc 判断。
  useEffect(() => {
    segmentSheetOpen = true;
    return () => {
      segmentSheetOpen = false;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        // 同 target（window）上的监听不受 stopPropagation 影响，抽屉那边另有标志判断；
        // 这里仍拦一道，防止后注册的全局 Esc 处理跟着触发。
        event.stopPropagation();
        onClose();
        return;
      }
      // Tab 在浮层内循环（只有一个可聚焦的关闭按钮，循环即不走到背后页面）；
      // 焦点在浮层外时先拉回关闭按钮。浮层根节点由父组件传 sheetRef（与浮层滚进视野共用）。
      if (event.key !== "Tab" || !sheetRef.current) {
        return;
      }
      const focusables = [...sheetRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
      )].filter((el) => el.offsetParent !== null || el === document.activeElement);
      if (focusables.length === 0) {
        return;
      }
      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      } else if (!sheetRef.current.contains(document.activeElement)) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, sheetRef]);

  const [copied, setCopied] = useState(false);
  useEffect(() => setCopied(false), [ip]);
  const copyIp = () => {
    // 剪贴板失败（非安全上下文、权限拒绝）静默：按钮文案不变，用户仍可长按选中 IP。
    void navigator.clipboard?.writeText(ip).then(
      () => setCopied(true),
      () => undefined,
    );
  };
  const status = segmentCellStatus(kind, letter);
  const allRiskReady = (Object.keys(riskReady) as RiskKind[]).every((riskKind) => riskReady[riskKind]);
  const anyRiskHit = Boolean(risks && (risks.tor || risks.malicious || risks.attacker || risks.reported));
  const riskText = (riskKind: RiskKind): string => {
    if (!riskReady[riskKind]) {
      return "加载中…";
    }
    if (!available[riskKind]) {
      return "未知（名单未加载）";
    }
    return risks?.[riskKind] ? "是" : "否";
  };

  // 任何格子都能打开本浮层：保留格（.0/.255）单独说明。
  const ptrValue =
    kind === "reserved"
      ? host === 0
        ? "网络地址，不反查"
        : "广播地址，不反查"
      : kind === "pending"
      ? "反查中…"
      : kind === "unknown"
        ? "查询失败"
        : kind === "none"
          ? "无记录"
          : `${kind === "custom" ? "自定义" : "模板"} · ${ptr ?? ""}`;
  // 四张名单都就绪且都没命中时合成一行“未收录”，省得一格干净格列四行“否”。
  const showRiskSummary = allRiskReady && !anyRiskHit && kind !== "reserved";
  const allAvailable = (Object.keys(available) as RiskKind[]).every((riskKind) => available[riskKind]);

  return (
    <div className="ip-seg-sheet" ref={sheetRef} role="dialog" aria-modal="true" aria-label={`${ip} 详情`}>
      <div className="ip-seg-sheet-head">
        <code>{ip}</code>
        {isSelf ? <span className="ip-seg-info-tag" data-self="true">本机</span> : null}
        <button type="button" className="ip-seg-sheet-copy" onClick={copyIp} aria-label={`复制 ${ip}`}>
          {copied ? "已复制" : "复制"}
        </button>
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
        <div>
          <dt>反查 PTR</dt>
          <dd>{ptrValue}</dd>
        </div>
        <div>
          <dt>与本机</dt>
          <dd>{isSelf ? "就是本机" : `同 /24，第 ${host} 格（本机 .${selfHost}）`}</dd>
        </div>
        {kind === "reserved" ? null : showRiskSummary ? (
          <div>
            <dt>风险名单</dt>
            <dd>
              {allAvailable
                ? "未收录（FireHOL / Blocklist.de / AbuseIPDB / Tor 出口）"
                : "已加载的名单里未收录；部分名单未加载"}
            </dd>
          </div>
        ) : (
          <>
        <div>
          <dt>Tor 出口</dt>
          <dd>{riskText("tor")}</dd>
        </div>
        <div>
          <dt>恶意（FireHOL Level 1）</dt>
          <dd>{riskText("malicious")}</dd>
        </div>
        <div>
          <dt>攻击来源（Blocklist.de）</dt>
          <dd>{riskText("attacker")}</dd>
        </div>
        <div>
          <dt>举报（AbuseIPDB）</dt>
          <dd>{riskText("reported")}</dd>
        </div>
          </>
        )}
      </dl>
    </div>
  );
}

/**
 * C 段画像：/24 的 256 个地址排成 16×16，每格印一个字母。
 * PTR 反查先出（p 有 PTR、空白是干净格），四张免费风险整表（Tor 出口 / 恶意 / 攻击来源 /
 * 举报）拉到后再按 B>A>T>R>p 叠加字母；只有有 PTR 或风险标记的格子能点开详情浮层。
 */
export function SegmentGrid({
  ip,
  thirdPartyEnabled = true,
  onExpand,
}: {
  ip: string;
  thirdPartyEnabled?: boolean;
  /** 真正展开 C 段（点“查看 C 段画像”或“重新检测”）时通知外层查 ASN 宣告数；图例、重试等点击不再触发。 */
  onExpand?: () => void;
}) {
  const hosts = useMemo(() => segmentHosts(ip), [ip]);
  const selfHost = Number(ip.split(".")[3] ?? 0);
  const [requested, setRequested] = useState(false);
  // 第三方查询开关由外层传入：开关关掉时网格不发 DoH 扫描，rescan 也被门控拦住；
  // 渲染层也要再门控一次：只传给 hook 不够，visible 与风险表都须再门控。
  // 三参调用法不可折成两参 requested && thirdPartyEnabled：两参折叠会使 hook 内第三参恒为默认 true，
  // retry(true) 在开关关时仍重扫，破了开关门控。
  const grid = useSegmentGrid(ip, requested, thirdPartyEnabled);
  // 有本机缓存（哪怕含失败格、done 为 false）仍显示缓存：hasCache 只看缓存存在，
  // 不看是否扫完，否则部分缓存会被误判为无缓存、开关关时错显示“不可用”。
  // 取消后的内存 partial 也不再误判：取消不落盘，磁盘无缓存即判无缓存。
  const hasCache = readSegmentGrid(ip) != null;
  // 开关关掉时不展示“待扫描”的空格子：有缓存显示缓存，没缓存显示不可用提示。
  const visible = (requested && thirdPartyEnabled) || hasCache;
  const [active, setActive] = useState(selfHost);
  const [sheetHost, setSheetHost] = useState<number | null>(null);
  // 唯一播报区：扫描完成、当前格跟随、不可点格按键反馈共用一个 seq-keyed live 区，
  // 连按同一格也会重宣告；不另设其他 live 区，避免重复播报。
  const [announcement, setAnnouncement] = useState<{ text: string; seq: number } | null>(null);
  const announce = useCallback((text: string) => {
    setAnnouncement((prev) => ({ text, seq: (prev?.seq ?? 0) + 1 }));
  }, []);
  // 重扫完成的短提示（2 秒）：同时进统一的 live 区播报，读屏也知道刷新生效了。
  const [toast, setToast] = useState<{ changed: number } | null>(null);
  const lastUpdate = grid.lastUpdate;
  useEffect(() => {
    if (!lastUpdate) {
      return undefined;
    }
    setToast({ changed: lastUpdate.changed });
    announce(
      lastUpdate.changed > 0 ? `C 段已更新，${lastUpdate.changed} 格有变化` : "C 段已更新，无变化",
    );
    const timer = window.setTimeout(() => setToast(null), SCAN_TOAST_MS);
    return () => window.clearTimeout(timer);
  }, [lastUpdate, announce]);
  // 图例点开的字母解释：再点一次或点别的字母切换/收起。
  const [legendTip, setLegendTip] = useState<SegmentCellLetter | null>(null);
  const [riskLists, setRiskLists] = useState<RiskLists | null>(null);
  // 每个风险维度是否已就绪（加载中 / 已加载 / 已失败都算就绪后才区分）：
  // 逐维度渐进呈现，未就绪的维度在详情里显示“加载中…”，而不是“未知”。
  const [riskReady, setRiskReady] = useState<Record<RiskKind, boolean>>({
    tor: false,
    malicious: false,
    attacker: false,
    reported: false,
  });
  // 风险表重试计数：网格刷新与“重试风险名单”都加一，失败的维度重新拉取（成功的走内存缓存不重拉）。
  const [riskAttempt, setRiskAttempt] = useState(0);
  // 最后一次操作是鼠标还是键盘：键盘导航后鼠标移出网格不把 active 拉回本机格。
  const lastInputRef = useRef<"pointer" | "keyboard">("pointer");
  const gridRef = useRef<HTMLDivElement | null>(null);
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const scrollOnShowRef = useRef(false);
  // 每个格子的 id 前缀：aria-activedescendant 指向当前格，页面上有多个网格也不串。
  const gridId = useId();
  const cellId = (host: number) => `${gridId}-cell-${host}`;
  // 指针划过节流：rAF 回调里只提交最后一格，一帧内多次移动不触发多次 setActive。
  const activeRafRef = useRef(0);
  const pendingActiveRef = useRef<number | null>(null);
  const pickActiveThrottled = (host: number) => {
    pendingActiveRef.current = host;
    if (activeRafRef.current) {
      return;
    }
    activeRafRef.current = window.requestAnimationFrame(() => {
      activeRafRef.current = 0;
      const next = pendingActiveRef.current;
      pendingActiveRef.current = null;
      if (next != null) {
        setActive(next);
      }
    });
  };
  // 取消已排期未提交的划过选中：方向键移动、点按提交、指针移出后，
  // 旧 hover 值不得再经 rAF 回调覆盖新的 active。只在回调里校验输入源不够——
  // 移出网格时 lastInputRef 仍是 "pointer"，校验会放行旧值。
  const cancelPendingPick = () => {
    if (activeRafRef.current) {
      window.cancelAnimationFrame(activeRafRef.current);
    }
    activeRafRef.current = 0;
    pendingActiveRef.current = null;
  };
  useEffect(
    () => () => {
      if (activeRafRef.current) {
        window.cancelAnimationFrame(activeRafRef.current);
      }
    },
    [],
  );
  // 浮层关掉前最后打开的那格：关闭后焦点回到这格（格子级恢复，比只回网格容器更准）。
  const lastSheetHostRef = useRef<number | null>(null);

  // 浮层关闭后焦点回到网格容器，不掉到 body。浮层自身（Esc / ×）与“点不可点格子关浮层”
  // 都走这里；刷新按钮、点格子切换浮层不走这里（焦点本来就在按钮/网格上）。
  const closeSheet = useCallback(() => {
    setSheetHost(null);
    gridRef.current?.focus({ preventScroll: true });
  }, []);

  // 浮层关闭后把焦点还给被点开的格子；格子找不到了再回网格容器。
  // closeSheet 先把焦点放回网格容器，本 effect 随后再移到被点开的格子，最终落点是格子。
  useEffect(() => {
    if (sheetHost != null) {
      lastSheetHostRef.current = sheetHost;
      return;
    }
    const host = lastSheetHostRef.current;
    lastSheetHostRef.current = null;
    if (host == null) {
      return;
    }
    const cell = gridRef.current?.querySelector<HTMLElement>(`[data-host="${host}"]`);
    if (cell) {
      cell.focus();
    } else {
      gridRef.current?.focus();
    }
  }, [sheetHost]);

  // 有缓存时网格直接可见、不渲染“查看”按钮，onExpand 无调用点：
  // 可见且开关开时自动通知外层查 ASN 宣告数，否则 RIPE 请求永不发出。
  // onExpand 由外层内联传入、每渲染换身份，用 ref 存最新回调，effect 只跟 visible 与开关走。
  const onExpandRef = useRef(onExpand);
  useEffect(() => {
    onExpandRef.current = onExpand;
  });
  useEffect(() => {
    if (visible && thirdPartyEnabled) {
      onExpandRef.current?.();
    }
  }, [visible, thirdPartyEnabled]);

  // 风险表和 PTR 反查并行：四张表各自独立加载、每完成一张就更新一次，不等最慢的表全到才渲染。
  // 卸载/换段时 abort，在途的下载与解析取消，不写入共享缓存。
  // 开关关掉时风险表也不拉（raw.githubusercontent.com 同样是第三方）。
  useEffect(() => {
    if (!visible || !thirdPartyEnabled) {
      return undefined;
    }
    let alive = true;
    const controller = new AbortController();
    setRiskReady({ tor: false, malicious: false, attacker: false, reported: false });
    void loadRiskLists(controller.signal, (kind, data) => {
      if (!alive) {
        return;
      }
      setRiskReady((prev) => ({ ...prev, [kind]: true }));
      setRiskLists((prev) => ({ tor: null, malicious: null, attacker: null, reported: null, ...prev, [kind]: data }));
    }).then((lists) => {
      if (alive) {
        setRiskLists(lists);
      }
    });
    return () => {
      alive = false;
      controller.abort();
    };
  }, [visible, thirdPartyEnabled, riskAttempt]);

  // 换段时关掉上一段的浮层，并把选中格重置为新段的本机格：只清 sheetHost 不清 active，
  // 一旦 SegmentGrid 被不带 key 复用，active 高亮会停在旧段的本机格上错位。
  useEffect(() => {
    setSheetHost(null);
    setActive(selfHost);
  }, [ip, selfHost]);

  // 顶栏“重新查询”联动重扫时关掉详情浮层：浮层里的 PTR/风险是旧扫描的数据。
  useEffect(() => {
    const onRefresh = (event: Event) => {
      if ((event as CustomEvent<{ ip?: string }>).detail?.ip !== ip) {
        return;
      }
      setSheetHost(null);
    };
    window.addEventListener(SEGMENT_GRID_REFRESH_EVENT, onRefresh);
    return () => window.removeEventListener(SEGMENT_GRID_REFRESH_EVENT, onRefresh);
  }, [ip]);

  const riskFlags = useMemo<SegmentRiskFlags[] | null>(() => {
    if (!riskLists) {
      return null;
    }
    // 字母用的风险表就是 state 里这份 riskLists，和图例/浮层的 riskAvailable 同源。
    return lookupSegmentRisks(
      hosts.map(({ ip: address }) => address),
      riskLists,
    );
  }, [hosts, riskLists]);
  const riskAvailable = useMemo(() => riskListsAvailable(riskLists), [riskLists]);
  // 风险表是否全部就绪（成功或失败都算）：就绪后仍有失败维度时，顶部显示“重试风险名单”。
  const riskSettled = Object.values(riskReady).every(Boolean);
  const riskFailedKinds = (Object.keys(riskReady) as RiskKind[]).filter(
    (kind) => riskReady[kind] && !riskAvailable[kind],
  );

  const kinds = useMemo(
    () => hosts.map(({ host, ip: address }) => segmentCellKind(host, address, grid.results[host])),
    [hosts, grid.results],
  );
  const letters = useMemo(
    () => hosts.map(({ host }) => segmentCellLetter(kinds[host], riskFlags?.[host] ?? null)),
    [hosts, kinds, riskFlags],
  );
  const counts = useMemo(() => countSegmentKinds(kinds), [kinds]);
  const letterCounts = useMemo(() => countSegmentLetters(letters, kinds), [letters, kinds]);
  // 进度按本轮实际返回的格子算（见 useSegmentGrid）：重扫时旧结果占位，pending 格几乎为 0，
  // 原先的 254 - pending 一上来就是 254/254，看不出在扫。
  const progress = grid.progress ?? { done: 256 - counts.pending, total: 256 };

  // 当前格的读屏宣告（IP、字母含义、状态），跟随 active 变化；干净格报“干净”，
  // 反查中/失败/保留格也报状态。文案由纯函数算，播报走下面统一的 live 区。
  const activeAnnouncement = useMemo(
    () =>
      buildSegmentActiveAnnouncement(
        hosts[active]?.ip ?? "",
        letters[active],
        kinds[active],
        active === selfHost,
      ),
    [hosts, active, letters, kinds, selfHost],
  );

  // 扫描完成只播报一次：done 由 false 翻 true 时宣告，重扫时清空再报；
  // 计数器本身是普通 span，逐格变化不播报（太吵）。
  const doneAnnouncement = grid.done ? buildSegmentDoneAnnouncement(counts.unknown) : "";
  const prevDoneRef = useRef(grid.done);
  useEffect(() => {
    if (grid.done && !prevDoneRef.current) {
      announce(doneAnnouncement);
    }
    prevDoneRef.current = grid.done;
  }, [grid.done, doneAnnouncement, announce]);
  // 当前格变化时跟随播报；挂载时不报（只记下初始文案）。
  const prevActiveAnnouncementRef = useRef<string | null>(null);
  useEffect(() => {
    if (prevActiveAnnouncementRef.current != null && prevActiveAnnouncementRef.current !== activeAnnouncement) {
      announce(activeAnnouncement);
    }
    prevActiveAnnouncementRef.current = activeAnnouncement;
  }, [activeAnnouncement, announce]);

  // 用户点开时把本机那一格滚到视口中间；命中缓存直接显示时不打扰面板滚动位置。
  useEffect(() => {
    if (!visible || !scrollOnShowRef.current) {
      return;
    }
    scrollOnShowRef.current = false;
    const cell = gridRef.current?.querySelector<HTMLElement>('[data-self="true"]');
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    cell?.scrollIntoView({ block: "center", behavior: reduce ? "auto" : "smooth" });
  }, [visible]);

  // 浮层打开时把它滚进视野：浮层是文档流内元素、锚在容器底部，图例行在视口下沿之外时
  // 浮层会半藏在折叠线下。只滚浮层本身（block: "nearest"，不滚页面/图表）。
  useEffect(() => {
    if (sheetHost == null) {
      return;
    }
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    sheetRef.current?.scrollIntoView({ block: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [sheetHost]);

  if (hosts.length === 0) {
    return null;
  }

  if (!visible) {
    if (!thirdPartyEnabled) {
      return <p className="ip-profile-muted ip-profile-note">第三方查询已关闭，C 段反查不可用。</p>;
    }
    return (
      <button
        type="button"
        className="ip-profile-action"
        onClick={() => {
          scrollOnShowRef.current = true;
          // 真正展开 C 段时才通知外层查 ASN 宣告数；图例、重试等点击不再触发。
          onExpand?.();
          setRequested(true);
        }}
      >
        <ScanSearch size={14} strokeWidth={2} aria-hidden />
        查看 C 段画像 · 反查 256 个地址
      </button>
    );
  }

  // 弹窗切换逻辑：没开时点格子打开；开着时点别的格子直接切换、点当前格子关掉。
  // 任何格子都能打开（原先空白干净格、保留格、失败格点了没反应，用户以为坏了），
  // 没数据的格子至少给 IP + 复制 + 状态。先 setActive：纯键盘 Enter 路径下没有 pointerover 先改 active。
  const openSheet = (host: number) => {
    setActive(host);
    setSheetHost((current) => (current === host ? null : host));
  };

  // 网格刷新：PTR 重扫 + 失败的风险维度重拉（成功的维度走内存缓存不重拉）。
  // 开关关时不触发重拉：effect 有守卫，bump 本就拉不到，但按钮行为须一致，不 bump 也不重扫。
  const retryAll = () => {
    if (!thirdPartyEnabled) {
      return;
    }
    setSheetHost(null);
    // 有缓存时 requested 仍是 false，effect 的 enabled 门控会直接返回、
    // retry 只清缓存不扫描；先把 requested 置 true 扫描才能跑起来。
    // 重新检测也是用户主动展开 C 段的行为，同样通知外层查 ASN 宣告数。
    onExpand?.();
    setRequested(true);
    setRiskAttempt((value) => value + 1);
    grid.retry(true);
  };

  const pick = (event: PointerEvent<HTMLDivElement>) => {
    lastInputRef.current = "pointer";
    // 触屏手指在网格上滑动滚动时 pointerover 会连续触发：不改选中格，描边不乱跳；
    // 触屏点选仍走 onPointerDown，鼠标/笔的悬停仍走 pointerover。
    if (event.type === "pointerover" && event.pointerType === "touch") {
      return;
    }
    const host = (event.target as HTMLElement).dataset?.host;
    if (host != null) {
      pickActiveThrottled(Number(host));
    }
  };
  // 点按是离散手势，立即提交 active；划过才走 rAF 节流。先取消已排期的划过选中，
  // 免得上一格的 hover 值随后经 rAF 回调把点按的位置覆盖掉。
  const pickNow = (event: PointerEvent<HTMLDivElement>) => {
    lastInputRef.current = "pointer";
    cancelPendingPick();

    const host = (event.target as HTMLElement).dataset?.host;
    if (host != null) {
      setActive(Number(host));
    }
  };
  const onClick = (event: MouseEvent<HTMLDivElement>) => {
    const host = (event.target as HTMLElement).dataset?.host;
    if (host == null) {
      return;
    }
    openSheet(Number(host));
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    lastInputRef.current = "keyboard";
    // 方向键/回车先取消已排期的划过选中：同帧内 rAF 回调不得用旧 hover 值覆盖键盘移过的位置。
    cancelPendingPick();

    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      // 键盘走同一个切换逻辑：可点格子打开/切换/关掉，不可点格子关掉。
      openSheet(active);
      return;
    }
    // 方向键钳制在本行内（行首按左不绕到上一行行尾、行尾按右不绕到下一行行首）；
    // 上下键不出网格（顶行按上、底行按下留在原地）；Home/End 行首行尾；
    // PageUp/PageDown 上下 16 格（上一行 / 下一行同列，顶行、底行时夹到同列的首、末行）。
    const col = active % COLUMNS;
    let next: number | null = null;
    switch (event.key) {
      case "ArrowLeft":
        next = col === 0 ? active : active - 1;
        break;
      case "ArrowRight":
        next = col === COLUMNS - 1 ? active : active + 1;
        break;
      case "ArrowUp":
        next = active >= COLUMNS ? active - COLUMNS : active;
        break;
      case "ArrowDown":
        next = active < 256 - COLUMNS ? active + COLUMNS : active;
        break;
      case "Home":
        next = active - col;
        break;
      case "End":
        next = active - col + (COLUMNS - 1);
        break;
      case "PageUp":
        next = active >= COLUMNS ? active - COLUMNS : col;
        break;
      case "PageDown":
        next = active < 256 - COLUMNS ? active + COLUMNS : 256 - COLUMNS + col;
        break;
      default:
        return;
    }
    event.preventDefault();
    if (next === active) {
      return;
    }
    setActive(next);
    // 浮层开着时方向键逐格移动，浮层跟着换到新格子。
    if (sheetHost != null) {
      setSheetHost(next);
    }
  };

  return (
    <div className="ip-seg">
      {/* 顶部操作行：扫描进度 / 刷新按钮。浮层现在是文档流内元素、打开时把下方内容顶下去
          不再盖住图例行，按钮放哪里都点得到；放顶部是沿用旧布局，不动它。 */}
      <div className="ip-seg-head">
        {!grid.done ? (
          thirdPartyEnabled ? (
            <>
              <span className="ip-seg-scan-label">检测中</span>
              <span className="ip-seg-legend-progress">
                {progress.done} / {progress.total}
              </span>
              <span className="ip-seg-scan-bar" aria-hidden>
                <i style={{ width: `${(progress.done / progress.total) * 100}%` }} />
              </span>
              <button
                type="button"
                className="ip-profile-text-btn ip-seg-retry ip-seg-cancel"
                aria-label="取消扫描"
                title="取消扫描"
                onClick={() => grid.cancel()}
              >
                <X size={12} strokeWidth={2.2} aria-hidden />
              </button>
            </>
          ) : (
            // 开关关时 effect 不扫描：不显示未运行扫描的进度与取消按钮，改显示已暂停。
            <span className="ip-seg-legend-progress">已暂停</span>
          )
        ) : (
          <>
            {riskSettled && riskFailedKinds.length > 0 ? (
              <button
                type="button"
                className="ip-profile-text-btn ip-seg-risk-retry"
                title={`重新拉取失败的风险名单：${riskFailedKinds.map((kind) => RISK_LIST_SOURCES[kind].label).join("、")}`}
                // 开关关时 onClick 开头即返回、点它毫无反应：与“重新检测”同款置灰，免得成死按钮。
                disabled={!thirdPartyEnabled}
                onClick={() => {
                // 开关关时不 bump：effect 有守卫，bump 本就拉不到，按钮也不应产生无效重试。
                if (!thirdPartyEnabled) {
                  return;
                }
                setRiskAttempt((value) => value + 1);
              }}
              >
                重试风险名单
              </button>
            ) : null}
            {toast != null ? (
              <span className="ip-seg-toast">
                ✓ 已更新 · {toast.changed > 0 ? `${toast.changed} 格有变化` : "无变化"}
              </span>
            ) : null}
            {grid.lastScanAt != null ? (
              <span className="ip-seg-last-scan">上次检测 {SCAN_TIME_FORMATTER.format(grid.lastScanAt)}</span>
            ) : null}
            {/* 开关关时 retryAll 开头即返回、点它毫无反应：按钮置灰，免得成死按钮。 */}
            <button
              type="button"
              className="ip-profile-text-btn ip-seg-retry"
              aria-label="重新检测"
              title="重新检测"
              disabled={!thirdPartyEnabled}
              onClick={retryAll}
            >
              <RotateCcw size={12} strokeWidth={2.2} aria-hidden />
            </button>
          </>
        )}
      </div>
      <div
        ref={gridRef}
        className="ip-seg-grid"
        role="grid"
        aria-rowcount={COLUMNS}
        aria-colcount={COLUMNS}
        aria-activedescendant={cellId(active)}
        tabIndex={0}
        aria-label={`${hosts[0].ip} 至 ${hosts[255].ip}，方向键逐格查看，Home/End 行首行尾，PageUp/PageDown 上下翻行，回车查看详情`}
        aria-busy={!grid.done}
        onPointerOver={pick}
        onPointerDown={pickNow}
        onClick={onClick}
        onPointerLeave={(event) => {
          // 先取消已排期的划过选中：指针划过某格后 16ms 内移出网格时，rAF 回调
          // 不得把 active 设回最后划过的格（移出时 lastInputRef 仍是 "pointer"，
          // 只在回调里校验输入源拦不住这条路）。
          cancelPendingPick();
          // 鼠标移出网格回到本机；触屏点选的格子保持住，方便看清。
          // 键盘导航后不重置：方向键移过的位置不能被鼠标移出事件拉回。
          if (event.pointerType === "mouse" && lastInputRef.current === "pointer") {
            setActive(selfHost);
          }
        }}
        onKeyDown={onKeyDown}
      >
        {hosts.map(({ host }) => {
          const letter = letters[host];
          // 格子渲染：原生 span——data-host 透传 + tabIndex={-1}，焦点恢复（cell.focus()）必需。
          return (
            <span
              key={host}
              id={cellId(host)}
              role="gridcell"
              tabIndex={-1}
              className="ip-seg-cell"
              data-host={host}
              data-kind={kinds[host]}
              data-letter={letter ?? undefined}
              data-self={host === selfHost ? "true" : undefined}
              data-active={host === active && host !== selfHost ? "true" : undefined}
              style={kinds[host] === "pending" ? { animationDelay: `${(host % COLUMNS) * 40}ms` } : undefined}
            >
              {letter}
            </span>
          );
        })}
      </div>
      {/* 唯一播报区：扫描完成、当前格跟随、不可点格反馈共用一个 seq-keyed live 区。 */}
      <span key={announcement?.seq ?? 0} className="sr-only" role="status" aria-live="polite">
        {announcement?.text ?? ""}
      </span>

      <div className="ip-seg-legend">
        {LEGEND_LETTERS.filter((letter) => {
          if (letter === "!") {
            return letterCounts["!"] > 0;
          }
          const riskKind = LETTER_RISK_KIND[letter];
          if (riskKind) {
            return riskAvailable[riskKind];
          }
          return true;
        }).map((letter) => (
          <button
            key={letter}
            type="button"
            className="ip-seg-legend-item"
            title={`${letter}：${SEGMENT_LETTER_LABELS[letter]}，点一下看解释`}
            aria-pressed={legendTip === letter}
            aria-label={`${letter}：${SEGMENT_LETTER_LABELS[letter]}，点一下看解释`}
            onClick={() => setLegendTip((current) => (current === letter ? null : letter))}
          >
            <i
              className="ip-seg-cell"
              data-letter={letter}
              data-kind={letter === "×" ? "reserved" : letter === "!" ? "unknown" : "none"}
              aria-hidden
            >
              {/* □ 是空白干净格：色块只留干净格底色，里面不印字。 */}
              {letter === "□" ? null : letter}
            </i>
            <b>{letterCounts[letter]}</b>
          </button>
        ))}
      </div>

      {legendTip != null && (
        <p className="ip-seg-legend-tip" role="status">
          <i
            className="ip-seg-cell"
            data-letter={legendTip}
            data-kind={legendTip === "×" ? "reserved" : legendTip === "!" ? "unknown" : "none"}
            aria-hidden
          >
            {legendTip === "□" ? null : legendTip}
          </i>
          <span>
            <b>{SEGMENT_LETTER_LABELS[legendTip]}</b>：{LEGEND_TIP_DETAILS[legendTip]}
          </span>
        </p>
      )}

      {sheetHost != null ? (
        <SegmentCellSheet
          ip={hosts[sheetHost]?.ip ?? ""}
          host={sheetHost}
          selfHost={selfHost}
          letter={letters[sheetHost] ?? null}
          kind={kinds[sheetHost]}
          ptr={grid.results[sheetHost]?.ptr ?? null}
          risks={riskFlags?.[sheetHost] ?? null}
          available={riskAvailable}
          riskReady={riskReady}
          isSelf={sheetHost === selfHost}
          sheetRef={sheetRef}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  );
}
