import { useCallback, useEffect, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useAuth } from "@/hooks/useAuth";
import { PUBLIC_CONFIG_QUERY_KEY, usePublicConfig } from "@/features/settings/usePublicConfig";
import { ApiRequestError } from "@/services/api";
import {
  buildHomeFilterOrderSettings,
  persistHomeFilterOrder,
  type HomeFilterOrderChange,
} from "./homeFilterOrder";
import type { PublicConfig } from "@/types/komari";

// 排序保存状态文案：保存中 > 已保存 > 无状态。
function resolveFilterOrderStatus(isPending: boolean, isSuccess: boolean): string {
  if (isPending) {
    return "正在保存排序";
  }
  if (isSuccess) {
    return "排序已保存";
  }
  return "";
}

// 排序保存失败文案：未失败返回 null；登录过期与一般失败分开提示。
function resolveFilterOrderErrorMessage(isError: boolean, accessExpired: boolean): string | null {
  if (!isError) {
    return null;
  }
  if (accessExpired) {
    return "登录状态已失效，请重新登录后调整排序。";
  }
  return "排序保存失败，已恢复原顺序，请重试。";
}

// 保存失败提示停留时长，之后清掉错误态回到无状态。
const SAVE_ERROR_RESET_MS = 6_000;

// 登录过期状态码：401 未授权与 403 禁止均视为登录失效，需重新登录。
function isAuthExpiredStatus(status: number): boolean {
  return status === 401 || status === 403;
}

export function useHomeFilterOrder() {
  const { data: me, isError: authError } = useAuth();
  const { data: config } = usePublicConfig();
  const queryClient = useQueryClient();
  const savingRef = useRef(false);
  const authorized = !authError && me?.logged_in === true && !!config?.theme;
  const { mutate, reset, isPending, isError, isSuccess, error } = useMutation({
    mutationFn: ({ theme, change }: { theme: string; change: HomeFilterOrderChange }) =>
      persistHomeFilterOrder(theme, change),
    onMutate: async ({ theme, change }) => {
      await queryClient.cancelQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
      const previous = queryClient.getQueryData<PublicConfig>(PUBLIC_CONFIG_QUERY_KEY);
      if (previous?.theme === theme) {
        queryClient.setQueryData<PublicConfig>(PUBLIC_CONFIG_QUERY_KEY, {
          ...previous,
          theme_settings: buildHomeFilterOrderSettings(previous.theme_settings, change),
        });
      }
      return { previousOrder: previous?.theme_settings?.[change.field] };
    },
    onSuccess: (order, { theme, change }) => {
      queryClient.setQueryData<PublicConfig>(PUBLIC_CONFIG_QUERY_KEY, (current) =>
        current?.theme === theme
          ? { ...current, theme_settings: { ...current.theme_settings, [change.field]: order } }
          : current,
      );
    },
    onError: (saveError, { theme, change }, context) => {
      queryClient.setQueryData<PublicConfig>(PUBLIC_CONFIG_QUERY_KEY, (current) => {
        if (!current || current.theme !== theme) {
          return current;
        }
        const settings = { ...current.theme_settings };
        if (context?.previousOrder === undefined) {
          delete settings[change.field];
        }
        else {
          settings[change.field] = context.previousOrder;
        }
        return { ...current, theme_settings: settings };
      });
      if (saveError instanceof ApiRequestError && isAuthExpiredStatus(saveError.status)) {
        void queryClient.invalidateQueries({ queryKey: ["me"] });
      }
    },
    onSettled: () => {
      savingRef.current = false;
      void queryClient.invalidateQueries({ queryKey: PUBLIC_CONFIG_QUERY_KEY });
    },
  });

  useEffect(() => {
    if (!isError) {
      return;
    }
    const timer = window.setTimeout(reset, SAVE_ERROR_RESET_MS);
    return () => window.clearTimeout(timer);
  }, [isError, reset]);

  const reorder = useCallback((change: HomeFilterOrderChange) => {
    if (!authorized || !config?.theme || savingRef.current) {
      return;
    }
    savingRef.current = true;
    mutate({ theme: config.theme, change });
  }, [authorized, config?.theme, mutate]);

  const accessExpired = error instanceof ApiRequestError && isAuthExpiredStatus(error.status);
  return {
    canReorder: authorized && !isPending && !accessExpired,
    reorder,
    status: resolveFilterOrderStatus(isPending, isSuccess),
    errorMessage: resolveFilterOrderErrorMessage(isError, accessExpired),
  };
}
