import { useCallback, useEffect } from "react";
import { useLocation, useSearchParams } from "react-router";
import {
  resolveSplitSelection,
  splitNeighbor,
  SPLIT_SELECTED_PARAM,
  type SplitDevice,
} from "./splitView";

export interface SplitSelectionState {
  selected: string | null;
  /** 选中项在当前结果里的序号；没有选中时为 -1。 */
  index: number;
  prev: string | null;
  next: string | null;
  /** 改写 `?sel=`（replace，不多出历史）；null 删掉参数。 */
  select: (uuid: string | null) => void;
}

/** 分栏选中项：以 URL 为准，被筛掉时落到结果第一台并改写 URL。 */
export function useSplitSelection(uuids: string[], device: SplitDevice): SplitSelectionState {
  const [searchParams, setSearchParams] = useSearchParams();
  const { state } = useLocation();
  const { selected, rewrite } = resolveSplitSelection(
    uuids,
    searchParams.get(SPLIT_SELECTED_PARAM),
    device,
  );

  const select = useCallback(
    (next: string | null) => {
      setSearchParams(
        (current) => {
          const params = new URLSearchParams(current);
          if (next) {
            params.set(SPLIT_SELECTED_PARAM, next);
          } else {
            params.delete(SPLIT_SELECTED_PARAM);
          }
          return params;
        },
        { replace: true, preventScrollReset: true, state },
      );
    },
    [state, setSearchParams],
  );

  useEffect(() => {
    if (rewrite !== undefined) {
      select(rewrite);
    }
  }, [rewrite, select]);

  return {
    selected,
    index: selected ? uuids.indexOf(selected) : -1,
    prev: splitNeighbor(uuids, selected, -1),
    next: splitNeighbor(uuids, selected, 1),
    select,
  };
}
