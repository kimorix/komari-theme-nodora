import type { StoredThemeSettings } from "@/features/settings/themeSettingsStore";
import { normalizeThemeSettings } from "@/features/settings/themeSettings";
import { normalizeNodeIdentityList } from "@/features/nodes/model/nodeIdentity";
import type { HomepagePingTaskBindings } from "@/features/ping/pingTasks";
import { stableStringify } from "@/utils/stableStringify";
import {
  draftFromSettings,
  draftToSettings,
  invertBindings,
  pruneBindings,
  type ThemeDraft,
} from "./model";

/**
 * 设置页保存的三方合并：base 是开始编辑时的服务端值，draft 是当前表单，remote 是服务端最新值。
 * 只有本页真正改过的项才落到 remote 上，其余一律以 remote 为准。
 */

type DraftKey = keyof ThemeDraft;

// 普通字段按项记冲突。映射另记有分歧的节点或视图，避免改了别的条目也一直提示。
type FieldConflict = true | ReadonlySet<string>;
export type DraftConflicts = ReadonlyMap<DraftKey, FieldConflict>;

interface MergeResult<T> {
  value: T;
  /** 两边改了同一处且改得不一样；以本页为准，但要告诉用户。 */
  conflict?: FieldConflict;
}

/** 以 uuid / 视图为键的映射：逐条合并，两端各改一台互不影响。 */
const RECORD_KEYS: ReadonlySet<DraftKey> = new Set<DraftKey>([
  "cardStyleByView",
  "homepageMultiPingNodeTaskIds",
  "homepageMultiPingNodeLabels",
  "multiPingNodeRoutes",
  "trafficResetDays",
  "costPremiums",
]);

/** 多行文本形式的节点名单：按条目增删合并。 */
const LIST_TEXT_KEYS: ReadonlySet<DraftKey> = new Set<DraftKey>([
  "hiddenNodesText",
  "costIgnoredText",
]);

/**
 * 归一化时互相参照的设置，写其中一项必须连带写另一项：
 * 方向缺省时跟随字段、视图风格与总默认相同时会被省略，只写一半会让另一半换了含义。
 */
const LINKED_SETTING_KEYS: ReadonlyArray<readonly string[]> = [
  ["homeSortField", "homeSortDirection"],
  ["defaultCardStyle", "cardStyleByView"],
];

function isSame(left: unknown, right: unknown): boolean {
  return Object.is(left, right) || stableStringify(left) === stableStringify(right);
}

function mergeRecord(
  base: Record<string, unknown>,
  draft: Record<string, unknown>,
  remote: Record<string, unknown>,
  pending?: ReadonlySet<string>,
): MergeResult<Record<string, unknown>> {
  const merged = { ...remote };
  const conflicts = new Set<string>();
  for (const key of new Set([...Object.keys(base), ...Object.keys(draft)])) {
    if (isSame(base[key], draft[key])) {
      continue;
    }
    if ((pending?.has(key) || !isSame(base[key], remote[key])) && !isSame(draft[key], remote[key])) {
      conflicts.add(key);
    }
    if (key in draft) {
      merged[key] = draft[key];
    } else {
      delete merged[key];
    }
  }
  return { value: merged, conflict: conflicts.size ? conflicts : undefined };
}

/** 每台服务器最多绑一个任务，按服务器合并才不会合出一台绑两个任务。 */
function mergeBindings(
  base: HomepagePingTaskBindings,
  draft: HomepagePingTaskBindings,
  remote: HomepagePingTaskBindings,
  pending?: ReadonlySet<string>,
): MergeResult<HomepagePingTaskBindings> {
  const merged = mergeRecord(
    Object.fromEntries(invertBindings(base)),
    Object.fromEntries(invertBindings(draft)),
    Object.fromEntries(invertBindings(remote)),
    pending,
  );
  const bindings: HomepagePingTaskBindings = {};
  for (const [clientUuid, taskId] of Object.entries(merged.value)) {
    (bindings[String(taskId)] ??= []).push(clientUuid);
  }
  return { value: pruneBindings(bindings), conflict: merged.conflict };
}

/** 名单只有加入和移出，两端的改动总能同时成立；保留用户正在输入的原文，只增删对方改动的条目。 */
function mergeListText(base: string, draft: string, remote: string): MergeResult<string> {
  const baseItems = new Set(normalizeNodeIdentityList(base));
  const draftItems = new Set(normalizeNodeIdentityList(draft));
  const remoteItems = new Set(normalizeNodeIdentityList(remote));
  const removed = [...draftItems].filter((item) => baseItems.has(item) && !remoteItems.has(item));
  const added = [...remoteItems].filter((item) => !baseItems.has(item) && !draftItems.has(item));
  if (removed.length === 0 && added.length === 0) {
    return { value: draft };
  }
  const kept = [...draftItems].filter((item) => !removed.includes(item));
  return { value: [...kept, ...added].join("\n") };
}

function mergeField(
  key: DraftKey,
  base: ThemeDraft,
  draft: ThemeDraft,
  remote: ThemeDraft,
  pending?: FieldConflict,
): MergeResult<unknown> {
  if (isSame(base[key], draft[key]) || isSame(draft[key], remote[key])) {
    return { value: remote[key] };
  }
  if (!pending && isSame(base[key], remote[key])) {
    return { value: draft[key] };
  }
  const pendingEntries = pending === true ? undefined : pending;
  if (key === "homepagePingBindings") {
    return mergeBindings(base[key], draft[key], remote[key], pendingEntries);
  }
  if (RECORD_KEYS.has(key)) {
    return mergeRecord(
      base[key] as Record<string, unknown>,
      draft[key] as Record<string, unknown>,
      remote[key] as Record<string, unknown>,
      pendingEntries,
    );
  }
  if (LIST_TEXT_KEYS.has(key)) {
    return mergeListText(String(base[key]), String(draft[key]), String(remote[key]));
  }
  return { value: draft[key], conflict: true };
}

/** 用户改回服务端值时立即消除对应冲突，后续再次编辑从当前基线开始。 */
export function retainDraftConflicts(
  pending: DraftConflicts,
  baseline: ThemeDraft,
  draft: ThemeDraft,
): DraftConflicts {
  if (!pending.size) {
    return pending;
  }
  const remaining = new Map<DraftKey, FieldConflict>();
  for (const [key, previous] of pending) {
    const { conflict } = mergeField(key, baseline, draft, baseline, previous);
    if (conflict) {
      remaining.set(key, conflict);
    }
  }
  return remaining;
}

export function mergeThemeDraft(
  base: ThemeDraft,
  draft: ThemeDraft,
  remote: ThemeDraft,
  pending?: DraftConflicts,
): { draft: ThemeDraft; conflicts: DraftConflicts } {
  const merged = { ...remote };
  const conflicts = new Map<DraftKey, FieldConflict>();
  for (const key of Object.keys(remote) as DraftKey[]) {
    const { value, conflict } = mergeField(key, base, draft, remote, pending?.get(key));
    Object.assign(merged, { [key]: value });
    if (conflict) {
      conflicts.set(key, conflict);
    }
  }
  return { draft: merged, conflicts };
}

/**
 * 自动识别填进表单的三网任务只是建议，不是站长的选择：别处已经配好任务时让位，
 * 不拿建议去覆盖。
 */
export function discardSupersededSuggestion(
  base: ThemeDraft,
  draft: ThemeDraft,
  remote: ThemeDraft,
  suggestedTaskIds: readonly number[] | null,
): ThemeDraft {
  const untouched =
    suggestedTaskIds != null && isSame(draft.homepageMultiPingTaskIds, suggestedTaskIds);
  if (!untouched || remote.homepageMultiPingTaskIds.length === 0) {
    return draft;
  }
  return { ...draft, homepageMultiPingTaskIds: base.homepageMultiPingTaskIds };
}

/**
 * 把表单改动写进服务端最新设置。没改过的项连原始值都不动：
 * 未托管字段、流量基线、旧版字段写法都原样保留。
 */
export function applyDraftToSettings(
  latest: StoredThemeSettings,
  base: ThemeDraft,
  draft: ThemeDraft,
  suggestedTaskIds: readonly number[] | null = null,
  pending?: DraftConflicts,
): { settings: StoredThemeSettings; conflicts: DraftKey[] } {
  const remoteDraft = draftFromSettings(normalizeThemeSettings(latest));
  const merged = mergeThemeDraft(
    base,
    discardSupersededSuggestion(base, draft, remoteDraft, suggestedTaskIds),
    remoteDraft,
    pending,
  );
  const before = draftToSettings(remoteDraft) as StoredThemeSettings;
  const after = draftToSettings(merged.draft) as StoredThemeSettings;
  const changed = new Set(Object.keys(after).filter((key) => !isSame(before[key], after[key])));
  for (const group of LINKED_SETTING_KEYS) {
    if (group.some((key) => changed.has(key))) {
      group.forEach((key) => changed.add(key));
    }
  }
  const settings: StoredThemeSettings = { ...latest };
  for (const key of changed) {
    settings[key] = after[key];
  }
  // 早期单任务字段，已被 homepagePingBindings 取代。
  delete settings.homepagePingTask;
  return { settings, conflicts: [...merged.conflicts.keys()] };
}
