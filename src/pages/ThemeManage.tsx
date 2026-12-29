import * as React from "react";
import { Navigate } from "react-router";
import "@/styles/subpage-panel.css";
import "@/features/settings/styles/theme-admin-controls.css";
import "@/features/settings/styles/route-editor.css";
import "@/features/settings/styles/route-line-select.css";
import "@/features/settings/styles/theme-manage.css";
import { Spinner } from "@/components/feedback/Spinner";
import { matchCarrierPingTasks } from "@/features/ping/pingTasks";
import { BackgroundPanel } from "@/features/settings/manage/BackgroundPanel";
import { CardFieldsPanel } from "@/features/settings/manage/CardFieldsPanel";
import { ConfigLoadError } from "@/features/settings/manage/ConfigLoadError";
import { CostPanel } from "@/features/settings/manage/CostPanel";
import { DefaultViewPanel } from "@/features/settings/manage/DefaultViewPanel";
import { DetailPanel } from "@/features/settings/manage/DetailPanel";
import { HiddenNodesPanel } from "@/features/settings/manage/HiddenNodesPanel";
import { HomeBehaviorPanel } from "@/features/settings/manage/HomeBehaviorPanel";
import { LatencyPanel } from "@/features/settings/manage/LatencyPanel";
import { ManageHeader } from "@/features/settings/manage/ManageHeader";
import { ManageNotices } from "@/features/settings/manage/ManageNotices";
import {
  editPremiumAcquiredAt,
  editPremiumPaid,
} from "@/features/settings/manage/premiumEditing";
import { PremiumPanel } from "@/features/settings/manage/PremiumPanel";
import { TrafficResetPanel } from "@/features/settings/manage/TrafficResetPanel";
import { useAdminPingData } from "@/features/settings/manage/useAdminPingData";
import { useCostPremiumBasis } from "@/features/settings/manage/useCostPremiumBasis";
import { useThemeDraft } from "@/features/settings/manage/useThemeDraft";
import { normalizeThemeSettings } from "@/features/settings/themeSettings";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useAdminEntryPath } from "@/hooks/useAdminEntryPath";
import { useHourlyClock } from "@/hooks/useClock";

const FALLBACK_THEME_NAME = "Komari-Theme-Nodora";

export function ThemeManage() {
  const now = useHourlyClock();
  const adminEntryPath = useAdminEntryPath();
  const {
    data: config,
    isLoading: configLoading,
    error: configError,
    refetch: refetchConfig,
  } = usePublicConfig();
  const admin = useAdminPingData();
  const form = useThemeDraft(config);
  const { draft, patch, updateDraft, seeded, suggestMultiPingTasks } = form;

  // 只有能从任务名里认出电信 / 联通 / 移动各一条时才代填，认不出就留空由站长选，
  // 不把前三项无关任务当成三网线路。
  React.useEffect(() => {
    const matched = seeded ? matchCarrierPingTasks(admin.tasks) : null;
    if (matched) {
      suggestMultiPingTasks(matched);
    }
  }, [admin.tasks, seeded, suggestMultiPingTasks]);

  const savedSettings = React.useMemo(
    () => normalizeThemeSettings(config?.theme_settings),
    [config?.theme_settings],
  );
  const { premiumDetailByUuid, premiumRateLoading, premiumBasisAt } = useCostPremiumBasis(
    savedSettings,
    now,
  );
  const patchPremiumPaid = React.useCallback(
    (uuid: string, rawValue: string) =>
      updateDraft((prev) => {
        const costPremiums = editPremiumPaid(prev.costPremiums, uuid, rawValue, premiumBasisAt);
        return costPremiums === prev.costPremiums ? prev : { ...prev, costPremiums };
      }),
    [premiumBasisAt, updateDraft],
  );
  const patchPremiumAcquiredAt = React.useCallback(
    (uuid: string, rawValue: string) =>
      updateDraft((prev) => {
        const costPremiums = editPremiumAcquiredAt(
          prev.costPremiums,
          uuid,
          rawValue,
          premiumBasisAt,
        );
        return costPremiums === prev.costPremiums ? prev : { ...prev, costPremiums };
      }),
    [premiumBasisAt, updateDraft],
  );

  const assignedNodeCount = React.useMemo(
    () =>
      Object.values(draft.homepagePingBindings).reduce((total, uuids) => total + uuids.length, 0),
    [draft.homepagePingBindings],
  );
  const configuredNodeCount = React.useMemo(
    () =>
      admin.clients.filter((client) => draft.homepageMultiPingNodeTaskIds[client.uuid]).length,
    [admin.clients, draft.homepageMultiPingNodeTaskIds],
  );

  if (configLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner size={24} />
      </div>
    );
  }
  if (!config) {
    return <ConfigLoadError error={configError} onRetry={() => void refetchConfig()} />;
  }
  if (form.accessRevoked || admin.accessDenied) {
    return <Navigate to="/" replace />;
  }

  const bindingRatio = `${assignedNodeCount} / ${admin.clients.length}`;
  const saveProps = {
    saving: form.saving,
    saveDisabled: form.saveDisabled,
    saveError: form.error,
    onSave: form.save,
  };

  return (
    <div className="theme-manage flex flex-col gap-5 py-2">
      <ManageHeader
        themeName={config.theme || FALLBACK_THEME_NAME}
        bindingSummary={
          draft.enableHomepageMultiPing ? `三网覆盖 ${configuredNodeCount} 台` : bindingRatio
        }
        saving={form.saving}
        isDirty={form.isDirty}
        saveDisabled={form.saveDisabled}
        onReset={form.reset}
        onSave={() => void form.save()}
      />
      <ManageNotices message={form.message} error={form.error} adminError={admin.errorMessage} />
      <DefaultViewPanel draft={draft} patch={patch} />
      <BackgroundPanel draft={draft} patch={patch} />
      <HomeBehaviorPanel draft={draft} patch={patch} />
      <HiddenNodesPanel draft={draft} patch={patch} />
      <CardFieldsPanel draft={draft} patch={patch} />
      <DetailPanel draft={draft} patch={patch} />
      <TrafficResetPanel
        {...saveProps}
        clients={admin.clients}
        disabled={admin.clientsLoading || admin.clientsFailed}
        days={draft.trafficResetDays}
        now={now}
        patch={patch}
      />
      <CostPanel
        draft={draft}
        patch={patch}
        draftCostRateApiUrlInvalid={form.costRateApiUrlInvalid}
      />
      <PremiumPanel
        clients={admin.clients}
        clientsLoading={admin.clientsLoading}
        costPremiums={draft.costPremiums}
        detailByUuid={premiumDetailByUuid}
        rateLoading={premiumRateLoading}
        onPatchPaid={patchPremiumPaid}
        onPatchAcquiredAt={patchPremiumAcquiredAt}
      />
      <LatencyPanel
        {...saveProps}
        draft={draft}
        patch={patch}
        updateDraft={updateDraft}
        admin={admin}
        adminPingHref={adminEntryPath ? `${adminEntryPath}/ping` : undefined}
        storedNodeTaskIds={config.theme_settings?.homepageMultiPingNodeTaskIds}
        configuredNodeCount={configuredNodeCount}
        bindingSummary={
          draft.enableHomepageMultiPing ? `${configuredNodeCount} 台单独覆盖` : bindingRatio
        }
        multiPingInvalid={form.multiPingInvalid}
      />
    </div>
  );
}
