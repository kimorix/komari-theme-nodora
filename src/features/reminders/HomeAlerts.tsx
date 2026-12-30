import * as React from "react";
import { Link } from "react-router";
import { Bell, CalendarClock, ChevronRight, Gauge, WifiOff, X } from "lucide-react";
import {
  buildHomeAlerts,
  type HomeAlertItem,
  type HomeAlertKind,
  type HomeAlertNode,
} from "./homeAlertsModel";
import { useResetOnHide } from "@/hooks/useResetOnHide";
import { HOUR_MS } from "@/utils/time";
import {
  RENEWAL_REMINDER_CHANGE_EVENT,
  RENEWAL_REMINDER_STORAGE_KEY,
  RENEWAL_SNOOZE_DAYS,
  dismissRenewalCycles,
  readRenewalReminderPreferences,
  snoozeRenewalCycles,
  type RenewalReminderSource,
} from "./renewalModel";

const CLOCK_REFRESH_MS = HOUR_MS;

const KIND_ICON: Record<HomeAlertKind, typeof Bell> = {
  offline: WifiOff,
  traffic: Gauge,
  expiry: CalendarClock,
};

const KIND_LABEL: Record<HomeAlertKind, string> = {
  offline: "离线",
  traffic: "流量",
  expiry: "到期",
};

function summarize(items: HomeAlertItem[]): string {
  const counts = new Map<HomeAlertKind, number>();
  for (const item of items) {
    counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  }
  return (["offline", "traffic", "expiry"] as const)
    .filter((kind) => counts.has(kind))
    .map((kind) => `${KIND_LABEL[kind]} ${counts.get(kind)}`)
    .join(" · ");
}

/** 到期提醒的静默操作，只作用于当前列出的到期项。 */
function ExpiryActions({ items }: { items: readonly HomeAlertItem[] }) {
  const cycles = items.flatMap((item) => item.cycleKey ?? []);
  if (cycles.length === 0) {
    return null;
  }
  return (
    <footer className="home-alerts-actions">
      <span>到期提醒</span>
      <button type="button" onClick={() => snoozeRenewalCycles(cycles)}>
        {RENEWAL_SNOOZE_DAYS} 天后提醒
      </button>
      <button type="button" onClick={() => dismissRenewalCycles(cycles)}>
        本周期不再提醒
      </button>
    </footer>
  );
}

/**
 * 首页顶栏的铃铛：汇总离线、流量即将用尽/超额、即将到期三类事项，
 * 有事项才出现（带小红点，数量写在读屏名称里），点开是一张小列表，点某项进节点详情。没有事项时什么都不渲染。
 * 到期沿用续费提醒的“稍后提醒 / 本周期不再提醒”，已开自动续费的不算；费用不公开时不含到期。
 */
export function HomeAlerts({
  nodes,
  renewalNodes,
}: {
  nodes: readonly HomeAlertNode[];
  renewalNodes: RenewalReminderSource[];
}) {
  const [open, setOpen] = React.useState(false);
  useResetOnHide(React.useCallback(() => setOpen(false), []));
  const [clock, setClock] = React.useState(() => Date.now());
  const [preferences, setPreferences] = React.useState(readRenewalReminderPreferences);
  const rootRef = React.useRef<HTMLDivElement | null>(null);
  const triggerRef = React.useRef<HTMLButtonElement | null>(null);
  const closeRef = React.useRef<HTMLButtonElement | null>(null);
  const panelId = React.useId();
  const titleId = React.useId();

  const items = React.useMemo(
    () => buildHomeAlerts({ nodes, renewalNodes, renewalPreferences: preferences, now: clock }),
    [nodes, renewalNodes, preferences, clock],
  );

  React.useEffect(() => {
    const timer = window.setInterval(() => setClock(Date.now()), CLOCK_REFRESH_MS);
    const reload = () => setPreferences(readRenewalReminderPreferences());
    const onStorage = (event: StorageEvent) => {
      if (event.key === RENEWAL_REMINDER_STORAGE_KEY) {
        reload();
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener(RENEWAL_REMINDER_CHANGE_EVENT, reload);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(RENEWAL_REMINDER_CHANGE_EVENT, reload);
    };
  }, []);

  React.useEffect(() => {
    if (!open) {
      return;
    }
    // dialog 打开时焦点移入面板内的关闭按钮(Esc 关闭时焦点已回触发器,见下)。
    closeRef.current?.focus();
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      setOpen(false);
      triggerRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  React.useEffect(() => {
    if (items.length === 0 && open) {
      setOpen(false);
    }
  }, [items.length, open]);

  if (items.length === 0) {
    return null;
  }

  const critical = items.some((item) => item.tone === "critical");
  const summary = summarize(items);

  return (
    <div className="home-alerts" ref={rootRef}>
      <button
        ref={triggerRef}
        type="button"
        className="home-alerts-trigger"
        data-tone={critical ? "critical" : "warning"}
        aria-label={`${items.length} 项提醒：${summary}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        title={`提醒：${summary}`}
        onClick={() => setOpen((value) => !value)}
      >
        <Bell size={19} strokeWidth={1.8} aria-hidden />
      </button>

      {open && (
        <section id={panelId} className="home-alerts-panel" role="dialog" aria-modal="true" aria-labelledby={titleId}>
          <header className="home-alerts-head">
            <div className="home-alerts-heading">
              <h2 id={titleId}>提醒</h2>
              <p>{summary}</p>
            </div>
            <button
              ref={closeRef}
              type="button"
              className="home-alerts-close"
              aria-label="关闭提醒"
              onClick={() => {
                setOpen(false);
                triggerRef.current?.focus();
              }}
            >
              <X size={15} aria-hidden />
            </button>
          </header>
          <ul className="home-alerts-list">
            {items.map((item) => {
              const Icon = KIND_ICON[item.kind];
              return (
                <li key={item.key}>
                  <Link
                    to={`/instance/${encodeURIComponent(item.uuid)}`}
                    className="home-alerts-row"
                    onClick={() => setOpen(false)}
                  >
                    <span className="home-alerts-icon" data-kind={item.kind} data-tone={item.tone}>
                      <Icon size={14} strokeWidth={2.2} aria-hidden />
                    </span>
                    <span className="home-alerts-text">
                      <strong title={item.name}>{item.name}</strong>
                      <span data-tone={item.tone}>{item.detail}</span>
                    </span>
                    <ChevronRight size={15} className="home-alerts-chevron" aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
          <ExpiryActions items={items} />
        </section>
      )}
    </div>
  );
}
