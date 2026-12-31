import * as React from "react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { isGridView } from "@/features/nodes/home/homeGridLayout";
import { NodeCardPreview } from "@/features/nodes/home/HomeNodeView";
import { RateHistory, rateSamples, useRateHistory } from "@/features/nodes/hooks/useDashboard";
import { NodeHealthContext, useNodeHealth } from "@/features/nodes/hooks/useNodeHealth";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { siteCardStyleFor } from "@/features/nodes/model/cardStyle";
import { useHomepagePingOverview } from "@/features/nodes/hooks/useHomepagePingOverview";
import { normalizeThemeSettings } from "@/features/settings/themeSettings";
import { ThemeSettingsPreview } from "@/features/settings/useThemeSettings";
import { DailyTrafficContext, useDailyTraffic } from "@/features/traffic/hooks/useDailyTraffic";
import type { ThemeSettings } from "@/types/komari";
import { draftToSettings, type ThemeDraft } from "./model";

interface CardPreviewProps {
  draft: ThemeDraft;
  /** 已保存的整份设置；表单不管的项（如流量基线）从这里取。 */
  saved: ThemeSettings | undefined;
}

/** 用第一台节点的实时数据，按还没保存的选择画一张卡。 */
export function CardPreview({ draft, saved }: CardPreviewProps) {
  const uuid = useVisibleNodes()[0]?.uuid;
  const settings = React.useMemo(
    () => normalizeThemeSettings({ ...saved, ...draftToSettings(draft) }),
    [draft, saved],
  );
  if (!uuid) {
    return null;
  }
  return (
    <InstancePanel title="卡片预览" description="按当前选择显示第一台节点，保存后才对访客生效。">
      <ThemeSettingsPreview.Provider value={settings}>
        <PreviewCard uuid={uuid} draft={draft} />
      </ThemeSettingsPreview.Provider>
    </InstancePanel>
  );
}

function PreviewCard({ uuid, draft }: { uuid: string; draft: ThemeDraft }) {
  const view = draft.desktopNodeViewMode;
  // 列表和分栏放不进预览区，改看小卡。
  const mode = isGridView(view) ? view : "compact";
  const ids = React.useMemo(() => [uuid], [uuid]);
  const { trafficOf } = useDailyTraffic(draft.showTodayTrafficPopover ? ids : []);
  const history = useRateHistory(ids, true);
  const verdicts = useNodeHealth(ids, history);
  useHomepagePingOverview(uuid);
  return (
    // inert：预览里的链接与按钮不可点，免得点进详情丢掉没保存的修改。
    <div className="tm-preview" inert>
      <RateHistory.Provider value={rateSamples(history)}>
        <NodeHealthContext.Provider value={verdicts}>
          <DailyTrafficContext.Provider value={trafficOf}>
            <React.Suspense fallback={null}>
              <NodeCardPreview
                uuid={uuid}
                mode={mode}
                cardStyle={siteCardStyleFor(mode, draft)}
                showTodayTraffic={draft.showTodayTrafficPopover}
                showCosts
              />
            </React.Suspense>
          </DailyTrafficContext.Provider>
        </NodeHealthContext.Provider>
      </RateHistory.Provider>
    </div>
  );
}
