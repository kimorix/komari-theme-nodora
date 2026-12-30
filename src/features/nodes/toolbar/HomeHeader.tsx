import * as React from "react";
import type { PropsWithChildren, ReactNode } from "react";
import { Link } from "react-router";
import {
  ChartColumn,
  Eye,
  LogIn,
  Menu,
  Moon,
  Palette,
  Settings2,
  SlidersHorizontal,
  Sun,
  TriangleAlert,
} from "lucide-react";
import { useDisclosure } from "@/features/nodes/hooks/useDisclosure";
import { useShowHiddenNodes } from "@/features/nodes/hooks/useShowHiddenNodes";
import { useHiddenNodeUuids } from "@/features/nodes/hooks/useVisibleNodes";
import { getNextAppearance, shouldShowAdminEntry } from "@/features/settings/themeSettings";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAdminEntryPath } from "@/hooks/useAdminEntryPath";
import { useAuth } from "@/hooks/useAuth";
import { useNodeStoreStatus } from "@/hooks/useNode";
import { usePreferences } from "@/hooks/usePreferences";
import { PaletteDialog } from "./PaletteDialog";
import "@/features/nodes/home/styles/home-header.css";

/** 连续失败这么多次才算同步异常，偶尔丢一次不打扰。 */
const STALE_FAILURES = 2;

interface HomeHeaderProps {
  /** 资产剩余价值，如“¥ 1,234.00”；费用不公开时为 null，不出现入口。 */
  assets: string | null;
  /** 指到“流量统计”时预取数据。 */
  warm: () => void;
  /** 铃铛：离线、流量与到期提醒；没有事项时不占位。 */
  alerts?: ReactNode;
  /** 导航右侧的实时最忙与昨日最多；放不下的窄屏由工具行显示。 */
  highlights?: ReactNode;
}

/** 首页顶栏：标志、主导航、用量排行、同步异常、明暗、提醒与更多操作。 */
export function HomeHeader({
  children,
  assets,
  warm,
  alerts,
  highlights,
}: PropsWithChildren<HomeHeaderProps>) {
  const { data: config } = usePublicConfig();
  const { failureStreak, nodeInfoError } = useNodeStoreStatus();
  const stale = failureStreak >= STALE_FAILURES || nodeInfoError;
  return (
    <>
      <header className="hd">
        <div className="hd-brand">
          <Logo />
          {/* 站名不显示，只留给读屏；标签页标题仍用站名。 */}
          <h1 className="sr-only">{config?.sitename?.trim() || "Nodora"}</h1>
        </div>
        <nav className="hd-nav" aria-label="主导航">
          <Link to="/" aria-current="page">
            节点总览
          </Link>
          <Link to="/traffic" onPointerEnter={warm} onFocus={warm}>
            流量统计
          </Link>
        </nav>
        {highlights}
        <div className="hd-quick">
          {assets && (
            <Link className="hd-assets" to="/assets" title="剩余价值合计，点击查看资产页">
              资产 <b className="tabular">{assets}</b>
            </Link>
          )}
          {stale && (
            <span className="hd-live">
              <TriangleAlert size={16} aria-hidden />
              同步异常
            </span>
          )}
          <AppearanceButton />
          {alerts}
          <MoreMenu>{children}</MoreMenu>
        </div>
      </header>
      {stale && !nodeInfoError && (
        <p role="alert" className="hd-warning">
          实时状态同步异常，当前展示的是最近缓存
        </p>
      )}
    </>
  );
}

function Logo() {
  return (
    <svg width="28" height="26" viewBox="0 0 28 26" aria-hidden>
      <path
        fill="var(--lp-mint)"
        d="M1 25V6Q1 1 6 1H9V20Q9 25 4 25ZM19 25V6Q19 1 24 1H27V20Q27 25 22 25Z"
      />
      <path fill="currentColor" d="M3 2Q4 1 6 1H10L25 24Q24 25 22 25H18Z" />
    </svg>
  );
}

function AppearanceButton() {
  const { appearance, resolvedAppearance, setAppearance } = usePreferences();
  const dark = resolvedAppearance === "dark";
  const label = dark ? "切换到浅色" : "切换到深色";
  return (
    <button
      type="button"
      className="hd-icon"
      aria-label={label}
      title={label}
      onClick={() => setAppearance(getNextAppearance(appearance, resolvedAppearance))}
    >
      {dark ? <Sun size={19} aria-hidden /> : <Moon size={19} aria-hidden />}
    </button>
  );
}

function MoreMenu({ children }: PropsWithChildren) {
  const { data: me } = useAuth();
  const settings = useThemeSettings();
  const admin = useAdminEntryPath();
  const hidden = useHiddenNodeUuids();
  const { showHidden, toggleShowHidden } = useShowHiddenNodes();
  const [palette, setPalette] = React.useState(false);
  // 内容首次展开才挂载。
  const [visited, setVisited] = React.useState(false);
  const menu = useDisclosure();
  const loggedIn = !!me?.logged_in;
  const adminHref = shouldShowAdminEntry(settings, loggedIn) ? admin : null;

  const openPalette = () => {
    if (menu.current) {
      menu.current.open = false;
      menu.current.querySelector("summary")?.focus();
    }
    setPalette(true);
  };

  return (
    <>
      <details
        ref={menu}
        className="hd-more"
        onToggle={(event) => {
          if (event.currentTarget.open) {
            setVisited(true);
          }
        }}
      >
        <summary className="hd-icon" aria-label="更多操作" title="更多操作">
          <SlidersHorizontal className="hd-wide" size={19} aria-hidden />
          <Menu className="hd-narrow" size={20} aria-hidden />
        </summary>
        <nav className="hd-menu" aria-label="更多操作">
          <Link className="hd-narrow" to="/traffic">
            <ChartColumn size={17} aria-hidden />
            流量统计
          </Link>
          {loggedIn && (
            <Link to="/?view=theme-manage">
              <Settings2 size={17} aria-hidden />
              主题设置
            </Link>
          )}
          {loggedIn && (
            <button type="button" onClick={openPalette}>
              <Palette size={17} aria-hidden />
              卡片配色
            </button>
          )}
          {loggedIn && hidden.size > 0 && (
            <button type="button" onClick={toggleShowHidden} aria-pressed={showHidden}>
              <Eye size={17} aria-hidden />
              {showHidden ? "重新隐藏" : "显示隐藏节点"}（{hidden.size}）
            </button>
          )}
          {adminHref && (
            <a href={adminHref}>
              <LogIn size={17} aria-hidden />
              {loggedIn ? "管理后台" : "后台登录"}
            </a>
          )}
          {visited && children}
        </nav>
      </details>
      {loggedIn && palette && <PaletteDialog onClose={() => setPalette(false)} />}
    </>
  );
}
