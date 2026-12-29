import { SearchX } from "lucide-react";
import { HomeCardsSkeleton } from "@/features/nodes/cards/HomeCardsSkeleton";
import type { HomeGridLayout } from "./homeGridLayout";

/** 数据就绪前先占住总览和网格，避免把等待状态误读成零台在线。 */
export function HomeLoading({ layout }: { layout: HomeGridLayout }) {
  return (
    <div aria-busy="true" aria-label="正在加载节点数据">
      <section className="lp-panel lp-loading home-skeleton-card" aria-hidden="true">
        <span className="home-skeleton-line home-skeleton-line-label" />
        <span className="home-skeleton-line home-skeleton-line-value" />
        <span className="home-skeleton-line home-skeleton-line-sub" />
      </section>
      <HomeCardsSkeleton {...layout} />
    </div>
  );
}

export function HomeNoNodes() {
  return (
    <div className="flex h-[40vh] flex-col items-center justify-center gap-2 text-[var(--text-tertiary)]">
      <span className="text-[15px]">尚未连接到任何节点</span>
      <span className="text-[12px]">等待后端推送或前往管理后台添加</span>
    </div>
  );
}

interface HomeFilterEmptyProps {
  searchText: string;
  onClearSearch: () => void;
  onClearAll: () => void;
}

export function HomeFilterEmpty({ searchText, onClearSearch, onClearAll }: HomeFilterEmptyProps) {
  const copy = searchText
    ? {
        title: "没有匹配的节点",
        hint: `“${searchText}” 未匹配任何节点名称、标签、地区或分组`,
        action: "清除搜索",
        onClick: onClearSearch,
      }
    : {
        title: "当前筛选下没有节点",
        hint: "试试切换分组、地区或关闭只看离线",
        action: "清除筛选",
        onClick: onClearAll,
      };
  return (
    <div className="home-filter-empty" role="status">
      <span className="home-filter-empty-icon" aria-hidden>
        <SearchX size={20} strokeWidth={1.8} />
      </span>
      <p className="home-filter-empty-title">{copy.title}</p>
      <p className="home-filter-empty-sub">{copy.hint}</p>
      <button type="button" className="home-filter-empty-action" onClick={copy.onClick}>
        {copy.action}
      </button>
    </div>
  );
}
