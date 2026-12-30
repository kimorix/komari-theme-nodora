import * as React from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  DEFAULT_DARK_DEPTH,
  HEX_COLOR,
  normalizeDarkDepth,
  readPaletteDraft,
  withPalette,
  type MetricColorKey,
  type PaletteDraft,
} from "@/features/nodes/model/metricColors";
import { updateThemeSettings } from "@/features/settings/themeSettingsStore";
import { PUBLIC_CONFIG_QUERY_KEY, usePublicConfig } from "@/features/settings/usePublicConfig";
import { stableStringify } from "@/utils/stableStringify";
import { applyPalette } from "./appliedPalette";
import { createPaletteSaver } from "./paletteSaver";

// 编辑期间以本地预览为准，避免 public config 刷新闪回旧值。
let editing = false;

/** 全局：把后端保存的配色应用到所有访客（在 AppShell 挂载一次）。 */
export function useMetricColorsSync() {
  const { data: config } = usePublicConfig();
  const palette = React.useMemo(
    () => (config ? readPaletteDraft(config.theme_settings) : null),
    [config],
  );
  React.useEffect(() => {
    // 配置返回前保留 index.html 恢复的首帧缓存。
    if (palette && !editing) {
      applyPalette(palette);
    }
  }, [palette]);
}

/** 管理员编辑：改色 / 暗色深度即时预览 + 防抖保存到后端 theme_settings。 */
export function useMetricColorsEditor() {
  const { data: config } = usePublicConfig();
  const queryClient = useQueryClient();
  const theme = config?.theme;
  const serverPalette = React.useMemo(
    () => readPaletteDraft(config?.theme_settings),
    [config?.theme_settings],
  );
  const [draft, setDraft] = React.useState(serverPalette);
  const [saveError, setSaveError] = React.useState(false);
  const draftRef = React.useRef(serverPalette);
  const savedRef = React.useRef(serverPalette);
  const themeRef = React.useRef(theme);
  const mountedRef = React.useRef(true);

  React.useEffect(() => {
    themeRef.current = theme;
  }, [theme]);

  const [saver] = React.useState(() =>
    createPaletteSaver({
      save: (palette) =>
        updateThemeSettings(themeRef.current ?? "", (latest) => withPalette(latest, palette)),
      onSaved: (palette) => {
        savedRef.current = palette;
        setSaveError(false);
      },
      onError: () => setSaveError(true),
      onIdle: ({ settled, savedAny }) => {
        if (settled) {
          editing = false;
        } else if (!mountedRef.current) {
          restoreSaved(savedRef.current);
        }
        if (savedAny) {
          void queryClient.invalidateQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
        }
      },
    }),
  );

  // 非编辑状态才接受服务端回流；refetch 每次给新引用，同内容不重置以免多余渲染。
  React.useEffect(() => {
    if (editing || stableStringify(savedRef.current) === stableStringify(serverPalette)) {
      return;
    }
    savedRef.current = serverPalette;
    draftRef.current = serverPalette;
    setDraft(serverPalette);
  }, [serverPalette]);

  // 卸载时补存还没落库的草稿；没有保存在途就撤掉预览，回到已保存的配色。
  React.useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (!saver.flush()) {
        restoreSaved(savedRef.current);
      }
    };
  }, [saver]);

  const commit = React.useCallback(
    (change: Partial<PaletteDraft>) => {
      const next = { ...draftRef.current, ...change };
      editing = true;
      draftRef.current = next;
      setDraft(next);
      applyPalette(next);
      // 设置还没读到时只预览：没有主题名就不知道该写到哪。
      if (themeRef.current) {
        saver.schedule(next);
      }
    },
    [saver],
  );

  const setColor = React.useCallback(
    (key: MetricColorKey, hex: string) => {
      const color = hex.toLowerCase();
      if (HEX_COLOR.test(color)) {
        commit({ colors: { ...draftRef.current.colors, [key]: color } });
      }
    },
    [commit],
  );

  const resetColor = React.useCallback(
    (key: MetricColorKey) => {
      const colors = { ...draftRef.current.colors };
      delete colors[key];
      commit({ colors });
    },
    [commit],
  );

  const setDarkDepth = React.useCallback(
    (value: number) => commit({ darkDepth: normalizeDarkDepth(value) }),
    [commit],
  );
  const setMonoMetrics = React.useCallback(
    (monoMetrics: boolean) => commit({ monoMetrics }),
    [commit],
  );
  const resetAll = React.useCallback(
    () => commit({ colors: {}, darkDepth: DEFAULT_DARK_DEPTH, monoMetrics: false }),
    [commit],
  );

  return {
    monoMetrics: draft.monoMetrics === true,
    colors: draft.colors,
    darkDepth: draft.darkDepth,
    setMonoMetrics,
    setColor,
    resetColor,
    setDarkDepth,
    resetAll,
    saveError,
  };
}

function restoreSaved(palette: PaletteDraft) {
  editing = false;
  applyPalette(palette);
}
