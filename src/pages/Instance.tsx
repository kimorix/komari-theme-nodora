import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Check, Link2 } from "lucide-react";
import "uplot/dist/uPlot.min.css";
import "@/styles/subpage-panel.css";
import "@/features/instance/styles/instance-charts-ip.css";
import "@/features/instance/styles/instance-detail.css";
import "@/features/instance/styles/instance-detail-body.css";
import { InstanceDetails } from "@/features/instance/InstanceDetails";
import { PingChart } from "@/features/charts/PingChart";
import { LoadChart } from "@/features/charts/LoadChart";
import { IpInfoPanel } from "@/features/ip-profile/IpInfoPanel";
import { InstanceHeaderBar } from "@/features/instance/InstanceHeaderBar";
import { InstanceHero } from "@/features/instance/InstanceHero";
import { InstanceKpis } from "@/features/instance/InstanceKpis";
import {
  DEFAULT_INSTANCE_TAB,
  formatRangeParam,
  parseInstanceTab,
  parseRangeParam,
  pickRange,
  type InstanceTab,
} from "@/features/instance/instanceUrlState";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import {
  buildLoadTimeRangeOptions,
  buildPingTimeRangeOptions,
} from "@/features/charts/chartShared";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useAuth } from "@/hooks/useAuth";
import { useNodeMeta, useNodeStoreStatus } from "@/hooks/useNode";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useIpInfo } from "@/features/ip-profile/useIpInfo";
import { usePageTitle } from "@/app/shell/useSiteMetadata";

const DEFAULT_PING_HOURS = 4;
type TimeRangeOption = ReturnType<typeof buildLoadTimeRangeOptions>[number];

function RangeSelector({
  ranges,
  value,
  onChange,
}: {
  ranges: TimeRangeOption[];
  value: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="instance-segmented is-segment is-scrollable" role="group" aria-label="时间范围">
      {ranges.map((range) => (
        <button
          key={range.value}
          type="button"
          data-active={value === range.value ? "true" : "false"}
          aria-pressed={value === range.value}
          onClick={() => onChange(range.value)}
        >
          {range.label}
        </button>
      ))}
    </div>
  );
}

function CopyViewLink() {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) {
      return;
    }
    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <>
      <button
        type="button"
        className="instance-share-link"
        data-copied={copied ? "true" : "false"}
        aria-label={copied ? "已复制" : "复制视图链接"}
        onClick={() => void copy()}
        title="当前标签页与时间范围已写入网址，复制即可分享当前视图"
      >
        {copied ? <Check size={13} strokeWidth={2.2} aria-hidden /> : <Link2 size={13} strokeWidth={2} aria-hidden />}
        <span>{copied ? "已复制" : "复制视图链接"}</span>
      </button>
      {/* ≤640px 时文字 span 被 CSS 藏掉，按钮只剩图标：aria-label 兜底无障碍名；
          复制成功只换文字/data-copied 时读屏用户得不到反馈，这里单独宣告一次。 */}
      <span className="sr-only" role="status">
        {copied ? "已复制" : ""}
      </span>
    </>
  );
}

function defaultPingHours(ranges: TimeRangeOption[]) {
  return (
    ranges.find((range) => range.value === DEFAULT_PING_HOURS)?.value ??
    ranges[0]?.value ??
    DEFAULT_PING_HOURS
  );
}

function validRange(value: number, ranges: TimeRangeOption[], fallback: number) {
  return ranges.some((range) => range.value === value) ? value : fallback;
}

export function Instance() {
  const { uuid } = useParams<{ uuid: string }>();
  const { data: config } = usePublicConfig();
  const { data: me, isPending: authPending } = useAuth();
  const themeSettings = useThemeSettings();
  const meta = useNodeMeta(uuid ?? "");
  const storeStatus = useNodeStoreStatus(Boolean(uuid));
  const [searchParams, setSearchParams] = useSearchParams();
  // 非当前标签页的时间档只记在内存里；网址里的 range 永远对应当前标签页。
  const [rememberedHours, setRememberedHours] = useState<{ load: number | null; ping: number | null }>(
    { load: null, ping: null },
  );
  usePageTitle(meta?.name);

  // 切换节点(uuid 变化)时页面回顶部:旧节点底部切过来时新节点的 Hero 不能落在视口外。
  // 只对整个页面 scrollTo,不对图表 scrollIntoView(会连带滚动外层容器)。首屏挂载不触发。
  const prevUuidRef = useRef(uuid);
  useEffect(() => {
    if (prevUuidRef.current !== uuid) {
      prevUuidRef.current = uuid;
      window.scrollTo(0, 0);
    }
  }, [uuid]);

  const metricRetentionHours =
    config?.metric_retention_days && config.metric_retention_days > 0
      ? config.metric_retention_days * 24
      : null;

  const loadRanges = useMemo(
    () => buildLoadTimeRangeOptions(metricRetentionHours ?? config?.record_preserve_time),
    [config?.record_preserve_time, metricRetentionHours],
  );
  const pingRanges = useMemo(
    () => buildPingTimeRangeOptions(metricRetentionHours ?? config?.ping_record_preserve_time),
    [config?.ping_record_preserve_time, metricRetentionHours],
  );
  const showPingChart = themeSettings.isReady && themeSettings.showPingChart;
  const ipInfoEnabled = !authPending && me?.logged_in === true;
  const ipInfo = useIpInfo(
    uuid ?? "",
    meta?.ipv4,
    meta?.ipv6,
    meta?.region,
    ipInfoEnabled,
  );

  // ---- 网址 <-> 视图状态。网址是唯一真相：?tab=load|ping|ip&range=live|1h|4h|24h|7d|30d
  const tabParam = searchParams.get("tab");
  const rangeParam = searchParams.get("range");
  const requestedTab: InstanceTab = parseInstanceTab(tabParam) ?? DEFAULT_INSTANCE_TAB;
  // 能力未就绪（主题设置 / 登录态 / IP 插件仍在加载）时先按负载渲染，但不改网址，就绪后自动切回。
  const chartType: InstanceTab =
    requestedTab === "ping" && !showPingChart
      ? "load"
      : requestedTab === "ip" && !ipInfo.available
        ? "load"
        : requestedTab;
  const defaultLoad = loadRanges[0]?.value ?? 0;
  const defaultPing = defaultPingHours(pingRanges);
  const urlLoadHours = requestedTab === "load" ? pickRange(rangeParam, loadRanges) : null;
  const urlPingHours = requestedTab === "ping" ? pickRange(rangeParam, pingRanges) : null;
  const loadHours =
    urlLoadHours ?? validRange(rememberedHours.load ?? defaultLoad, loadRanges, defaultLoad);
  const pingHours =
    urlPingHours ?? validRange(rememberedHours.ping ?? defaultPing, pingRanges, defaultPing);

  const writeViewParams = useCallback(
    (tab: InstanceTab, hours: number | null) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.set("tab", tab);
          if (hours == null) {
            next.delete("range");
          }
          else {
            next.set("range", formatRangeParam(hours));
          }
          return next;
        },
        { replace: true, preventScrollReset: true },
      );
    },
    [setSearchParams],
  );

  const selectTab = (tab: InstanceTab) => {
    setRememberedHours((prev) => ({ ...prev, load: loadHours, ping: pingHours }));
    startTransition(() =>
      writeViewParams(tab, tab === "load" ? loadHours : tab === "ping" ? pingHours : null),
    );
  };

  const selectRange = (tab: "load" | "ping", hours: number) => {
    setRememberedHours((prev) => ({ ...prev, [tab]: hours }));
    startTransition(() => writeViewParams(tab, hours));
  };

  // 非法参数回退默认后顺手把网址清干净（只清确定非法的；能力未就绪时不动）。
  const configReady = config != null;
  const themeReady = themeSettings.isReady;
  useEffect(() => {
    const dropTab =
      tabParam != null &&
      (parseInstanceTab(tabParam) == null ||
        (requestedTab === "ping" && themeReady && !themeSettings.showPingChart) ||
        (requestedTab === "ip" && !authPending && me?.logged_in !== true));
    const rangeOptions = requestedTab === "ping" ? pingRanges : loadRanges;
    const dropRange =
      rangeParam != null &&
      (dropTab ||
        requestedTab === "ip" ||
        parseRangeParam(rangeParam) == null ||
        (configReady && pickRange(rangeParam, rangeOptions) == null));
    if (!dropTab && !dropRange) {
      return;
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (dropTab) {
          next.delete("tab");
        }
        if (dropRange) {
          next.delete("range");
        }
        return next;
      },
      { replace: true, preventScrollReset: true },
    );
  }, [
    authPending,
    configReady,
    loadRanges,
    me?.logged_in,
    pingRanges,
    rangeParam,
    requestedTab,
    setSearchParams,
    tabParam,
    themeReady,
    themeSettings.showPingChart,
  ]);

  if (!uuid) {
    return null;
  }

  if (!meta) {
    const message = storeStatus.hydrated
      ? "找不到这个实例，它可能已被删除或链接无效。"
      : storeStatus.nodeInfoError
        ? "节点列表加载失败，系统正在自动重试。"
        : null;
    return (
      <div className="instance-page">
        <InstanceHeaderBar uuid={uuid} />
        {message ? (
          <div className="flex min-h-[50vh] flex-col items-center justify-center gap-3 text-center">
            <div className="text-[15px] font-semibold text-[var(--text-primary)]">
              {storeStatus.hydrated ? "实例不存在" : "暂时无法加载实例"}
            </div>
            <p className="text-[13px] text-[var(--text-secondary)]">{message}</p>
            <Link to="/" className="control-button mt-1 inline-flex min-h-11 items-center px-5 text-[13px] font-medium">
              返回全部节点
            </Link>
          </div>
        ) : (
          <InstanceSkeleton />
        )}
      </div>
    );
  }

  return (
    <div className="instance-page">
      <InstanceHeaderBar uuid={uuid} nodeName={meta.name?.trim() || uuid} />

      <InstanceHero uuid={uuid} />

      <section className="instance-charts" aria-label="历史图表">
        <div className="instance-chart-controls">
          <div className="instance-segmented is-segment" role="group" aria-label="图表类型">
            <button
              type="button"
              data-active={chartType === "load" ? "true" : "false"}
              aria-pressed={chartType === "load"}
              onClick={() => selectTab("load")}
            >
              负载
            </button>
            {showPingChart && (
              <button
                type="button"
                data-active={chartType === "ping" ? "true" : "false"}
                aria-pressed={chartType === "ping"}
                onClick={() => selectTab("ping")}
              >
                Ping
              </button>
            )}
            {ipInfo.available && (
              <button
                type="button"
                data-active={chartType === "ip" ? "true" : "false"}
                aria-pressed={chartType === "ip"}
                onClick={() => selectTab("ip")}
              >
                IP 信息
              </button>
            )}
          </div>
          <div className="instance-chart-controls-end">
            {chartType === "load" && (
              <RangeSelector
                ranges={loadRanges}
                value={loadHours}
                onChange={(value) => selectRange("load", value)}
              />
            )}
            {chartType === "ping" && showPingChart && (
              <RangeSelector
                ranges={pingRanges}
                value={pingHours}
                onChange={(value) => selectRange("ping", value)}
              />
            )}
            <CopyViewLink />
          </div>
        </div>
        <div className="instance-chart-stage">
          <div
            className="instance-chart-view"
            hidden={chartType !== "load"}
            aria-hidden={chartType !== "load"}
          >
            <LoadChart uuid={uuid} hours={loadHours} active={chartType === "load"} />
          </div>
          <div
            className="instance-chart-view"
            hidden={chartType !== "ping"}
            aria-hidden={chartType !== "ping"}
          >
            {showPingChart ? (
              <PingChart
                uuid={uuid}
                hours={pingHours}
                active={chartType === "ping"}
              />
            ) : null}
          </div>
          <div
            className="instance-chart-view"
            hidden={chartType !== "ip"}
            aria-hidden={chartType !== "ip"}
          >
            {chartType === "ip" && ipInfo.available ? <IpInfoPanel lookups={ipInfo.lookups} /> : null}
          </div>
        </div>
      </section>
      <InstanceKpis uuid={uuid} pingEnabled={showPingChart} />
      <InstanceDetails uuid={uuid} />
    </div>
  );
}
