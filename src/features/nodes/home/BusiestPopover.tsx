import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Gauge } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { useHomeNodeSummaries } from "@/hooks/useNode";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { useBusiestLocations } from "@/features/nodes/hooks/useBusiestLocations";
import { formatByteRateLabel } from "@/utils/format";
import {
  BUSIEST_SAMPLE_WINDOW,
  selectBusiestNodes,
  updateStableBusiest,
  type StableBusiestState,
} from "@/features/nodes/model/busiest";
import { NodePopover } from "@/components/ui/NodePopover";

/**
 * 速率签名:节点在线状态与上下行速率拼起来,每秒 tick 前对比新旧,
 * 没变就不 setTick(均值与榜单都由 summaries 派生,输入不变算出来也一样)。
 */
function ratesSignature(
  summaries: ReadonlyArray<{
    uuid: string;
    online: boolean | null;
    netUp: number;
    netDown: number;
  }>,
): string {
  return summaries
    .map((node) => `${node.uuid}:${node.online === true ? 1 : 0}:${node.netUp}:${node.netDown}`)
    .join("|");
}

/**
 * 总览「实时带宽」卡右上角的仪表盘入口,点开出实时最忙 Top 3。
 * 仪表盘用香槟金描边:流量统计已用柱状图语义,这里绝不能用柱状图图标。
 * 速率每秒刷新;地点行只在登录后出现,没数据的节点只省略该行,不显示 0、不留占位。
 * 名次防抖:名次不直接取瞬时速率,先取每节点最近 3 个采样的均值,
 * 再进稳定状态机(候选榜连续稳定 3 拍才换榜,离线立即下榜,和当前显示一致就不更新);
 * 行内速率仍取实时值,数字每秒动,名次不跟着跳。
 */
export function BusiestPopover() {
  const allSummaries = useHomeNodeSummaries();
  const visibleMeta = useVisibleNodes();
  const nameByUuid = useMemo(
    () => new Map(visibleMeta.map((meta) => [meta.uuid, meta.name])),
    [visibleMeta],
  );
  // 与首页同一可见性口径：被隐藏的节点不能从榜单里露出名字和速率。
  const summaries = useMemo(
    () => allSummaries.filter((node) => nameByUuid.has(node.uuid)),
    [allSummaries, nameByUuid],
  );
  const { data: me } = useAuth();
  const loggedIn = me?.logged_in === true;
  const [open, setOpen] = useState(false);
  // 榜单状态放前面:每秒 tick 是否推进,要看有没有候选榜在等确认。
  const [stable, setStable] = useState<StableBusiestState>({ displayed: [], pending: null });
  // 每秒刷新:即使 ws 推送间隔拉长,弹窗里的速率也按秒更新。
  // 但速率没变时不 setTick:均值与榜单都由 summaries 派生,输入不变算出来也一样,
  // 重渲染纯属浪费;只有待确认的候选榜需要每秒一拍推进 3 拍确认,此时才继续 tick,
  // 否则刚出现候选榜、速率随即稳住时,换榜会永远等不到确认。
  const [tick, setTick] = useState(0);
  const summariesRef = useRef(summaries);
  const pendingRef = useRef<StableBusiestState["pending"]>(null);
  const prevRatesSignatureRef = useRef<string | null>(null);

  useEffect(() => {
    summariesRef.current = summaries;
  }, [summaries]);
  useEffect(() => {
    pendingRef.current = stable.pending;
  }, [stable.pending]);

  useEffect(() => {
    if (!open) {
      return;
    }
    const id = window.setInterval(() => {
      const signature = ratesSignature(summariesRef.current);
      if (prevRatesSignatureRef.current === null) {
        prevRatesSignatureRef.current = signature;
        return;
      }
      if (signature !== prevRatesSignatureRef.current) {
        prevRatesSignatureRef.current = signature;
        setTick((value) => value + 1);
        return;
      }
      // 速率没变:只有候选榜在等确认时才继续 tick 推进状态机,否则这一秒什么都不做。
      if (pendingRef.current !== null) {
        setTick((value) => value + 1);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [open]);

  // 速率环:每节点最近 BUSIEST_SAMPLE_WINDOW 个采样取均值,瞬时 burst 不直接决定名次。
  // 均值只在 summaries 变化时重算(存在 meanRef 里);每秒 tick 只推进确认状态机,不重算。
  const ringRef = useRef(new Map<string, number[]>());
  const meanRef = useRef(new Map<string, number>());
  useEffect(() => {
    const ring = ringRef.current;
    const seen = new Set<string>();
    for (const node of summaries) {
      seen.add(node.uuid);
      const total = (node.netUp || 0) + (node.netDown || 0);
      const arr = ring.get(node.uuid);
      if (arr) {
        arr.push(total);
        if (arr.length > BUSIEST_SAMPLE_WINDOW) {
          arr.shift();
        }
      } else {
        ring.set(node.uuid, [total]);
      }
    }
    for (const uuid of ring.keys()) {
      if (!seen.has(uuid)) {
        ring.delete(uuid);
      }
    }
    // 均值随采样一起算好:输入(summaries)没变时,tick 不会再全量跑一遍。
    const mean = new Map<string, number>();
    for (const node of summaries) {
      const arr = ring.get(node.uuid);
      mean.set(
        node.uuid,
        arr && arr.length ? arr.reduce((sum, value) => sum + value, 0) / arr.length : 0,
      );
    }
    meanRef.current = mean;
  }, [summaries]);

  // 稳定榜单:每拍按均值速率算候选榜,进状态机(稳定 3 拍才换榜,离线立即下榜)。
  useEffect(() => {
    if (!open) {
      return;
    }
    // 均值取 ring effect 里算好的缓存;tick 只推进确认,不重算均值。
    const mean = meanRef.current;
    // 均值当 netUp 传进去排(总和即均值);行内显示的速率下面另取实时值,不用这里的快照。
    // 全量排名(不限 3 名):滞回门要拿被挤者的均值,得看到 3 名开外的节点。
    const ranked = selectBusiestNodes(
      summaries.map((node) => ({
        uuid: node.uuid,
        online: node.online,
        netUp: mean.get(node.uuid) ?? 0,
        netDown: 0,
      })),
      summaries.length,
    ).map((entry) => ({ uuid: entry.uuid, mean: entry.total }));
    const onlineUuids = new Set(
      summaries.filter((node) => node.online === true).map((node) => node.uuid),
    );
    setStable((previous) => updateStableBusiest(previous, ranked, onlineUuids));
  }, [summaries, tick, open]);

  // 关弹窗清空榜单:下次打开首榜直接上榜,不拿旧榜顶 3 秒。
  // 必须用 useCallback 包住:NodePopover 有个 effect 依赖 onOpenChange 的引用,
  // 每渲染都换新函数会让它每轮都回调;回调里 setStable 一个新对象又触发渲染,
  // 就成了死循环(之前这里直接传箭头函数,触发过 Maximum update depth)。
  // 保险起见,榜单本来就是空的时不建新对象,直接返回原 state。
  const handleOpenChange = useCallback((next: boolean) => {
    setOpen(next);
    if (!next) {
      setStable((previous) =>
        previous.displayed.length === 0 && previous.pending === null
          ? previous
          : { displayed: [], pending: null },
      );
    }
  }, []);

  // 行内速率取实时值:名次稳住不动,数字照样每秒更新。
  const liveByUuid = useMemo(
    () => new Map(summaries.map((node) => [node.uuid, node])),
    [summaries],
  );
  const rows = useMemo(
    () =>
      stable.displayed.map((uuid, index) => {
        const live = liveByUuid.get(uuid);
        return { uuid, rank: index + 1, netUp: live?.netUp ?? 0, netDown: live?.netDown ?? 0 };
      }),
    [stable.displayed, liveByUuid],
  );

  const uuids = useMemo(() => rows.map((row) => row.uuid), [rows]);
  const { locations, failed, ageLabel, isError: busiestError } = useBusiestLocations(
    loggedIn && open,
    uuids,
  );

  // HTTP 面板没有同源 /busiest 路由(直接 IP:25774 访问、无反代),地点只能走
  // 明文跨端口请求,服务端又无签名机制、完整性校验做不了:只在地点行真的出现
  // 时在弹窗底部给一句知情提示,不拦截、不造假数据。
  const showHttpNote =
    loggedIn &&
    typeof window !== "undefined" &&
    window.location.protocol !== "https:" &&
    rows.some((entry) => (locations[entry.uuid]?.length ?? 0) > 0);

  return (
    <NodePopover
      label="实时最忙"
      width={380}
      onOpenChange={handleOpenChange}
      trigger={
        <button
          type="button"
          className="overview-card-action busiest-trigger"
          aria-label="实时最忙"
          title="实时最忙"
        >
          <Gauge size={15} strokeWidth={2.2} aria-hidden />
        </button>
      }
    >
      <div className="node-mini-popover-title">实时最忙</div>
      <p className="node-mini-popover-sub">按上下行之和排序,仅统计在线节点</p>
      {rows.length === 0 ? (
        <p className="node-mini-popover-empty">暂无在线节点</p>
      ) : (
        <div className="busiest-popover-rows">
          {rows.map((entry) => {
            const labels = locations[entry.uuid];
            return (
              <div key={entry.uuid} className="busiest-popover-row">
                <span className="busiest-popover-rank" data-rank={entry.rank}>
                  {entry.rank}
                </span>
                <span className="busiest-popover-main">
                  <span className="busiest-popover-line1">
                    <span className="busiest-popover-name" title={nameByUuid.get(entry.uuid) ?? entry.uuid}>
                      {nameByUuid.get(entry.uuid) ?? entry.uuid}
                    </span>
                    <span className="busiest-popover-rates">
                      <span className="busiest-rate-up">↑ {formatByteRateLabel(entry.netUp)}</span>
                      <span className="busiest-rate-down">↓ {formatByteRateLabel(entry.netDown)}</span>
                    </span>
                  </span>
                  {/* 地点行仅登录可见;没数据(未部署汇总服务、近 5 分钟无数据)只省略该行;
                      服务端说这台没查成、又没有旧地点可用时写明读取失败。
                      失败时保留的旧地点标新鲜度(“3 分钟前的数据”),与“无数据”区分。 */}
                  {loggedIn && labels && labels.length > 0 && (
                    <span
                      className="busiest-popover-location"
                      title={
                        ageLabel(entry.uuid)
                          ? `地点服务异常，显示的是 ${ageLabel(entry.uuid)}的数据`
                          : busiestError
                            ? "地点服务异常"
                            : undefined
                      }
                    >
                      来自 {labels.join("、")}
                      {ageLabel(entry.uuid) ? `（${ageLabel(entry.uuid)}的数据）` : ""}
                    </span>
                  )}
                  {loggedIn && !labels?.length && failed.has(entry.uuid) && (
                    <span className="busiest-popover-location">地点读取失败</span>
                  )}
                </span>
              </div>
            );
          })}
        </div>
      )}
      {showHttpNote && (
        <p className="busiest-popover-http-note">当前为 HTTP 连接，地点经明文传输</p>
      )}
    </NodePopover>
  );
}
