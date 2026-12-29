import { useCallback } from "react";
import type { MultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import {
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "@/features/ping/pingTasks";
import { stableStringify } from "@/utils/stableStringify";
import type { ThemeDraft } from "./model";
import type { UpdateDraft } from "./useThemeDraft";

function replaceField<K extends keyof ThemeDraft>(
  draft: ThemeDraft,
  key: K,
  value: ThemeDraft[K],
): ThemeDraft {
  return stableStringify(draft[key]) === stableStringify(value)
    ? draft
    : { ...draft, [key]: value };
}

/** 丢掉三项全空的服务器；保留输入原文，否则 “CN2 GIA” 中间的空格打不出来，保存时再归一化。 */
function dropBlankNodes<T extends Record<string, readonly (string | null | undefined)[]>>(
  byNode: T,
): T {
  return Object.fromEntries(
    Object.entries(byNode).filter(
      ([, values]) =>
        Array.isArray(values) && values.some((value) => (value ?? "").trim() !== ""),
    ),
  ) as T;
}

/** 延迟检测相关的草稿编辑：任务绑定、三网全局任务与逐台覆盖。 */
export function useMultiPingDraft(updateDraft: UpdateDraft) {
  const patchBindings = useCallback(
    (updater: (prev: HomepagePingTaskBindings) => HomepagePingTaskBindings) => {
      updateDraft((prev) => ({
        ...prev,
        homepagePingBindings: updater(prev.homepagePingBindings),
      }));
    },
    [updateDraft],
  );

  const patchGlobalTask = useCallback(
    (slot: number, rawValue: string) => {
      updateDraft((prev) => {
        const nextIds = [...prev.homepageMultiPingTaskIds];
        if (rawValue === "") {
          nextIds.splice(slot, 1);
        } else {
          nextIds[slot] = Number(rawValue);
        }
        return replaceField(
          prev,
          "homepageMultiPingTaskIds",
          normalizeHomepageMultiPingTaskIds(nextIds),
        );
      });
    },
    [updateDraft],
  );

  const patchNodeTaskIds = useCallback(
    (next: HomepageMultiPingNodeTaskIds) => {
      const normalized = normalizeHomepageMultiPingNodeTaskIds(next);
      updateDraft((prev) => replaceField(prev, "homepageMultiPingNodeTaskIds", normalized));
    },
    [updateDraft],
  );

  const patchNodeLabels = useCallback(
    (next: HomepageMultiPingNodeLabels) => {
      const pruned = dropBlankNodes(next);
      updateDraft((prev) => replaceField(prev, "homepageMultiPingNodeLabels", pruned));
    },
    [updateDraft],
  );

  const patchNodeRoutes = useCallback(
    (next: MultiPingNodeRoutes) => {
      const pruned = dropBlankNodes(next);
      updateDraft((prev) => replaceField(prev, "multiPingNodeRoutes", pruned));
    },
    [updateDraft],
  );

  return { patchBindings, patchGlobalTask, patchNodeTaskIds, patchNodeLabels, patchNodeRoutes };
}
