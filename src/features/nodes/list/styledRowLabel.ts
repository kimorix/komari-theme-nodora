import type { ReadyCardModel } from "@/features/nodes/cards/styledReadings";
import type { PingRow } from "@/features/nodes/cards/shared";
import { formatUptimePercent, type UptimeSummary } from "@/features/nodes/model/uptime";
import type { ByteRateDisplay } from "@/utils/format";

const percent = (value: number) => `${Math.round(value)}%`;
const rateText = ({ value, unit }: ByteRateDisplay, stale: boolean) =>
  stale ? "—" : `${value}${unit}`;

function pingText(ping: PingRow | undefined, stale: boolean): string {
  if (!ping) {
    return "未绑定";
  }
  return stale || ping.latency == null ? "—" : `${Math.round(ping.latency)}ms`;
}

interface StyledRowLabelInput {
  model: ReadyCardModel;
  ping: PingRow | undefined;
  uptime: UptimeSummary | null;
  offlineBadge: string | undefined;
  /** 有独立“系统”列的风格把系统名也读出来。 */
  withOs?: boolean;
}

/** 清爽 / 数据列表的整行是一个链接，读屏只读 aria-label：把一行的要点读全，而不是只读节点名。 */
export function styledRowLabel({
  model,
  ping,
  uptime,
  offlineBadge,
  withOs,
}: StyledRowLabelInput): string {
  const { node, isOffline, expire } = model;
  return [
    node.name,
    isOffline ? (offlineBadge ?? "离线") : "在线",
    withOs && `系统 ${model.osName}`,
    `CPU ${percent(node.cpuPct)}`,
    `内存 ${percent(node.ramPct)}`,
    `磁盘 ${percent(node.diskPct)}`,
    `负载 ${node.load1.toFixed(2)}`,
    `上行 ${rateText(model.upRate, isOffline)}`,
    `下行 ${rateText(model.downRate, isOffline)}`,
    `流量 ${model.traffic.detail}`,
    `延迟 ${pingText(ping, isOffline)}`,
    uptime && `24 小时可用 ${formatUptimePercent(uptime.uptimePct)}`,
    `运行 ${model.uptime.value}${model.uptime.unit}`,
    `到期 ${expire.value}${expire.unit}`,
    "查看详情",
  ]
    .filter(Boolean)
    .join("，");
}
