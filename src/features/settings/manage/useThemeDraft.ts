import * as React from "react";
import { PUBLIC_CONFIG_QUERY_KEY } from "@/features/settings/usePublicConfig";
import { updateThemeSettings } from "@/features/settings/themeSettingsStore";
import { DEFAULT_THEME_SETTINGS, normalizeThemeSettings } from "@/features/settings/themeSettings";
import { isCostRateApiUrlValid } from "@/features/billing/exchangeRates";
import { HOMEPAGE_MULTI_PING_TASK_COUNT } from "@/features/ping/pingTasks";
import { isAuthError } from "@/services/http/apiClient";
import { queryClient } from "@/services/http/queryClient";
import type { PublicConfig, ThemeSettings } from "@/types/komari";
import {
  draftFromSettings,
  draftToSettings,
  managedSettingsSignature,
  type ThemeDraft,
} from "./model";
import {
  applyDraftToSettings,
  discardSupersededSuggestion,
  mergeThemeDraft,
  retainDraftConflicts,
  type DraftConflicts,
} from "./settingsMerge";

export type UpdateDraft = (updater: (draft: ThemeDraft) => ThemeDraft) => void;

interface DraftForm {
  /** 表单从哪份服务端设置改起；三方合并与“有没有改动”都以它为准。 */
  baseline: ThemeDraft;
  draft: ThemeDraft;
  conflicts: DraftConflicts;
  seeded: boolean;
  /** 自动识别填入的三网任务，区别于站长自己选的。 */
  suggestedTaskIds: number[] | null;
}

function createInitialForm(): DraftForm {
  const draft = draftFromSettings(DEFAULT_THEME_SETTINGS);
  return { baseline: draft, draft, conflicts: new Map(), seeded: false, suggestedTaskIds: null };
}

function draftSignature(draft: ThemeDraft): string {
  return managedSettingsSignature(
    draftToSettings(draft) as ThemeSettings & Record<string, unknown>,
  );
}

/** 服务端设置变了：没改过的项跟着更新，正在编辑的项保留。 */
function rebaseForm(form: DraftForm, remote: ThemeDraft): DraftForm {
  if (!form.seeded) {
    return { baseline: remote, draft: remote, conflicts: new Map(), seeded: true, suggestedTaskIds: null };
  }
  const draft = discardSupersededSuggestion(
    form.baseline,
    form.draft,
    remote,
    form.suggestedTaskIds,
  );
  return {
    ...form,
    baseline: remote,
    ...mergeThemeDraft(form.baseline, draft, remote, form.conflicts),
  };
}

function describeSaved(conflictCount: number, hasNewEdits: boolean): string {
  const notes = [
    conflictCount > 0 ? `有 ${conflictCount} 项同时在别处改过，已以本页为准` : "",
    hasNewEdits ? "有新的未保存更改" : "",
  ].filter(Boolean);
  return notes.length > 0 ? `主题设置已保存（${notes.join("；")}）` : "主题设置已保存";
}

/** 设置页草稿：灌入、编辑、与服务端更新合并、保存。 */
export function useThemeDraft(config: PublicConfig | undefined) {
  const [form, setForm] = React.useState<DraftForm>(createInitialForm);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [accessRevoked, setAccessRevoked] = React.useState(false);
  const savingRef = React.useRef(false);
  const editVersionRef = React.useRef(0);
  const { draft, baseline, seeded, suggestedTaskIds } = form;

  const updateDraft = React.useCallback<UpdateDraft>((updater) => {
    editVersionRef.current += 1;
    setForm((prev) => {
      const next = updater(prev.draft);
      if (next === prev.draft) {
        return prev;
      }
      return {
        ...prev,
        draft: next,
        conflicts: retainDraftConflicts(prev.conflicts, prev.baseline, next),
      };
    });
  }, []);

  const patch = React.useCallback(
    <K extends keyof ThemeDraft>(key: K, value: ThemeDraft[K]) => {
      // 值没变就保持原引用，不触发重渲染。
      updateDraft((prev) => (Object.is(prev[key], value) ? prev : { ...prev, [key]: value }));
    },
    [updateDraft],
  );

  /** 填入识别出的三网任务；不算用户编辑，已有选择时不动。 */
  const suggestMultiPingTasks = React.useCallback((taskIds: number[]) => {
    setForm((prev) => {
      const vacant =
        prev.draft.enableHomepageMultiPing && prev.draft.homepageMultiPingTaskIds.length === 0;
      if (!vacant) {
        return prev;
      }
      return {
        ...prev,
        draft: { ...prev.draft, homepageMultiPingTaskIds: taskIds },
        suggestedTaskIds: taskIds,
      };
    });
  }, []);

  React.useEffect(() => {
    if (!config) {
      return;
    }
    const remote = draftFromSettings(normalizeThemeSettings(config.theme_settings));
    setForm((prev) => rebaseForm(prev, remote));
  }, [config]);

  const costRateApiUrl = draft.costRateApiUrl.trim();
  const costRateApiUrlInvalid = costRateApiUrl !== "" && !isCostRateApiUrlValid(costRateApiUrl);
  const multiPingInvalid =
    draft.enableHomepageMultiPing &&
    draft.homepageMultiPingTaskIds.length !== HOMEPAGE_MULTI_PING_TASK_COUNT;

  const signature = React.useMemo(() => draftSignature(draft), [draft]);
  const baselineSignature = React.useMemo(() => draftSignature(baseline), [baseline]);
  // 非法汇率地址会被归一化成默认值、签名看不出差别，所以另外比较原始文本，保证能重置。
  const isDirty =
    signature !== baselineSignature || costRateApiUrl !== baseline.costRateApiUrl;
  const saveInvalid = costRateApiUrlInvalid || multiPingInvalid;

  // 重新编辑后收起“已保存”，避免和未保存状态并存。
  React.useEffect(() => {
    if (isDirty) {
      setMessage(null);
    }
  }, [isDirty]);

  /** 返回 true 表示表单已全部保存，调用方可以关闭面板。 */
  const save = async (): Promise<boolean> => {
    if (!config?.theme || !seeded || savingRef.current || saveInvalid) {
      return false;
    }
    const submittedVersion = editVersionRef.current;
    let conflictCount = 0;
    savingRef.current = true;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const saved = await updateThemeSettings(config.theme, (latest) => {
        const applied = applyDraftToSettings(latest, baseline, draft, suggestedTaskIds, form.conflicts);
        conflictCount = applied.conflicts.length;
        return applied.settings;
      });
      const savedDraft = draftFromSettings(normalizeThemeSettings(saved));
      // 以提交时的表单为基线，保存期间的新编辑（包括改回原值）才不会丢。
      setForm((prev) => ({
        ...prev,
        baseline: savedDraft,
        ...mergeThemeDraft(draft, prev.draft, savedDraft),
        suggestedTaskIds: null,
      }));
      await queryClient.invalidateQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
      const hasNewEdits = editVersionRef.current !== submittedVersion;
      setMessage(describeSaved(conflictCount, hasNewEdits));
      return !hasNewEdits;
    } catch (saveError) {
      if (isAuthError(saveError)) {
        setAccessRevoked(true);
        return false;
      }
      setError(saveError instanceof Error ? saveError.message : "保存失败");
      return false;
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const reset = () => {
    setForm((prev) => ({
      ...prev,
      draft: prev.baseline,
      conflicts: new Map(),
      suggestedTaskIds: null,
    }));
    setMessage(null);
    setError(null);
  };

  return {
    draft,
    seeded,
    patch,
    updateDraft,
    suggestMultiPingTasks,
    save,
    reset,
    saving,
    message,
    error,
    accessRevoked,
    isDirty,
    saveDisabled: !isDirty || saveInvalid,
    costRateApiUrlInvalid,
    multiPingInvalid,
  };
}
