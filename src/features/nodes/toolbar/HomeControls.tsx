import { useToolbarPlacement } from "@/features/nodes/hooks/useToolbarPlacement";
import * as React from "react";
import type { PropsWithChildren } from "react";
import { Link } from "react-router";
import {
  ChevronDown,
  Eye,
  LayoutGrid,
  List,
  LogIn,
  Moon,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sun,
  X,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { usePreferences } from "@/hooks/usePreferences";
import { useViewStyleSwitch, NODE_VIEW_LABELS } from "@/features/nodes/hooks/useViewStyleSwitch";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { useAdminEntryPath } from "@/hooks/useAdminEntryPath";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useHiddenNodeUuids } from "@/features/nodes/hooks/useVisibleNodes";
import { useShowHiddenNodes } from "@/features/nodes/hooks/useShowHiddenNodes";
import { usePublicConfig } from "@/features/settings/usePublicConfig";

import { getNextAppearance, shouldShowAdminEntry } from "@/features/settings/themeSettings";
import { preloadable } from "@/utils/preloadable";
import { MobileCardStyleSheet, ViewStylePanel } from "./controlPanels";
import { runWhenIdle } from "@/utils/idle";
import { lockBodyScroll } from "@/utils/scrollLock";

const MetricColorPicker = preloadable(() => import("./MetricColorPicker").then((m) => m.MetricColorPicker));
// 原生折叠负责键盘开合，补充外部点击和 Esc 归还焦点。
export function useDisclosure() {
  const ref = React.useRef<HTMLDetailsElement>(null);
  React.useEffect(() => {
    const el = ref.current;
    if (!el) {
      return;
    }
    const dismiss = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(".node-mini-popover")) {
        return;
      }
      if (el.open && !el.contains(event.target as Node)) {
        el.open = false;
      }
    };
    const escape = (event: KeyboardEvent) => {
      if (
        event.key === "Escape" &&
        el.open &&
        !document.querySelector("dialog[open], .node-mini-popover, .renewal-reminder-panel")
      ) {
        el.open = false;
        el.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", dismiss);
    document.addEventListener("focusin", dismiss);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", dismiss);
      document.removeEventListener("focusin", dismiss);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return ref;
}

function PaletteDialog({ onClose }: { onClose: () => void }) {
  const ref = React.useRef<HTMLDialogElement>(null);
  React.useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return lockBodyScroll();
  }, []);
  return (
    <dialog ref={ref} className="lp-dialog" aria-label="指标配色" onClose={onClose}>
      <form method="dialog">
        <button aria-label="关闭配色">
          <X size={18} />
        </button>
      </form>
      <React.Suspense fallback="正在加载配色…">
        <MetricColorPicker />
      </React.Suspense>
    </dialog>
  );
}

export function HomeHeader({
  children,
  assets,
  warm,
}: PropsWithChildren<{ assets: boolean; warm: () => void }>) {
  const { data: config } = usePublicConfig();
  const { data: me } = useAuth();
  const settings = useThemeSettings();
  const { appearance, resolvedAppearance, setAppearance } = usePreferences();
  const { failureStreak, nodeInfoError } = useNodeStoreStatus();
  const admin = useAdminEntryPath();
  const loggedIn = !!me?.logged_in;
  const showAdmin = shouldShowAdminEntry(settings, loggedIn) && admin;
  const hidden = useHiddenNodeUuids();
  const { showHidden, toggleShowHidden } = useShowHiddenNodes();
  const [palette, setPalette] = React.useState(false);
  const [visited, setVisited] = React.useState(false);
  const menu = useDisclosure();
  const stale = failureStreak >= 2 || nodeInfoError;
  const dark = resolvedAppearance === "dark";
  const login = showAdmin && (
    <a
      href={admin}
      aria-label={loggedIn ? "管理后台" : "后台登录"}
      title={loggedIn ? "管理后台" : "后台登录"}
    >
      <LogIn size={18} />
    </a>
  );
  return (
    <>
      <header className="lp-header">
        <div className="lp-site">
          <svg width="28" height="26" viewBox="0 0 28 26" aria-hidden>
            <path
              fill="var(--lp-mint)"
              d="M1 25V6Q1 1 6 1H9V20Q9 25 4 25ZM19 25V6Q19 1 24 1H27V20Q27 25 22 25Z"
            />
            <path fill="currentColor" d="M3 2Q4 1 6 1H10L25 24Q24 25 22 25H18Z" />
          </svg>
          <h1>{config?.sitename?.trim() || "Nodora"}</h1>
        </div>
        <nav className="lp-nav lp-desktop" aria-label="主导航">
          <Link to="/" aria-current="page">
            节点总览
          </Link>
          <Link to="/traffic" onPointerEnter={warm} onFocus={warm}>
            流量统计
          </Link>
          {assets && <Link to="/assets">资产</Link>}
        </nav>
        <div className="lp-cap">
          <span className="lp-live" data-stale={stale}>
            <i className="lp-dot" />
            {stale ? "异常" : "实时"}
          </span>
          <button
            aria-label={dark ? "切换到浅色" : "切换到深色"}
            onClick={() => setAppearance(getNextAppearance(appearance, resolvedAppearance))}
          >
            {dark ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          <em />
          <details
            ref={menu}
            onToggle={(event) => {
              if (event.currentTarget.open) {
                setVisited(true);
              }
            }}
          >
            <summary aria-label="更多操作" title="更多操作">
              <Settings2 size={18} />
            </summary>
            <nav className="lp-menu" aria-label="更多操作">
              {loggedIn && (
                <Link to="/?view=theme-manage">
                  <Settings2 size={17} />
                  主题设置
                </Link>
              )}
              {loggedIn && (
                <button
                  onClick={() => {
                    menu.current!.open = false;
                    menu.current!.querySelector("summary")?.focus();
                    setPalette(true);
                  }}
                >
                  <Palette size={17} />
                  卡片配色
                </button>
              )}
              {loggedIn && hidden.size > 0 && (
                <button onClick={toggleShowHidden} aria-pressed={showHidden}>
                  <Eye size={17} />
                  {showHidden ? "重新隐藏" : "显示隐藏节点"}（{hidden.size}）
                </button>
              )}
              {showAdmin && (
                <a className="lp-phone" href={admin}>
                  <LogIn size={17} />
                  {loggedIn ? "管理后台" : "后台登录"}
                </a>
              )}
              <Link className="lp-phone" to="/traffic">
                流量统计
              </Link>
              {assets && (
                <Link className="lp-phone" to="/assets">
                  资产
                </Link>
              )}
              {visited && children}
            </nav>
          </details>
          {login}
        </div>
      </header>
      {loggedIn && palette && <PaletteDialog onClose={() => setPalette(false)} />}
      {stale && !nodeInfoError && (
        <p role="alert" className="lp-warning">
          实时状态同步异常，当前展示的是最近缓存
        </p>
      )}
    </>
  );
}

export function LayoutControls() {
  const ctl = useViewStyleSwitch();
  const mobile = ctl.device === "mobile";
  const menu = useDisclosure();
  const [expanded, setExpanded] = React.useState(false);
  const [open, setOpen] = React.useState(false);
  useToolbarPlacement(menu, expanded);
  const close = React.useCallback(() => setOpen(false), []);
  React.useEffect(
    () => runWhenIdle(mobile ? MobileCardStyleSheet.preload : ViewStylePanel.preload),
    [mobile],
  );
  const label = `布局，当前${NODE_VIEW_LABELS[ctl.mode]}`;
  const content = (
    <>
      <SlidersHorizontal size={16} />
      布局
      <ChevronDown size={14} />
    </>
  );
  return (
    <>
      <details
        className="lp-layout lp-desktop"
        ref={menu}
        onToggle={(e) => setExpanded(e.currentTarget.open)}
      >
        <summary className="lp-tab" aria-label={label}>
          {content}
        </summary>
        {!mobile && expanded && (
          <React.Suspense fallback={null}>
            <div className="lp-view" role="dialog" aria-label="视图与卡片风格">
              <ViewStylePanel ctl={ctl} variant="popover" />
            </div>
          </React.Suspense>
        )}
      </details>
      {mobile && (
        <>
          <button
            className="lp-tab lp-layout-trigger"
            aria-label={label}
            aria-haspopup="dialog"
            aria-expanded={open}
            onClick={() => setOpen(true)}
          >
            {content}
          </button>
          <React.Suspense fallback={null}>
            <MobileCardStyleSheet open={open} onClose={close} ctl={ctl} />
          </React.Suspense>
        </>
      )}
      <div className="lp-two lp-desktop">
        <button
          aria-label="卡片视图"
          aria-pressed={ctl.mode !== "list" && ctl.mode !== "split"}
          onClick={() => ctl.selectView("compact")}
        >
          <LayoutGrid size={17} />
        </button>
        <button
          aria-label="列表视图"
          aria-pressed={ctl.mode === "list"}
          onClick={() => ctl.selectView("list")}
        >
          <List size={18} />
        </button>
      </div>
    </>
  );
}
