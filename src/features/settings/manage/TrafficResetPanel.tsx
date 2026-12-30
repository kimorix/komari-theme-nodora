import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Spinner } from "@/components/feedback/Spinner";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { Flag } from "@/components/ui/Flag";
import { getTrafficResetDisplay } from "@/features/traffic/model/trafficReset";
import type { AdminClient } from "@/types/komari";
import { filterClients, type PatchDraft, type ThemeDraft } from "./model";
import { NodeListSearch, SEARCH_MIN_NODES } from "./NodeListSearch";

type ResetDays = ThemeDraft["trafficResetDays"];
/** 下拉框里“跟随账单日”的取值。 */
const FOLLOW_BILLING = "";
const MAX_DAY = 31;

const DAY_OPTIONS = [
  <option key="default" value={FOLLOW_BILLING}>跟随账单日</option>,
  ...Array.from({ length: MAX_DAY }, (_, index) => (
    <option key={index + 1} value={index + 1}>每月 {index + 1} 日</option>
  )),
];

function withDay(days: ResetDays, uuids: readonly string[], value: string): ResetDays {
  const next = { ...days };
  for (const uuid of uuids) {
    if (value === FOLLOW_BILLING) {
      delete next[uuid];
    } else {
      next[uuid] = Number(value);
    }
  }
  return next;
}

interface DaySelectProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
}

function DaySelect({ label, value, onChange }: DaySelectProps) {
  return (
    <span className="ns-select" data-custom={value !== FOLLOW_BILLING}>
      <select value={value} onChange={(event) => onChange(event.target.value)} aria-label={label}>
        {DAY_OPTIONS}
      </select>
      <ChevronDown size={15} aria-hidden />
    </span>
  );
}

interface TrafficResetPanelProps {
  clients: AdminClient[];
  loading: boolean;
  failed: boolean;
  days: ResetDays;
  now: number;
  patch: PatchDraft;
}

/** 按服务器设置每月流量重置日：直接在列表里改，随页面顶部的“保存设置”一起保存。 */
export function TrafficResetPanel({
  clients,
  loading,
  failed,
  days,
  now,
  patch,
}: TrafficResetPanelProps) {
  const [search, setSearch] = React.useState("");
  const [batch, setBatch] = React.useState(false);
  const filtered = React.useMemo(() => filterClients(clients, search), [clients, search]);
  const customizedCount = clients.filter((client) => days[client.uuid] != null).length;
  const change = (uuids: readonly string[], value: string) =>
    patch("trafficResetDays", withDay(days, uuids, value));

  return (
    <InstancePanel
      title="流量重置日"
      description="用于首页的重置提示，请和服务器 Agent 的实际重置日一致。当月没有这一天时取月末。"
      aside={
        clients.length > 1 && (
          <button
            type="button"
            className="ns-text-button"
            aria-expanded={batch}
            onClick={() => setBatch((value) => !value)}
          >
            {batch ? "收起批量" : "批量设置"}
          </button>
        )
      }
    >
      {loading && (
        <div className="flex min-h-[15vh] items-center justify-center">
          <Spinner size={24} />
        </div>
      )}
      {!loading && clients.length === 0 && (
        <div className="theme-manage-empty-state">
          <span>{failed ? "服务器列表读取失败，请稍后刷新重试。" : "还没有任何节点。"}</span>
        </div>
      )}
      {clients.length > 0 && (
        <div className="ns">
          {clients.length >= SEARCH_MIN_NODES && (
            <NodeListSearch value={search} onChange={setSearch} label="搜索重置日服务器" />
          )}
          {batch && <BatchBar count={filtered.length} onApply={(value) => change(filtered.map(({ uuid }) => uuid), value)} />}
          <ul className="ns-list" aria-label="服务器重置日配置">
            {filtered.map((client) => (
              <ResetRow
                key={client.uuid}
                client={client}
                day={days[client.uuid]}
                now={now}
                onChange={(value) => change([client.uuid], value)}
              />
            ))}
          </ul>
          {filtered.length === 0 && <p className="ns-empty">没有匹配的服务器。</p>}
          <p className="ns-foot">
            已自定义 {customizedCount} 台，其余跟随账单日
          </p>
        </div>
      )}
    </InstancePanel>
  );
}

/** 对当前列出的全部服务器生效；要缩小范围先搜索。 */
function BatchBar({ count, onApply }: { count: number; onApply: (value: string) => void }) {
  const [day, setDay] = React.useState(FOLLOW_BILLING);
  return (
    <div className="ns-batch" role="group" aria-label="批量设置重置日">
      <span>下面 {count} 台统一设为</span>
      <DaySelect label="批量重置日" value={day} onChange={setDay} />
      <button
        type="button"
        className="theme-manage-button"
        disabled={count === 0}
        onClick={() => onApply(day)}
      >
        应用
      </button>
    </div>
  );
}

interface ResetRowProps {
  client: AdminClient;
  day: number | undefined;
  now: number;
  onChange: (value: string) => void;
}

function ResetRow({ client, day, now, onChange }: ResetRowProps) {
  const reset = getTrafficResetDisplay(client.expired_at, now, day);
  const name = client.name || client.uuid;
  return (
    <li className="ns-row">
      <Flag region={client.region ?? ""} size={18} />
      <div className="ns-name">
        <strong title={name}>{name}</strong>
        <span title={reset?.title}>
          {/* 手机一行放不下年份，完整日期在 title 里。 */}
          {reset ? `${reset.label} · ${reset.date.slice(5)}` : "没有账单日，暂不提示"}
        </span>
      </div>
      <DaySelect
        label={`${name} 重置日`}
        value={day == null ? FOLLOW_BILLING : String(day)}
        onChange={onChange}
      />
    </li>
  );
}
