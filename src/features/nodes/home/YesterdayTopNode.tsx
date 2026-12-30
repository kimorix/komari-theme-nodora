import * as React from "react";
import { Link } from "react-router";
import { ChevronRight } from "lucide-react";
import { Flag } from "@/components/ui/Flag";
import { useHourlyClock } from "@/hooks/useClock";
import { useMediaQuery } from "@/hooks/useMediaQuery";
import { useTodayTrafficStats } from "@/features/traffic/hooks/useTodayTrafficStats";
import { useYesterdayTopSnapshot } from "@/features/traffic/hooks/useYesterdayTopSnapshot";
import { useYesterdayTrafficStats } from "@/features/traffic/hooks/useYesterdayTrafficStats";
import {
  SNAPSHOT_COVERAGE_THRESHOLD,
  yesterdayDateString,
} from "@/features/traffic/model/yesterdayTopSnapshot";
import { formatBytes, formatTrafficDirs } from "@/utils/format";
import { pickTopTrafficNode, type TopTrafficPick } from "@/features/traffic/model/trafficCompare";
import { REDUCED_MOTION_QUERY } from "@/utils/mediaQuery";

export interface YesterdayTopNodeSource {
  uuid: string;
  name: string;
  region: string;
}

type StripItem = {
  key: "yesterday" | "today";
  label: string;
  node: YesterdayTopNodeSource;
  total: string;
  dirs: string;
  flagged: boolean;
  title: string;
  ariaLabel: string;
};

const AUTO_ADVANCE_MS = 3000;
const SWIPE_THRESHOLD_PX = 30;

/**
 * 三条数据来源（昨日快照 / 昨日现算 / 今日）共用一条拼装逻辑，差别只有标题前缀与
 * 是否标不完整：昨日两条标（自身不完整或其它节点不完整），今日不标。
 */
function buildStripItem({
  key,
  label,
  nodes,
  top,
  titlePrefix,
  withFlag,
}: {
  key: StripItem["key"];
  label: string;
  nodes: readonly YesterdayTopNodeSource[];
  top: TopTrafficPick | null;
  titlePrefix: string;
  withFlag: boolean;
}): StripItem | null {
  const node = top ? nodes.find((item) => item.uuid === top.uuid) : undefined;
  if (!top || !node) {
    return null;
  }
  const total = formatBytes(top.total);
  const dirs = formatTrafficDirs(top.trafficUp, top.trafficDown);
  const flagged = withFlag && (top.incomplete || top.othersIncomplete);
  const note = top.incomplete
    ? "该节点昨日采样覆盖不足一整天，数据不完整，仅供参考"
    : "部分节点昨日数据不完整，排名仅供参考";
  const title = `${titlePrefix}${node.name} · ${total}（${dirs}）${flagged ? `\n${note}` : ""}`;
  return {
    key,
    label,
    node,
    total,
    dirs,
    flagged,
    title,
    ariaLabel: `${title.replace(/\n/g, "，")}，查看节点详情`,
  };
}

/**
 * 首页总览“昨日最多 → 今日最多”单条轮播（总览四卡下方的细信息条）：
 * 一条里先滚昨日最多、滚完接今日最多、再循环；昨日与今日复用各自的批量查询
 * （与流量页、列表同一缓存键规则），今日只取 summary（只要合计，不要逐点采样）。
 * 哪边没数据就跳过哪边，只剩一条时静态显示，两边都没数据时整条不渲染、不占位。
 * 多于一条时每 3 秒自动切一条，手指左右滑可手动切；减动效时不自动切。
 */
export const YesterdayTopNode = React.memo(function YesterdayTopNode({ nodes }: { nodes: readonly YesterdayTopNodeSource[] }) {
  const uuids = React.useMemo(() => nodes.map((node) => node.uuid), [nodes]);
  const yesterdayQuery = useYesterdayTrafficStats(uuids);
  const snapshotQuery = useYesterdayTopSnapshot();
  const now = useHourlyClock();
  const todayQuery = useTodayTrafficStats(uuids, now, "summary");
  // 快照日期必须等于北京时间昨日：服务端在 23:55 冻结当天、00:10 补昨天的快照，
  // 日期对不上（快照缺失、未生成、或主题刚更新丢了文件）时回退现算。
  const yesterdayStr = yesterdayDateString(now);

  const items = React.useMemo<StripItem[]>(() => {
    const out: StripItem[] = [];
    const snapshot = snapshotQuery.data;
    if (snapshot && snapshot.date === yesterdayStr) {
      const top = pickTopTrafficNode(
        uuids.flatMap((uuid) => {
          const node = snapshot.nodes.find((item) => item.uuid === uuid);
          return node
            ? [
                {
                  uuid,
                  trafficUp: node.trafficUp,
                  trafficDown: node.trafficDown,
                  hasSamples: node.hasSamples,
                  incomplete: node.coverage < SNAPSHOT_COVERAGE_THRESHOLD,
                },
              ]
            : [];
        }),
      );
      const item = buildStripItem({
        key: "yesterday",
        label: "昨日最多",
        nodes,
        top,
        titlePrefix: "昨日用量最多：",
        withFlag: true,
      });
      if (item) {
        out.push(item);
      }
    } else if (yesterdayQuery.data?.byUuid) {
      const byUuid = yesterdayQuery.data.byUuid;
      const top = pickTopTrafficNode(
        uuids.flatMap((uuid) => {
          const result = byUuid[uuid];
          return result ? [{ ...result.stat, uuid, incomplete: result.incomplete }] : [];
        }),
      );
      const item = buildStripItem({
        key: "yesterday",
        label: "昨日最多",
        nodes,
        top,
        titlePrefix: "昨日用量最多：",
        withFlag: true,
      });
      if (item) {
        out.push(item);
      }
    }
    const rows = todayQuery.data?.rows ?? [];
    if (rows.length > 0) {
      const top = pickTopTrafficNode(
        rows.map((row) => ({
          uuid: row.uuid,
          trafficUp: row.trafficUp,
          trafficDown: row.trafficDown,
          hasSamples: row.hasSamples,
        })),
      );
      const item = buildStripItem({
        key: "today",
        label: "今日最多",
        nodes,
        top,
        titlePrefix: "今日用量最多（截至目前）：",
        withFlag: false,
      });
      if (item) {
        out.push(item);
      }
    }
    return out;
  }, [yesterdayQuery.data, snapshotQuery.data, yesterdayStr, todayQuery.data, uuids, nodes]);

  // index=当前条，prev=上一条：离场那条向上淡出，新的一条从下方淡入上移。
  const [slide, setSlide] = React.useState<{ index: number; prev: number | null }>({
    index: 0,
    prev: null,
  });
  const { index, prev: prevIndex } = slide;
  const [paused, setPaused] = React.useState(false);
  const touchStartX = React.useRef<number | null>(null);
  // 订阅式读取：用户中途打开“减弱动态效果”也立刻停掉自动轮播（审查 #5/#8）。
  const reducedMotion = useMediaQuery(REDUCED_MOTION_QUERY);
  const itemRefs = React.useRef<Array<HTMLAnchorElement | null>>([]);
  // 键盘切换后把焦点挪到新的当前条：旧条会变成 aria-hidden + tabIndex=-1，焦点不能留在上面。
  const focusAfterSwitch = React.useRef(false);

  const goTo = (next: number) => {
    setSlide((current) =>
      current.index === next ? current : { index: next, prev: current.index },
    );
  };

  React.useEffect(() => {
    if (!focusAfterSwitch.current) {
      return;
    }
    focusAfterSwitch.current = false;
    itemRefs.current[index]?.focus();
  }, [index]);

  // 条目数变化时回到第一条，保证顺序永远是昨日在前、今日在后。
  React.useEffect(() => {
    setSlide({ index: 0, prev: null });
  }, [items.length]);

  // 只有多于一条时才轮播；悬停/聚焦时暂停；减动效时不自动切，留给小点按钮、←/→ 与手动滑动。
  React.useEffect(() => {
    if (items.length < 2 || paused || reducedMotion) {
      return undefined;
    }
    const id = window.setInterval(() => {
      setSlide((current) => ({
        index: (current.index + 1) % items.length,
        prev: current.index,
      }));
    }, AUTO_ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [items.length, paused, reducedMotion]);

  if (items.length === 0) {
    return null;
  }
  const safeIndex = Math.min(index, items.length - 1);
  const multiple = items.length > 1;

  return (
    <div
      className="yesterday-top top-traffic-strip"
      data-multiple={multiple ? "true" : "false"}
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          setPaused(true);
        }
      }}
      onPointerLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onKeyDown={(event) => {
        if (!multiple || (event.key !== "ArrowLeft" && event.key !== "ArrowRight")) {
          return;
        }
        event.preventDefault();
        const step = event.key === "ArrowRight" ? 1 : -1;
        // 焦点在链接上时跟到新的一条；焦点在小点按钮上时留在按钮上。
        focusAfterSwitch.current = event.target instanceof HTMLAnchorElement;
        goTo((safeIndex + step + items.length) % items.length);
      }}
    >
      <div
        className="top-traffic-viewport"
        aria-live="off"
        onTouchStart={(event) => {
          touchStartX.current = event.touches[0]?.clientX ?? null;
        }}
        onTouchEnd={(event) => {
          const start = touchStartX.current;
          touchStartX.current = null;
          if (start === null || !multiple) {
            return;
          }
          const end = event.changedTouches[0]?.clientX;
          if (end === undefined) {
            return;
          }
          const dx = end - start;
          if (dx < -SWIPE_THRESHOLD_PX) {
            goTo((safeIndex + 1) % items.length);
          } else if (dx > SWIPE_THRESHOLD_PX) {
            goTo((safeIndex - 1 + items.length) % items.length);
          }
        }}
      >
        {items.map((item, position) => {
          const inactiveState = position === prevIndex ? "leaving" : "waiting";
          const state = position === safeIndex ? "active" : inactiveState;
          return (
            <Link
              key={item.key}
              to={`/instance/${encodeURIComponent(item.node.uuid)}`}
              ref={(node) => {
                itemRefs.current[position] = node;
              }}
              className="top-traffic-item"
              data-state={state}
              data-kind={item.key}
              title={item.title}
              aria-label={item.ariaLabel}
              aria-hidden={state === "active" ? undefined : true}
              tabIndex={state === "active" ? undefined : -1}
            >
              <span className="yesterday-top-tag" data-kind={item.key}>
                <span className="yesterday-top-tag-day">{item.key === "yesterday" ? "昨日" : "今日"}</span>
                <span className="yesterday-top-tag-rest">最多</span>
              </span>
              <span className="yesterday-top-node">
                <Flag region={item.node.region} size={13} />
                <span className="yesterday-top-name">{item.node.name}</span>
              </span>
              <span className="yesterday-top-figure">
                <span className="yesterday-top-total tabular">{item.total}</span>
                {item.flagged && (
                  <span className="yesterday-top-warn" aria-hidden>
                    <span className="yesterday-top-warn-dot" />
                    <span className="yesterday-top-warn-text">仅供参考</span>
                  </span>
                )}
              </span>
              <span className="yesterday-top-dirs tabular">{item.dirs}</span>
            </Link>
          );
        })}
      </div>
      {multiple && (
        <span className="yesterday-top-dots" role="group" aria-label="切换昨日 / 今日最多（也可用 ← →）">
          {items.map((item, position) => (
            <button
              key={item.key}
              type="button"
              className="yesterday-top-dot"
              data-active={position === safeIndex ? "true" : "false"}
              aria-label={`显示${item.label}`}
              aria-pressed={position === safeIndex}
              onClick={() => goTo(position)}
            />
          ))}
        </span>
      )}
      <ChevronRight className="yesterday-top-chevron" size={14} strokeWidth={2.2} aria-hidden />
    </div>
  );
});
