import * as React from "react";
import { useHourlyClock, useMinuteClock } from "@/hooks/useClock";
import { useFleetCumulative } from "@/features/traffic/hooks/useFleetCumulative";
import { useNodeCardSnapshots } from "@/hooks/useNode";
import {
  useNodePingOverview,
  useNodePingOverviewLines,
  usePingBuckets,
} from "@/features/ping/usePingOverview";
import { buildPingBuckets } from "@/features/ping/pingBuckets";
import { isCarrierRouteTag } from "@/features/ping/routeLines";
import { resolveCarrierRoutes } from "@/features/ping/carrierRoutes";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import type { HomepagePingDisplayLine, HomepagePingLine } from "@/types/komari";
import { formatRenewalPrice } from "@/features/billing/billing";
import { getExpireTextColor } from "@/features/billing/expireStatus";
import { resolveNodeTraffic } from "@/features/traffic/model/nodeTraffic";
import {
  formatBytes,
  formatByteRate,
  formatExpireDays,
  formatUptimeDays,
  joinDisplayParts,
  onlineSeconds,
  parseTags,
} from "@/utils/format";
import {
  latencyInk,
  lossInk,
  trafficUsageColor,
} from "@/features/nodes/model/metricTone";
import { compactUsageLabel } from "@/features/traffic/model/quotaSummary";
import {
  trafficTypeLabel,
  type TrafficDisplay,
} from "@/features/traffic/model/traffic";
import { clamp01 } from "@/utils/numbers";
import { resolveOsInfo } from "@/utils/osInfo";
import {
  hasHomepagePingTaskBinding,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  resolveHomepageMultiPingNodeLabel,
  resolveHomepageMultiPingTaskIds,
} from "@/features/ping/pingTasks";
import { stripStreamCheck } from "@/features/ip-profile/streamCheck";

interface NodeCardModelOptions {
  pingBucketCount?: number;
  includeMultiPing?: boolean;
}

// 首页卡片沿用 ping 任务加载态（types/komari.ts 的 PingOverviewTaskLoadState）。
const PING_TASK_PENDING = "pending" as const;
const PING_TASK_ERROR = "error" as const;

export function shouldRenderHomepagePingBars(
  hasRealHomepagePingBinding: boolean,
  pingIsAssigned: boolean,
) {
  return hasRealHomepagePingBinding || pingIsAssigned;
}

export function useNodeCardModel(
  uuid: string,
  {
    pingBucketCount,
    includeMultiPing = false,
  }: NodeCardModelOptions = {},
) {
  const { meta, metrics, trafficTrend } = useNodeCardSnapshots(uuid);
  const {
    trafficResetDays,
    trafficBaselines,
    homepagePingBindings,
    enableHomepageMultiPing,
    homepageMultiPingTaskIds,
    homepageMultiPingNodeTaskIds,
    homepageMultiPingNodeLabels,
    multiPingNodeRoutes,
    showCarrierRoutes,
  } = useThemeSettings();
  // vnstat 真累计汇总（同源 /fleet-traffic-total.json，5 分钟一刷）：
  // 与 /busiest 同一查询键去重，各卡只发一次请求；读不到时回退 agent 计数器。
  const { data: fleetCumulative } = useFleetCumulative();
  const effectiveMultiPingTaskIds = React.useMemo(
    () =>
      resolveHomepageMultiPingTaskIds(
        uuid,
        homepageMultiPingTaskIds,
        homepageMultiPingNodeTaskIds,
      ),
    [homepageMultiPingNodeTaskIds, homepageMultiPingTaskIds, uuid],
  );
  const multiPingActive =
    includeMultiPing &&
    enableHomepageMultiPing &&
    effectiveMultiPingTaskIds.length === HOMEPAGE_MULTI_PING_TASK_COUNT;
  const realPing = useNodePingOverview(uuid, !multiPingActive);
  const realPingLines = useNodePingOverviewLines(uuid, multiPingActive);
  const hasRealHomepagePingBinding = React.useMemo(
    () =>
      multiPingActive || hasHomepagePingTaskBinding(uuid, homepagePingBindings),
    [homepagePingBindings, multiPingActive, uuid],
  );
  const now = useHourlyClock();
  // 未绑定 Ping 任务的节点不显示延迟(不再生成模拟数据)。
  const ping = realPing;
  // 状态跟随每条任务数据进入 Store,不再订阅全局 isRefreshing。这样后台轮询开始/结束
  // 时不会让所有节点卡片仅因一个布尔值变化而重渲染。
  const pingLoading =
    hasRealHomepagePingBinding && (ping.loadState ?? PING_TASK_PENDING) === PING_TASK_PENDING;
  const pingError =
    hasRealHomepagePingBinding && ping.loadState === PING_TASK_ERROR;
  const shouldRenderPingBars = shouldRenderHomepagePingBars(
    hasRealHomepagePingBinding,
    ping.isAssigned,
  );
  const pingBuckets = usePingBuckets(
    ping,
    pingBucketCount,
    !multiPingActive,
  );
  // 与 usePingBuckets 同理:窗口按分钟前移,不依赖数据刷新才滑动。
  const bucketNow = useMinuteClock(multiPingActive);
  const homepagePingLines = React.useMemo<HomepagePingDisplayLine[]>(() => {
    if (
      !multiPingActive
    ) {
      return [];
    }
    return effectiveMultiPingTaskIds.map((taskId, slot) => {
      const loaded = realPingLines.find((line) => line.taskId === taskId);
      const sourceLine: HomepagePingLine =
        loaded ?? {
          taskId,
          taskName: `任务 #${taskId}`,
          client: uuid,
          isAssigned: true,
          loadState: PING_TASK_PENDING,
          lastValue: null,
          samples: [],
          max: 1,
          loss: null,
        };
      const line = sourceLine;
      return {
        ...line,
        // 该服务器配了自定义显示名就用它,没配就继续用 Ping 任务名。
        // 大卡小卡都直接渲染这里的 taskName,所以一处覆盖就全覆盖。
        taskName: resolveHomepageMultiPingNodeLabel(
          uuid,
          slot,
          homepageMultiPingNodeLabels,
          line.taskName,
        ),
        buckets: buildPingBuckets(line, pingBucketCount, bucketNow),
      };
    });
  }, [
    bucketNow,
    effectiveMultiPingTaskIds,
    homepageMultiPingNodeLabels,
    multiPingActive,
    pingBucketCount,
    realPingLines,
    uuid,
  ]);

  const metaModel = React.useMemo(() => {
    if (!meta) {
      return null;
    }
    const tags = parseTags(meta.tags);
    // 备注末尾可能带流媒体检测标记块（见 utils/streamCheck），显示与关键词识别前先剥掉。
    const remark = stripStreamCheck(meta.public_remark);
    // 三网回程路线:设置优先,没配的运营商从 tags / 公开备注识别。显示路线胶囊的大卡 / 小卡
    // 用去掉纯路线标签的版本,避免同一条线路显示两次;迷你卡 / 列表不显示胶囊,保留原标签。
    // 路线显示有独立开关（showCarrierRoutes，默认开），与三网延迟是否开启无关。
    const carrierRoutes = showCarrierRoutes
      ? resolveCarrierRoutes({
          tags: tags.map((tag) => tag.label),
          remark,
          override: multiPingNodeRoutes[uuid],
        })
      : [];
    const plainTags =
      carrierRoutes.length > 0 ? tags.filter((tag) => !isCarrierRouteTag(tag.label)) : tags;
    const subtitleParts = [remark]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part));
    const subtitleLabels = new Set(subtitleParts.map((part) => part.toLowerCase()));
    const compactFooterTags = plainTags.filter(
      (tag) => !subtitleLabels.has(tag.label.trim().toLowerCase()),
    );
    return {
      tags,
      carrierRoutes,
      footerTags: tags,
      cardFooterTags: plainTags,
      compactFooterTags,
      subtitle: joinDisplayParts(subtitleParts),
      expire: formatExpireDays(meta.expired_at, now),
      expireColor: getExpireTextColor(meta.expired_at, now),
      renewalPrice: formatRenewalPrice(meta),
      osName: resolveOsInfo(meta.os).name,
      loadBaseline: meta.cpu_cores > 0 ? meta.cpu_cores : 4,
    };
  }, [meta, multiPingNodeRoutes, now, showCarrierRoutes, uuid]);

  // ping 派生的颜色只在 ping item 变化时才变。
  const pingModel = React.useMemo(
    () => ({
      // 卡片里这两个颜色只用在延迟 / 丢包数字上，取文字墨色；图形色由 pingBuckets 自带。
      latencyColor: latencyInk(ping.lastValue),
      lossColor: lossInk(ping.loss),
      hasRealHomepagePingBinding,
      // 保留旧字段供外部模型消费者兼容；它表示真实配置状态。
      hasHomepagePingBinding: hasRealHomepagePingBinding,
      shouldRenderPingBars,
      pingLoading,
      pingError,
    }),
    [
      hasRealHomepagePingBinding,
      ping,
      pingError,
      pingLoading,
      shouldRenderPingBars,
    ],
  );

  return React.useMemo(() => {
    if (!meta || !metrics || !metaModel) {
      return {
        node: undefined,
        trafficTrend,
        ping,
        pingBuckets,
        homepagePingLines,
      };
    }

    const { loadBaseline, ...publicMetaModel } = metaModel;

    const { cumulative, period, quota: trafficUsage, monthly, trafficReset } = resolveNodeTraffic(
      meta,
      metrics,
      fleetCumulative,
      { trafficBaselines, trafficResetDays },
      now,
    );
    const cumulativeLabel = formatBytes(cumulative.up + cumulative.down);
    const trafficUsedLabel = formatBytes(trafficUsage.used);
    // 不限量时渲染成 ∞，让剩余值和"已用/上限"那行与限量情况保持一致
    //（"剩余 ∞" + "2.73 GB / ∞"）。
    const trafficLimitLabel = trafficUsage.unlimited ? "∞" : formatBytes(trafficUsage.limit);
    const trafficColor = trafficUsageColor(trafficUsage.fraction);
    const traffic: TrafficDisplay = {
      fraction: trafficUsage.fraction,
      color: trafficColor,
      remainingLabel: trafficUsage.unlimited ? "∞" : formatBytes(trafficUsage.remaining),
      detail: `${trafficUsedLabel} / ${trafficLimitLabel}`,
      typeLabel: trafficTypeLabel(meta.traffic_limit_type),
      unlimited: trafficUsage.unlimited,
      // 无上限同一格式（"66.0G/∞"，与有上限一致）。
      usageCompact: compactUsageLabel(trafficUsedLabel, trafficLimitLabel),
    };

    return {
      node: {
        ...meta,
        ...metrics,
        cumulative,
        period,
      },
      trafficTrend,
      ping,
      pingBuckets,
      homepagePingLines,
      traffic,
      cumulativeLabel,
      quota: trafficUsage,
      monthly,
      trafficReset,
      ...publicMetaModel,
      ...pingModel,
      uptime: formatUptimeDays(onlineSeconds(meta.created_at, metrics.uptime, now)),
      loadFraction: clamp01(metrics.load1 / loadBaseline),
      upRate: formatByteRate(metrics.netUp),
      downRate: formatByteRate(metrics.netDown),
      isOnline: metrics.online === true,
      isOffline: metrics.online === false,
    };
  }, [
    fleetCumulative,
    homepagePingLines,
    meta,
    metrics,
    metaModel,
    now,
    pingModel,
    ping,
    pingBuckets,
    trafficBaselines,
    trafficResetDays,
    trafficTrend,
  ]);
}
