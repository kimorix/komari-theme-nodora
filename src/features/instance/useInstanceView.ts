import { startTransition, useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
  type TimeRangeOption,
} from "@/features/charts/chartShared";
import { useIpInfo } from "@/features/ip-profile/useIpInfo";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAuth } from "@/hooks/useAuth";
import { useNodeMeta } from "@/hooks/useNode";
import {
  DEFAULT_INSTANCE_TAB,
  findInvalidViewParams,
  formatRangeParam,
  parseInstanceTab,
  pickRange,
  type InstanceTab,
} from "./instanceUrlState";

/** 带时间档的标签页。 */
export type RangeTab = "load" | "ping";

const DEFAULT_PING_HOURS = 4;

function rangeValue(hours: number | null, ranges: TimeRangeOption[]): number | null {
  return ranges.some((range) => range.value === hours) ? hours : null;
}

/** 两类图表可选的时间档：由后端的数据保留时长决定。 */
function useRangeOptions(): Record<RangeTab, TimeRangeOption[]> {
  const { data: config } = usePublicConfig();
  const retentionDays = config?.metric_retention_days ?? 0;
  const metricHours = retentionDays > 0 ? retentionDays * 24 : null;
  const loadRetention = metricHours ?? config?.record_preserve_time;
  const pingRetention = metricHours ?? config?.ping_record_preserve_time;
  const load = useMemo(() => buildLoadTimeRangeOptions(loadRetention), [loadRetention]);
  const ping = useMemo(() => buildPingTimeRangeOptions(pingRetention), [pingRetention]);
  return useMemo(() => ({ load, ping }), [load, ping]);
}

/** 各标签页能不能用；settled 表示已有定论，加载中时不能据此改网址。 */
function useTabAvailability(uuid: string) {
  const { data: me, isPending: authPending } = useAuth();
  const themeSettings = useThemeSettings();
  const meta = useNodeMeta(uuid);
  const loggedIn = !authPending && me?.logged_in === true;
  const ipInfo = useIpInfo(uuid, meta?.ipv4, meta?.ipv6, meta?.region, loggedIn);
  const { isReady, showPingChart } = themeSettings;
  return {
    ipInfo,
    available: { load: true, ping: isReady && showPingChart, ip: ipInfo.available },
    isForbidden: {
      load: false,
      ping: isReady && !showPingChart,
      ip: !authPending && !loggedIn,
    },
  };
}

/** 详情页图表区的视图状态。网址是唯一真相：?tab=load|ping|ip&range=live|1h|4h|24h|7d|30d */
export function useInstanceView(uuid: string) {
  const [searchParams, setSearchParams] = useSearchParams();
  const configReady = usePublicConfig().data != null;
  const ranges = useRangeOptions();
  const { ipInfo, available, isForbidden } = useTabAvailability(uuid);
  // 非当前标签页的时间档只记在内存里；网址里的 range 永远对应当前标签页。
  const [remembered, setRemembered] = useState<Record<RangeTab, number | null>>({
    load: null,
    ping: null,
  });

  const tabParam = searchParams.get("tab");
  const rangeParam = searchParams.get("range");
  const requestedTab = parseInstanceTab(tabParam) ?? DEFAULT_INSTANCE_TAB;
  // 能力未就绪（主题设置 / 登录态 / IP 插件仍在加载）时先按负载渲染，但不改网址，就绪后自动切回。
  const tab: InstanceTab = available[requestedTab] ? requestedTab : "load";

  const resolveHours = (target: RangeTab, preferred: number) => {
    const options = ranges[target];
    const fromUrl = requestedTab === target ? pickRange(rangeParam, options) : null;
    return (
      fromUrl ??
      rangeValue(remembered[target], options) ??
      rangeValue(preferred, options) ??
      options[0]?.value ??
      preferred
    );
  };
  const hours: Record<RangeTab, number> = {
    load: resolveHours("load", ranges.load[0]?.value ?? 0),
    ping: resolveHours("ping", DEFAULT_PING_HOURS),
  };

  const updateParams = useCallback(
    (update: (params: URLSearchParams) => void) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          update(next);
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  const writeView = (nextTab: InstanceTab, nextHours: number | null) => {
    startTransition(() =>
      updateParams((params) => {
        params.set("tab", nextTab);
        if (nextHours == null) {
          params.delete("range");
        } else {
          params.set("range", formatRangeParam(nextHours));
        }
      }),
    );
  };

  const selectTab = (nextTab: InstanceTab) => {
    setRemembered(hours);
    writeView(nextTab, nextTab === "ip" ? null : hours[nextTab]);
  };

  const selectRange = (target: RangeTab, nextHours: number) => {
    setRemembered((prev) => ({ ...prev, [target]: nextHours }));
    writeView(target, nextHours);
  };

  // 非法参数回退默认后顺手把网址清干净；能力未就绪时不动。
  const invalid = findInvalidViewParams({
    tab: tabParam,
    range: rangeParam,
    forbidden: isForbidden[requestedTab],
    // 配置没到时档位不全，只清格式本身就错的。
    rangeOptions: configReady && requestedTab !== "ip" ? ranges[requestedTab] : null,
  });
  const invalidKey = invalid.join();
  useEffect(() => {
    if (invalidKey) {
      updateParams((params) => invalidKey.split(",").forEach((name) => params.delete(name)));
    }
  }, [invalidKey, updateParams]);

  return { tab, hours, ranges, available, ipInfo, selectTab, selectRange };
}
