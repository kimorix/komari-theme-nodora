// 详情页主信息卡的展示文案：从节点资料与实时指标推导，不含界面。

import { resolveOsInfo } from "@/utils/osInfo";
import { isCarrierRouteTag } from "@/features/ping/routeLines";
import { resolveCarrierRoutes } from "@/features/ping/carrierRoutes";
import { stripStreamCheck } from "@/features/ip-profile/streamCheck";
import { onlineStatus } from "@/features/nodes/model/onlineStatus";
import type { useThemeSettings } from "@/features/settings/useThemeSettings";
import type { NodeInfo, NodeMetrics } from "@/types/komari";
import {
  CLOCK_TIME_WITH_SECONDS_FORMATTER,
  formatBytes,
  formatExpireDays,
  formatUptimeDays,
  joinDisplayParts,
  parseTags,
} from "@/utils/format";
import { getDisplayRegionCode } from "@/utils/geo";

type RouteSettings = Pick<
  ReturnType<typeof useThemeSettings>,
  "isReady" | "showCarrierRoutes" | "multiPingNodeRoutes"
>;

function expireLabel({ tone, value }: ReturnType<typeof formatExpireDays>): string | null {
  if (tone === "none") {
    return null;
  }
  if (tone === "long") {
    return "长期有效";
  }
  const special: Record<string, string> = { 已过期: "已过期", 今日: "今日到期" };
  return special[value] ?? `${value} 天后到期`;
}

/** 核数 / 内存 / 磁盘；后台没填容量时用探针上报的。detailed 时带“内存”“磁盘”字样（手机端单行）。 */
function specParts(meta: NodeInfo, metrics: NodeMetrics | undefined, detailed: boolean) {
  const memory = meta.mem_total || metrics?.ramTotal || 0;
  const disk = meta.disk_total || metrics?.diskTotal || 0;
  const size = (bytes: number, name: string) =>
    bytes > 0 ? `${formatBytes(bytes)}${detailed ? ` ${name}` : ""}` : null;
  return [
    meta.cpu_cores > 0 ? `${meta.cpu_cores} 核` : null,
    size(memory, "内存"),
    size(disk, "磁盘"),
  ];
}

function uptimeText(metrics: NodeMetrics | undefined): string | null {
  const uptime = metrics ? formatUptimeDays(metrics.uptime) : null;
  return uptime?.unit ? `${uptime.value} ${uptime.unit}` : null;
}

export function buildInstanceHero(
  meta: NodeInfo,
  metrics: NodeMetrics | undefined,
  settings: RouteSettings,
  now: number,
) {
  const allTags = parseTags(meta.tags);
  // 备注末尾可能带流媒体检测标记块，显示与关键词识别前先剥掉。
  const remark = stripStreamCheck(meta.public_remark).trim();
  const routes =
    settings.isReady && settings.showCarrierRoutes
      ? resolveCarrierRoutes({
          tags: allTags.map((tag) => tag.label),
          remark,
          override: settings.multiPingNodeRoutes[meta.uuid],
        })
      : [];
  const expire = formatExpireDays(meta.expired_at, now);
  const status = onlineStatus(metrics?.online);
  const updatedAt = metrics?.updatedAt ?? 0;

  return {
    name: meta.name?.trim() || meta.uuid,
    status,
    remark,
    routes,
    // 与首页卡片一致：路线单独成区后，纯路线标签不再作为普通标签重复显示。
    tags: routes.length > 0 ? allTags.filter((tag) => !isCarrierRouteTag(tag.label)) : allTags,
    os: joinDisplayParts([resolveOsInfo(meta.os)?.name || meta.os || null, meta.arch || null]),
    spec: joinDisplayParts(specParts(meta, metrics, false)),
    detailedSpec: joinDisplayParts([
      ...specParts(meta, metrics, true),
      meta.virtualization ? meta.virtualization.toUpperCase() : null,
    ]),
    group: meta.group?.trim() || null,
    regionCode: meta.region ? getDisplayRegionCode(meta.region) : null,
    expire: { tone: expire.tone, label: expireLabel(expire) },
    uptime: uptimeText(metrics),
    updated: {
      caption: status === "offline" ? "最后上报" : "最近更新",
      time: updatedAt > 0 ? CLOCK_TIME_WITH_SECONDS_FORMATTER.format(updatedAt) : "—",
    },
  };
}

export type InstanceHeroModel = ReturnType<typeof buildInstanceHero>;
