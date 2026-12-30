import * as React from "react";
import { Link, useParams } from "react-router";
import "uplot/dist/uPlot.min.css";
import "@/styles/subpage-panel.css";
import "@/features/instance/styles/instance-info.css";
import "@/features/instance/styles/instance-charts.css";
import "@/features/instance/styles/instance-detail.css";
import "@/features/instance/styles/instance-hero.css";
import "@/features/instance/styles/instance-kpi.css";
import "@/features/instance/styles/instance-detail-body.css";
import "@/features/instance/styles/instance-ping-lines.css";
import "@/features/instance/styles/instance-body-mobile.css";
import { usePageTitle } from "@/app/shell/useSiteMetadata";
import { clearCssColorCache } from "@/features/charts/canvasColors";
import { InstanceSkeleton } from "@/components/feedback/PageSkeleton";
import { InstanceCharts } from "@/features/instance/InstanceCharts";
import { InstanceDetails } from "@/features/instance/InstanceDetails";
import { InstanceHeaderBar } from "@/features/instance/InstanceHeaderBar";
import { InstanceHero } from "@/features/instance/InstanceHero";
import { InstanceKpis } from "@/features/instance/InstanceKpis";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useNodeMeta, useNodeStoreStatus } from "@/hooks/useNode";
import { MOBILE_VIEWPORT_QUERY } from "@/utils/mediaQuery";

/** 切换节点时页面回顶部：从旧节点底部切过来，新节点的主信息卡不能落在视口外。首次打开不触发。 */
function useScrollTopOnChange(uuid: string) {
  const prevUuidRef = React.useRef(uuid);
  React.useEffect(() => {
    if (prevUuidRef.current !== uuid) {
      prevUuidRef.current = uuid;
      window.scrollTo(0, 0);
    }
  }, [uuid]);
}

/**
 * 桌面详情页用自己的一套配色（tokens-instance.css），进出页面与跨过手机断点时画布颜色要重新取。
 * 用 insertion effect：它先于所有画布的 layout effect 执行，首次绘制就是对的颜色。
 */
function useInstancePalette() {
  React.useInsertionEffect(() => {
    clearCssColorCache();
    const viewport = window.matchMedia(MOBILE_VIEWPORT_QUERY);
    viewport.addEventListener("change", clearCssColorCache);
    return () => {
      viewport.removeEventListener("change", clearCssColorCache);
      clearCssColorCache();
    };
  }, []);
}

/** 没有节点资料时的页面主体：确认不存在、加载失败，或仍在加载。 */
function InstanceUnavailable() {
  const { hydrated, nodeInfoError } = useNodeStoreStatus(true);
  if (!hydrated && !nodeInfoError) {
    return <InstanceSkeleton />;
  }
  return (
    <div className="instance-unavailable">
      <strong>{hydrated ? "实例不存在" : "暂时无法加载实例"}</strong>
      <p>
        {hydrated
          ? "找不到这个实例，它可能已被删除或链接无效。"
          : "节点列表加载失败，系统正在自动重试。"}
      </p>
      <Link to="/" className="control-button">
        返回全部节点
      </Link>
    </div>
  );
}

function InstanceView({ uuid }: { uuid: string }) {
  const meta = useNodeMeta(uuid);
  const themeSettings = useThemeSettings();
  usePageTitle(meta?.name);
  useScrollTopOnChange(uuid);

  if (!meta) {
    return (
      <div className="instance-page">
        <InstanceHeaderBar uuid={uuid} />
        <InstanceUnavailable />
      </div>
    );
  }
  return (
    <div className="instance-page">
      <InstanceHeaderBar uuid={uuid} nodeName={meta.name?.trim() || uuid} />
      <InstanceHero uuid={uuid} />
      <InstanceCharts uuid={uuid} />
      <InstanceKpis
        uuid={uuid}
        pingEnabled={themeSettings.isReady && themeSettings.showPingChart}
      />
      <InstanceDetails uuid={uuid} />
    </div>
  );
}

export function Instance() {
  useInstancePalette();
  const { uuid } = useParams<{ uuid: string }>();
  return uuid ? <InstanceView uuid={uuid} /> : null;
}
