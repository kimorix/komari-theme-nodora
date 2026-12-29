import * as React from "react";
import { useSearchParams } from "react-router";
import {
  applyHomeFilterParams,
  HOME_SEARCH_MAX_LENGTH,
  parseHomeFilterParams,
  type HomeFilterState,
} from "./homeFilters";

const QUERY_URL_DELAY_MS = 180;

interface HomeFiltersController {
  state: HomeFilterState;
  /** 搜索框的即时值;URL 中的 q 稍后防抖写入。 */
  query: string;
  setQuery: (query: string) => void;
  setGroup: (group: string) => void;
  setRegion: (region: string) => void;
  setOfflineOnly: (offlineOnly: boolean) => void;
  /** 一次写入多个键(同一 tick 多次 replace 会互相覆盖,组合改动必须走这里)。 */
  patch: (patch: Partial<HomeFilterState>) => void;
}

/**
 * 首页筛选状态 ⇄ URL 查询参数(group/region/q/offline)。一律 replace,不污染历史栈;
 * 只改这四个键,?view=theme-manage、?mock=1 等其它参数原样保留。
 * 从详情页返回:详情页按来源记录 navigate(-1) 回到带参数的首页,URL 即状态,无需另存。
 */
export function useHomeFilters(): HomeFiltersController {
  const [searchParams, setSearchParams] = useSearchParams();
  const urlState = React.useMemo(() => parseHomeFilterParams(searchParams), [searchParams]);
  const [query, setQueryState] = React.useState(urlState.query);
  const lastUrlQuery = React.useRef(urlState.query);

  const update = React.useCallback(
    (patch: Partial<HomeFilterState>) => {
      if (patch.query !== undefined) {
        const nextQuery = patch.query.slice(0, HOME_SEARCH_MAX_LENGTH);
        lastUrlQuery.current = nextQuery;
        setQueryState(nextQuery);
      }
      setSearchParams(
        (prev) => applyHomeFilterParams(prev, { ...parseHomeFilterParams(prev), ...patch }),
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  // URL 被外部改动(恢复、前进后退)时同步到输入框;自己防抖写入的值不回灌,避免打字时被旧值覆盖。
  React.useEffect(() => {
    if (urlState.query === lastUrlQuery.current) {
      return;
    }
    lastUrlQuery.current = urlState.query;
    setQueryState(urlState.query);
  }, [urlState.query]);

  React.useEffect(() => {
    if (query === lastUrlQuery.current) {
      return;
    }
    const timer = window.setTimeout(() => {
      lastUrlQuery.current = query;
      update({ query });
    }, QUERY_URL_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [query, update]);

  const setQuery = React.useCallback((value: string) => {
    setQueryState(value.slice(0, HOME_SEARCH_MAX_LENGTH));
  }, []);
  const setGroup = React.useCallback((group: string) => update({ group }), [update]);
  const setRegion = React.useCallback((region: string) => update({ region }), [update]);
  const setOfflineOnly = React.useCallback(
    (offlineOnly: boolean) => update({ offlineOnly }),
    [update],
  );

  const state = React.useMemo<HomeFilterState>(
    () => ({ ...urlState, query }),
    [urlState, query],
  );

  return { state, query, setQuery, setGroup, setRegion, setOfflineOnly, patch: update };
}
