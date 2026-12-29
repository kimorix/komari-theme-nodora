import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  Link,
  Navigate,
} from "react-router";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, EyeOff, RefreshCw, Save, Search, SlidersHorizontal } from "lucide-react";
import { clsx } from "clsx";
import "@/styles/subpage-panel.css";
import "@/features/settings/styles/theme-admin-controls.css";
import "@/features/settings/styles/theme-manage.css";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { TrafficResetConfigPanel } from "@/features/settings/TrafficResetConfigPanel";
import { Spinner } from "@/components/feedback/Spinner";
import { usePublicConfig } from "@/features/settings/usePublicConfig";
import { useAdminEntryPath } from "@/hooks/useAdminEntryPath";
import { useHourlyClock } from "@/hooks/useClock";
import { queryClient } from "@/services/http/queryClient";
import { ApiRequestError, getAdminClients, getAdminPingTasks } from "@/services/api";
import { updateThemeSettings, type StoredThemeSettings } from "@/features/settings/themeSettingsStore";
import type { ThemeSettings } from "@/types/komari";
import {
  type BackgroundPosition,
  type BackgroundSize,
  normalizeBackgroundUrl,
  parseBackgroundAlignment,
} from "@/utils/background";
import { calculateCostPremiumAmount, isCostRateApiUrlValid } from "@/features/billing/cost";
import { normalizeNodeIdentityList } from "@/features/nodes/model/nodeIdentity";
import { type MultiPingNodeRoutes } from "@/features/ping/carrierRoutes";
import {
  findIncompleteHomepageMultiPingNodeTaskIds,
  HOMEPAGE_MULTI_PING_TASK_COUNT,
  matchCarrierPingTasks,
  normalizeHomepageMultiPingNodeTaskIds,
  normalizeHomepageMultiPingTaskIds,
  type HomepageMultiPingNodeLabels,
  type HomepageMultiPingNodeTaskIds,
  type HomepagePingTaskBindings,
} from "@/features/ping/pingTasks";
import {
  DEFAULT_THEME_SETTINGS,
  normalizeThemeSettings,
  type ResolvedThemeSettings,
} from "@/features/settings/themeSettings";
import {
  localDateInputMax,
  sortTasks,
  buildPremiumEntry,
  sortClients,
  filterClients,
  invertBindings,
  pickManagedThemeSettings,
  managedSettingsSignature,
  type ThemeDraft,
  draftFromSettings,
  draftToSettings,
  EMPTY_ADMIN_CLIENTS,
  EMPTY_ASSIGNED_CLIENTS,
} from "@/features/settings/manage/model";
import { BackgroundPanel } from "@/features/settings/manage/BackgroundPanel";
import { HomeBehaviorPanel } from "@/features/settings/manage/HomeBehaviorPanel";
import { CardFieldsPanel } from "@/features/settings/manage/CardFieldsPanel";
import { DetailPanel } from "@/features/settings/manage/DetailPanel";
import { CostPanel } from "@/features/settings/manage/CostPanel";
import { TaskBindingSection } from "@/features/settings/manage/TaskBindingSection";
import { DefaultViewPanel } from "@/features/settings/manage/DefaultViewPanel";
import { PremiumPanel } from "@/features/settings/manage/PremiumPanel";
import { useCostPremiumBasis } from "@/features/settings/manage/useCostPremiumBasis";
import { MultiPingNodeConfigControl } from "@/features/settings/manage/MultiPingNodeConfigControl";

export function ThemeManage() {
  const now = useHourlyClock();
  const adminEntryPath = useAdminEntryPath();
  const adminPingHref = adminEntryPath ? `${adminEntryPath}/ping` : undefined;
  const {
    data: config,
    isLoading: configLoading,
    error: configError,
    refetch: refetchConfig,
  } = usePublicConfig();
  // 全部托管设置收敛为单个草稿对象。之前是 30 个平行 useState,每新增一项设置要同步维护
  // 声明/seedDrafts/payload/依赖数组四处清单;现在键清单只在 pickManagedThemeSettings 一处。
  const [draft, setDraft] = useState<ThemeDraft>(() =>
    draftFromSettings(DEFAULT_THEME_SETTINGS),
  );
  const [expandedTaskId, setExpandedTaskId] = useState<number | null>(null);
  const [taskSearch, setTaskSearch] = useState("");
  const [nodeSearch, setNodeSearch] = useState("");
  const [trafficResetOpen, setTrafficResetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [accessRevoked, setAccessRevoked] = useState(false);
  const savingDraftRef = useRef<ThemeDraft | null>(null);
  const editVersionRef = useRef(0);

  // 单字段更新收口,所有表单控件都走它。值未变时原样返回 prev,保留旧的独立 useState
  // 在同值 set 时不触发重渲染的行为。
  const patch = useCallback(
    <K extends keyof ThemeDraft>(key: K, value: ThemeDraft[K]) => {
      editVersionRef.current += 1;
      setDraft((prev) => (Object.is(prev[key], value) ? prev : { ...prev, [key]: value }));
    },
    [],
  );
  // 绑定关系的三个入口(勾选/全选/清空)都是基于前值的函数式更新,单独收口。
  const patchBindings = useCallback(
    (updater: (prev: HomepagePingTaskBindings) => HomepagePingTaskBindings) => {
      editVersionRef.current += 1;
      setDraft((prev) => ({
        ...prev,
        homepagePingBindings: updater(prev.homepagePingBindings),
      }));
    },
    [],
  );
  const toggleTaskExpanded = useCallback((taskId: number) => {
    setExpandedTaskId((current) => (current === taskId ? null : taskId));
    setNodeSearch("");
  }, []);
  const patchMultiPingTask = useCallback((slot: number, rawValue: string) => {
    editVersionRef.current += 1;
    setDraft((prev) => {
      const nextIds = [...prev.homepageMultiPingTaskIds];
      if (rawValue === "") {
        nextIds.splice(slot, 1);
      } else {
        nextIds[slot] = Number(rawValue);
      }
      const homepageMultiPingTaskIds = normalizeHomepageMultiPingTaskIds(nextIds);
      return JSON.stringify(homepageMultiPingTaskIds) ===
        JSON.stringify(prev.homepageMultiPingTaskIds)
        ? prev
        : { ...prev, homepageMultiPingTaskIds };
    });
  }, []);
  const patchNodeMultiPingTaskIds = useCallback(
    (next: HomepageMultiPingNodeTaskIds) => {
      editVersionRef.current += 1;
      const normalized = normalizeHomepageMultiPingNodeTaskIds(next);
      setDraft((prev) =>
        JSON.stringify(prev.homepageMultiPingNodeTaskIds) === JSON.stringify(normalized)
          ? prev
          : { ...prev, homepageMultiPingNodeTaskIds: normalized },
      );
    },
    [],
  );
  const patchNodeMultiPingLabels = useCallback(
    (next: HomepageMultiPingNodeLabels) => {
      editVersionRef.current += 1;
      // 与回程路线同理：草稿保留原始输入(不实时 trim)，否则 "CN2 GIA" 中间的空格打不出来；
      // 只丢掉三项全空的服务器。失焦时输入框自己 trim，保存时 draftThemeSettings 再完整归一化。
      const pruned = Object.fromEntries(
        Object.entries(next).filter(
          ([, labels]) => Array.isArray(labels) && labels.some((label) => (label ?? "").trim() !== ""),
        ),
      ) as HomepageMultiPingNodeLabels;
      setDraft((prev) =>
        JSON.stringify(prev.homepageMultiPingNodeLabels) === JSON.stringify(pruned)
          ? prev
          : { ...prev, homepageMultiPingNodeLabels: pruned },
      );
    },
    [],
  );
  const patchNodeMultiPingRoutes = useCallback(
    (next: MultiPingNodeRoutes) => {
      editVersionRef.current += 1;
      // 草稿里保留原始输入(不 trim),否则输入 "CN2 GIA" 时空格会被立刻吞掉;
      // 只丢掉三项全空的服务器。保存时 draftThemeSettings 再完整归一化。
      const pruned = Object.fromEntries(
        Object.entries(next).filter(([, routes]) => routes.some((route) => route.trim() !== "")),
      );
      setDraft((prev) =>
        JSON.stringify(prev.multiPingNodeRoutes) === JSON.stringify(pruned)
          ? prev
          : { ...prev, multiPingNodeRoutes: pruned },
      );
    },
    [],
  );

  const {
    data: pingTasks,
    isLoading: tasksLoading,
    error: tasksError,
  } = useQuery({
    queryKey: ["admin", "ping-tasks"],
    queryFn: ({ signal }) => getAdminPingTasks({ signal }),
    staleTime: 30_000,
    retry: false,
  });
  const {
    data: adminClients,
    isLoading: clientsLoading,
    error: clientsError,
  } = useQuery({
    queryKey: ["admin", "clients"],
    queryFn: ({ signal }) => getAdminClients({ signal }),
    staleTime: 30_000,
    retry: false,
  });

  const sourceThemeSettings = useMemo(
    () => normalizeThemeSettings(config?.theme_settings),
    [config?.theme_settings],
  );
  // 按内容判断服务端设置是否真的变化，避免同内容 refetch 重置草稿。
  const sourceSignature = useMemo(
    () => JSON.stringify(pickManagedThemeSettings(sourceThemeSettings)),
    [sourceThemeSettings],
  );
  const lastSeededSignatureRef = useRef<string | null>(null);

  // 把服务端设置灌入草稿的唯一出口,reseed effect 和重置按钮都走它,避免两边逻辑漂移。
  const seedDrafts = useCallback((next: ResolvedThemeSettings) => {
    setDraft(draftFromSettings(next));
  }, []);

  const sortedTasks = useMemo(() => sortTasks(pingTasks ?? []), [pingTasks]);

  // 三网模式默认开启,但全局任务不再静默自动填充:只有能从任务名/目标里明确识别出
  // 电信/联通/移动各一条时才自动填;识别不出就留空,下方提示管理员手动选,避免把
  // 前三项非三网任务静默绑成三网线路、首页显示错误线路。
  useEffect(() => {
    if (sortedTasks.length < HOMEPAGE_MULTI_PING_TASK_COUNT) return;
    setDraft((prev) => {
      if (!prev.enableHomepageMultiPing || prev.homepageMultiPingTaskIds.length > 0) return prev;
      const matched = matchCarrierPingTasks(sortedTasks);
      if (!matched) return prev;
      const homepageMultiPingTaskIds = normalizeHomepageMultiPingTaskIds(matched);
      return { ...prev, homepageMultiPingTaskIds };
    });
  }, [sortedTasks]);
  // 全局任务为空、且任务名里识别不出三网线路时,明确告诉管理员没自动填、请手动选。
  const carrierAutoFillUnavailable =
    draft.enableHomepageMultiPing &&
    draft.homepageMultiPingTaskIds.length === 0 &&
    !tasksLoading &&
    sortedTasks.length >= HOMEPAGE_MULTI_PING_TASK_COUNT &&
    matchCarrierPingTasks(sortedTasks) == null;
  const sortedClients = useMemo(() => sortClients(adminClients ?? []), [adminClients]);
  const clientsById = useMemo(
    () => new Map(sortedClients.map((client) => [client.uuid, client])),
    [sortedClients],
  );

  const filteredTasks = useMemo(() => {
    const keyword = taskSearch.trim().toLowerCase();
    if (!keyword) return sortedTasks;
    return sortedTasks.filter((task) => {
      return (
        task.name.toLowerCase().includes(keyword) ||
        String(task.id).includes(keyword) ||
        task.type.toLowerCase().includes(keyword) ||
        task.target.toLowerCase().includes(keyword)
      );
    });
  }, [sortedTasks, taskSearch]);

  const visibleClients = useMemo(
    () => filterClients(sortedClients, nodeSearch),
    [nodeSearch, sortedClients],
  );
  const { premiumDetailByUuid, premiumRateLoading, premiumBasisAt } = useCostPremiumBasis(
    sourceThemeSettings,
    now,
  );

  // 收购价清空即删条目；溢价按收购日的回算剩余价值算出并固化，不随后续续费/汇率漂移。
  const patchPremiumPaid = useCallback(
    (uuid: string, rawValue: string) => {
      editVersionRef.current += 1;
      setDraft((prev) => {
        const next = { ...prev.costPremiums };
        if (rawValue.trim() === "") {
          if (!(uuid in next)) return prev;
          delete next[uuid];
          return { ...prev, costPremiums: next };
        }
        const paid = Number(rawValue);
        if (!Number.isFinite(paid) || paid < 0) return prev;
        const current = prev.costPremiums[uuid];
        if (current && Object.is(current.paidCny, paid)) return prev;
        const acquiredAt = current?.acquiredAt ?? localDateInputMax();
        const storedBasis =
          current?.paidCny != null ? current.paidCny - current.amount : Number.NaN;
        const basis = Number.isFinite(storedBasis)
          ? storedBasis
          : premiumBasisAt(uuid, acquiredAt);
        if (basis == null) return prev;
        next[uuid] = buildPremiumEntry(
          calculateCostPremiumAmount(paid, basis, current),
          paid,
          acquiredAt,
        );
        return { ...prev, costPremiums: next };
      });
    },
    [premiumBasisAt],
  );

  // 主动修改收购日期时重新回算该日剩余价值并固化新溢价；保存后仍保持固定。
  const patchPremiumAcquiredAt = useCallback(
    (uuid: string, rawValue: string) => {
      editVersionRef.current += 1;
      setDraft((prev) => {
        const current = prev.costPremiums[uuid];
        if (!current) return prev;
        const acquiredAt = rawValue.trim() || undefined;
        if (current.acquiredAt === acquiredAt) return prev;
        let amount = current.amount;
        if (acquiredAt && current.paidCny != null) {
          const basis = premiumBasisAt(uuid, acquiredAt);
          if (basis == null) return prev;
          amount = calculateCostPremiumAmount(current.paidCny, basis);
        }
        const next = { ...prev.costPremiums };
        next[uuid] = buildPremiumEntry(amount, current.paidCny, acquiredAt);
        return { ...prev, costPremiums: next };
      });
    },
    [premiumBasisAt],
  );

  const draftHiddenNodes = useMemo(
    () => normalizeNodeIdentityList(draft.hiddenNodesText),
    [draft.hiddenNodesText],
  );
  const draftCostRateApiUrlInvalid =
    draft.costRateApiUrl.trim() !== "" && !isCostRateApiUrlValid(draft.costRateApiUrl.trim());
  const draftMultiPingInvalid =
    draft.enableHomepageMultiPing &&
    draft.homepageMultiPingTaskIds.length !== HOMEPAGE_MULTI_PING_TASK_COUNT;

  // 已存逐台覆盖里不足 3 条的不完整项：归一化在读设置与保存时都会静默丢弃它们、
  // 改回全局任务，所以这里直接读原始存储值查出来点名提示，而不是读已被归一化的草稿
  //（草稿里它们已经不存在了）。只点名，不编造任何服务器的任务配置。
  const incompleteMultiPingNodeNames = useMemo(() => {
    const incompleteUuids = findIncompleteHomepageMultiPingNodeTaskIds(
      config?.theme_settings?.homepageMultiPingNodeTaskIds,
    );
    if (incompleteUuids.length === 0) return [];
    const nameByUuid = new Map(
      sortedClients.map((client) => [client.uuid, client.name || client.uuid]),
    );
    return incompleteUuids.map((uuid) => nameByUuid.get(uuid) ?? uuid);
  }, [config?.theme_settings?.homepageMultiPingNodeTaskIds, sortedClients]);

  // 保存请求和 dirty 判断都用它。
  const draftThemeSettings = useMemo(() => draftToSettings(draft), [draft]);

  // 只比较本页实际管理的设置。enableAdminButton/showPingChart 这类隐藏设置会通过
  // baseSettings 在保存时保留,但不该让表单永远显示为 dirty。
  const draftSignature = useMemo(
    () => managedSettingsSignature(draftThemeSettings as ThemeSettings & Record<string, unknown>),
    [draftThemeSettings],
  );
  // draftSignature 用的是归一化后的 cost-rate URL,非法输入会被收敛回默认值,于是非法输入
  // 不会被判为 dirty,用户既无法保存也无法重置出来。所以单独跟踪原始文本,让编辑始终把表单
  // 标为 dirty(重置可用),而保存按钮再额外按合法性把关(见下文)。
  const costRateApiUrlDirty =
    draft.costRateApiUrl.trim() !== sourceThemeSettings.costRateApiUrl;
  const isDirty =
    draftSignature !== sourceSignature ||
    costRateApiUrlDirty;
  const draftSaveInvalid =
    draftCostRateApiUrlInvalid || draftMultiPingInvalid;
  const saveDisabled = !isDirty || draftSaveInvalid;

  // 用户重新编辑后清掉「已保存」提示,避免过期的成功提示和 dirty 表单并存。
  useEffect(() => {
    if (isDirty) setMessage(null);
  }, [isDirty]);

  // 服务端设置真正变化时灌入草稿。首次灌入之后,只要表单有未保存编辑(含保存中)就跳过,
  // 避免 refetch / 其他端保存的回流静默覆盖用户草稿。
  useEffect(() => {
    if (!config) return;
    if (lastSeededSignatureRef.current === sourceSignature) return;
    if (lastSeededSignatureRef.current !== null && isDirty) return;
    lastSeededSignatureRef.current = sourceSignature;
    seedDrafts(sourceThemeSettings);
  }, [config, isDirty, sourceSignature, sourceThemeSettings, seedDrafts]);

  const assignedNodeCount = useMemo(
    () =>
      Object.values(draft.homepagePingBindings).reduce(
        (total, clients) => total + clients.length,
        0,
      ),
    [draft.homepagePingBindings],
  );
  const multiPingConfiguredNodeCount = useMemo(
    () =>
      sortedClients.filter((client) => draft.homepageMultiPingNodeTaskIds[client.uuid])
        .length,
    [draft.homepageMultiPingNodeTaskIds, sortedClients],
  );

  // 每个 client 归属哪个 task 的反查,只在绑定草稿变化时重建。与「全选可用」reducer
  // 共用 invertBindings() 避免推导漂移,并把可选节点过滤保持在 O(tasks × clients),
  // 而不是每个 client 都重扫一遍 bindings。
  const assignedTaskByClientUuid = useMemo(
    () => invertBindings(draft.homepagePingBindings),
    [draft.homepagePingBindings],
  );

  const handleSave = async (): Promise<boolean> => {
    if (
      !config?.theme ||
      savingDraftRef.current ||
      draftSaveInvalid
    ) {
      return false;
    }
    const submittedEditVersion = editVersionRef.current;
    savingDraftRef.current = draft;
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      await updateThemeSettings(config.theme, (latest) => {
        const nextSettings: StoredThemeSettings = { ...latest, ...draftThemeSettings };
        delete nextSettings.homepagePingTask;
        return nextSettings;
      });
      await queryClient.invalidateQueries({ queryKey: ["public"] });
      if (editVersionRef.current === submittedEditVersion) {
        setMessage("主题设置已保存");
        return true;
      }
      // 保存中又有新编辑：服务端本次已保存成功，不能静默无反馈；返回 false
      // 让调用方不关闭面板（新编辑尚未保存），但如实告诉用户已保存的部分。
      setMessage("主题设置已保存（有新的未保存更改）");
      return false;
    } catch (saveError) {
      if (
        saveError instanceof ApiRequestError &&
        (saveError.status === 401 || saveError.status === 403)
      ) {
        setAccessRevoked(true);
        return false;
      }
      setError(saveError instanceof Error ? saveError.message : "保存失败");
      return false;
    } finally {
      savingDraftRef.current = null;
      setSaving(false);
    }
  };

  const handleReset = () => {
    seedDrafts(sourceThemeSettings);
    setMessage(null);
    setError(null);
  };

  if (configLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Spinner size={24} />
      </div>
    );
  }

  if (!config) {
    return (
      <div className="flex min-h-[60vh] flex-col items-center justify-center gap-4 text-center">
        <div role="alert" className="space-y-2">
          <div className="text-[15px] font-semibold text-[var(--text-primary)]">
            无法读取主题配置
          </div>
          <p className="max-w-[32rem] text-[13px] text-[var(--text-secondary)]">
            {configError instanceof Error ? configError.message : "请稍后重试。"}
          </p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <button
            type="button"
            onClick={() => void refetchConfig()}
            className="control-button px-4 py-2 text-[13px] font-medium"
          >
            重试
          </button>
          <Link to="/" className="control-button px-4 py-2 text-[13px] font-medium">
            返回首页
          </Link>
        </div>
      </div>
    );
  }

  if (accessRevoked) {
    return <Navigate to="/" replace />;
  }

  const adminAccessDenied =
    (tasksError instanceof ApiRequestError &&
      (tasksError.status === 401 || tasksError.status === 403)) ||
    (clientsError instanceof ApiRequestError &&
      (clientsError.status === 401 || clientsError.status === 403));

  if (adminAccessDenied) {
    return <Navigate to="/" replace />;
  }

  const adminError =
    (tasksError instanceof Error ? tasksError.message : null) ||
    (clientsError instanceof Error ? clientsError.message : null);
  const noTasksYet = !tasksLoading && !clientsLoading && sortedTasks.length === 0;
  const noFilteredTaskMatch = !tasksLoading && !clientsLoading && !noTasksYet && filteredTasks.length === 0;
  const draftBgAlignment = parseBackgroundAlignment(draft.backgroundAlignment);
  const setBgSize = (size: BackgroundSize) =>
    patch("backgroundAlignment", `${size},${draftBgAlignment.position}`);
  const setBgPosition = (position: BackgroundPosition) =>
    patch("backgroundAlignment", `${draftBgAlignment.size},${position}`);
  const hasBackgroundMedia =
    draft.enableBackgroundImage &&
    Boolean(
        normalizeBackgroundUrl(draft.backgroundImage) ||
        normalizeBackgroundUrl(draft.backgroundImageMobile),
    );

  return (
    <div className="theme-manage flex flex-col gap-5 py-2">
      <header className="theme-masthead">
        <div className="theme-masthead-topline">
          <Link to="/" className="instance-page-back">
            <ArrowLeft size={14} />
            返回首页
          </Link>
          <div className="theme-manage-toolbar-actions">
            <button
              type="button"
              onClick={handleReset}
              disabled={!isDirty || saving}
              className="theme-manage-button"
            >
              <RefreshCw size={14} />
              <span>重置</span>
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saveDisabled || saving}
              className="theme-manage-button is-primary"
            >
              {saving ? <Spinner size={14} /> : <Save size={14} />}
              <span>{saving ? "保存中" : "保存设置"}</span>
            </button>
          </div>
        </div>
        <div className="theme-masthead-main">
          <div className="theme-masthead-headings">
            <span className="theme-masthead-kicker">NODORA · 主题控制台</span>
            <h1 className="theme-masthead-title">主题设置</h1>
            <p className="theme-masthead-desc">
              集中调整 Nodora 的展示偏好与首页延迟绑定；保存后立即应用到当前站点。
            </p>
          </div>
          <dl className="theme-masthead-meta">
            <div>
              <dt>主题</dt>
              <dd>{config?.theme || "Komari-Theme-Nodora"}</dd>
            </div>
            <div>
              <dt>已绑定 Ping</dt>
              <dd>
                {draft.enableHomepageMultiPing
                  ? `三网覆盖 ${multiPingConfiguredNodeCount} 台`
                  : `${assignedNodeCount} / ${sortedClients.length}`}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      {(message || error || adminError) && (
        <div className="flex flex-col gap-3">
          {message && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-[12px] border border-[color-mix(in_srgb,var(--status-online)_28%,transparent)] bg-[color-mix(in_srgb,var(--status-online)_11%,var(--surface))] px-4 py-3 text-[13px] text-[var(--status-online)]"
            >
              {message}
            </div>
          )}
          {error && (
            <div
              role="alert"
              className="rounded-[12px] border border-[color-mix(in_srgb,var(--status-offline)_28%,transparent)] bg-[color-mix(in_srgb,var(--status-offline)_11%,var(--surface))] px-4 py-3 text-[13px] text-[var(--status-offline)]"
            >
              {error}
            </div>
          )}
          {adminError && (
            <div
              role="alert"
              className="rounded-[12px] border border-[color-mix(in_srgb,var(--status-offline)_28%,transparent)] bg-[color-mix(in_srgb,var(--status-offline)_11%,var(--surface))] px-4 py-3 text-[13px] text-[var(--status-offline)]"
            >
              无法读取后台 Ping 任务或节点列表: {adminError}
            </div>
          )}
        </div>
      )}

      <DefaultViewPanel draft={draft} patch={patch} />

      <BackgroundPanel
        draft={draft}
        patch={patch}
        draftBgAlignment={draftBgAlignment}
        hasBackgroundMedia={hasBackgroundMedia}
        setBgPosition={setBgPosition}
        setBgSize={setBgSize}
      />

      <HomeBehaviorPanel
        draft={draft}
        patch={patch}
      />

      <InstancePanel
        kicker={<><span className="instance-panel-kicker-num">04</span>隐藏</>}
        title="隐藏节点"
        description="在此填写的节点会从首页彻底移除：不显示卡片，也不计入在线数、累计流量、实时带宽与资产等所有统计。对所有访客生效，清空即可恢复。"
        aside={<EyeOff size={16} />}
      >
        <label className="flex min-w-0 flex-col gap-2">
          <span className="text-[12px] font-medium text-[var(--text-secondary)]">
            隐藏列表
          </span>
          <textarea
            value={draft.hiddenNodesText}
            onChange={(event) => patch("hiddenNodesText", event.target.value)}
            placeholder="每行一个节点名称 / UUID，也可以用逗号分隔"
            className="surface-inset min-h-[112px] w-full resize-y px-3 py-2 text-[13px] outline-none"
          />
          <span className="text-[11px] text-[var(--text-tertiary)]">
            已隐藏 {draftHiddenNodes.length} 个节点。按名称或 UUID 匹配，大小写不敏感。
          </span>
        </label>
      </InstancePanel>

      <CardFieldsPanel
        draft={draft}
        patch={patch}
      />

      <DetailPanel draft={draft} patch={patch} />

      <InstancePanel
        title="流量重置日"
        description="按服务器设置每月重置日，未自定义的服务器继续按账单到期日推算。"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-[13px] text-[var(--text-secondary)]">
            已自定义 {sortedClients.filter((client) => draft.trafficResetDays[client.uuid] != null).length} 台，其余跟随账单日
          </span>
          <button
            type="button"
            disabled={clientsLoading || Boolean(clientsError)}
            onClick={() => setTrafficResetOpen(true)}
            className="theme-manage-button"
          >
            <SlidersHorizontal size={14} />配置重置日
          </button>
        </div>
        {trafficResetOpen && (
          <TrafficResetConfigPanel
            clients={sortedClients}
            days={draft.trafficResetDays}
            now={now}
            saving={saving}
            saveDisabled={saveDisabled}
            saveError={error}
            onChange={(next) => patch("trafficResetDays", next)}
            onClose={() => setTrafficResetOpen(false)}
            onSave={handleSave}
          />
        )}
      </InstancePanel>

      <CostPanel
        draft={draft}
        patch={patch}
        draftCostRateApiUrlInvalid={draftCostRateApiUrlInvalid}
      />

      <PremiumPanel
        clients={sortedClients}
        clientsLoading={clientsLoading}
        costPremiums={draft.costPremiums}
        detailByUuid={premiumDetailByUuid}
        rateLoading={premiumRateLoading}
        onPatchPaid={patchPremiumPaid}
        onPatchAcquiredAt={patchPremiumAcquiredAt}
      />

      <InstancePanel
        kicker={<><span className="instance-panel-kicker-num">08</span>延迟</>}
        title="主页延迟检测"
        description={
          <>
            单线路模式为每个节点绑定一项 Ping 任务；开启三网模式后，大卡片和小卡片默认展示三项全局任务，也可以为每台服务器单独覆盖探测点。线路名称默认用 Ping 任务名，也可以在按服务器覆盖里为某台服务器单独改名（留空则继续用任务名）。迷你卡片与列表仍显示节点的单线路绑定。
            {" "}
            如果当前还没有可用任务，请先前往
            {" "}
            <a href={adminPingHref} className="theme-manage-inline-link">
              后台 Ping 管理
            </a>
            {" "}
            创建任务，再回来完成绑定。
          </>
        }
        aside={
          <div className="text-[11px] text-[var(--text-tertiary)]">
            {tasksLoading || clientsLoading
              ? "载入中"
              : draft.enableHomepageMultiPing
                ? `已覆盖 ${multiPingConfiguredNodeCount} 台`
                : `${sortedTasks.length} 个任务`}
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          <div
            className={clsx(
              "surface-inset px-4 py-4",
              draft.enableHomepageMultiPing &&
                "border-[color-mix(in_srgb,var(--accent-500)_32%,var(--hairline))]",
            )}
          >
            <label className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-[var(--text-primary)]">
                  开启三网模式
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  大卡片和小卡片使用三网延迟；未单独配置的服务器继承下面的全局默认线路。
                </span>
              </span>
              <input
                type="checkbox"
                checked={draft.enableHomepageMultiPing}
                disabled={
                  !draft.enableHomepageMultiPing &&
                  !tasksLoading &&
                  sortedTasks.length < HOMEPAGE_MULTI_PING_TASK_COUNT
                }
                onChange={(event) =>
                  patch("enableHomepageMultiPing", event.target.checked)
                }
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-500)]"
              />
            </label>

            {draft.enableHomepageMultiPing && (
              <div className="mt-4 border-t border-[var(--hairline)] pt-4">
                <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
                  <span className="text-[12px] font-medium text-[var(--text-primary)]">
                    全局默认线路
                  </span>
                  <span className="text-[11px] text-[var(--text-tertiary)]">
                    按顺序显示在节点卡片中
                  </span>
                </div>
                <div className="grid gap-3 md:grid-cols-3">
                  {Array.from(
                    { length: HOMEPAGE_MULTI_PING_TASK_COUNT },
                    (_, slot) => {
                      const selectedTaskId =
                        draft.homepageMultiPingTaskIds[slot];
                      return (
                        <label key={slot} className="min-w-0">
                          <span className="mb-1.5 block text-[11px] font-medium text-[var(--text-secondary)]">
                            线路 {slot + 1}
                          </span>
                          <select
                            value={selectedTaskId ?? ""}
                            onChange={(event) =>
                              patchMultiPingTask(slot, event.target.value)
                            }
                            aria-label={`三网线路 ${slot + 1}`}
                            className="surface-inset w-full px-3 py-2 text-[13px] text-[var(--text-primary)] outline-none"
                          >
                            <option value="">选择 Ping 任务</option>
                            {selectedTaskId != null &&
                              !sortedTasks.some((task) => task.id === selectedTaskId) && (
                                <option value={selectedTaskId}>
                                  任务 #{selectedTaskId}（当前不可用）
                                </option>
                              )}
                            {sortedTasks.map((task) => (
                              <option
                                key={task.id}
                                value={task.id}
                                disabled={
                                  task.id !== selectedTaskId &&
                                  draft.homepageMultiPingTaskIds.includes(task.id)
                                }
                              >
                                {task.name || `任务 #${task.id}`}
                              </option>
                            ))}
                          </select>
                        </label>
                      );
                    },
                  )}
                </div>
                <p
                  className={clsx(
                    "mt-3 text-[11px] leading-relaxed",
                    draftMultiPingInvalid
                      ? "text-[var(--status-error)]"
                      : "text-[var(--text-tertiary)]",
                  )}
                  role={draftMultiPingInvalid ? "alert" : undefined}
                >
                  {carrierAutoFillUnavailable
                    ? "未能从 Ping 任务名识别出电信 / 联通 / 移动三条线路，未自动填充，请在上方手动选择三条任务。"
                    : draftMultiPingInvalid
                      ? "请选满 3 个不同的 Ping 任务后再保存。"
                      : "未设置单独覆盖的服务器都会使用这三项任务。"}
                </p>
                {incompleteMultiPingNodeNames.length > 0 && (
                  <p
                    className="mt-3 text-[11px] leading-relaxed text-[var(--status-error)]"
                    role="alert"
                  >
                    以下服务器的逐台三网覆盖不完整（不足 3 条任务），
                    {draftMultiPingInvalid
                      ? "已被丢弃（全局任务配满 3 条后才按全局任务显示）："
                      : "已被丢弃、改用全局任务："}
                    {incompleteMultiPingNodeNames.join("、")}。如需单独覆盖，请在下方“配置服务器探测点”里重新配满 3
                    条任务。
                  </p>
                )}

                <MultiPingNodeConfigControl
                  clients={sortedClients}
                  tasks={sortedTasks}
                  globalTaskIds={draft.homepageMultiPingTaskIds}
                  nodeTaskIds={draft.homepageMultiPingNodeTaskIds}
                  nodeLabels={draft.homepageMultiPingNodeLabels}
                  nodeRoutes={draft.multiPingNodeRoutes}
                  configuredNodeCount={multiPingConfiguredNodeCount}
                  disabled={draftMultiPingInvalid || clientsLoading || tasksLoading}
                  saving={saving}
                  saveError={error}
                  saveDisabled={saveDisabled}
                  onChange={patchNodeMultiPingTaskIds}
                  onLabelsChange={patchNodeMultiPingLabels}
                  onRoutesChange={patchNodeMultiPingRoutes}
                  onSave={handleSave}
                />
              </div>
            )}
          </div>

          <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_minmax(240px,320px)]">
            <label className="surface-inset flex items-center gap-2 px-3 py-2">
              <Search size={14} className="text-[var(--text-tertiary)]" />
              <input
                value={taskSearch}
                onChange={(event) => setTaskSearch(event.target.value)}
                placeholder="搜索 Ping 任务名称 / ID / 类型 / 目标"
                aria-label="搜索 Ping 任务"
                className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
              />
            </label>
            <div className="surface-inset flex items-center justify-between gap-3 px-3 py-2 text-[12px] text-[var(--text-secondary)]">
              <span>首页绑定总数</span>
              <strong className="text-[var(--text-primary)]">
                {draft.enableHomepageMultiPing
                  ? `${multiPingConfiguredNodeCount} 台单独覆盖`
                  : `${assignedNodeCount} / ${sortedClients.length}`}
              </strong>
            </div>
          </div>

          <div className="surface-inset px-4 py-4">
            <label className="flex items-start justify-between gap-4">
              <span className="min-w-0">
                <span className="block text-[13px] font-medium text-[var(--text-primary)]">
                  显示三网线路
                </span>
                <span className="mt-1 block text-[11px] leading-relaxed text-[var(--text-tertiary)]">
                  大卡片和小卡片 V4 / V6 旁的电信 / 联通 / 移动路线胶囊（卡片只显示回程，如“电｜CN2 GIA”；配了不同去程时胶囊右上角有个小圆点，完整去程在悬停与详情页）。与三网延迟互不依赖，默认开启。
                  {draft.enableHomepageMultiPing ? "手动填写在上方“配置服务器探测点”里。" : ""}
                </span>
              </span>
              <input
                type="checkbox"
                checked={draft.showCarrierRoutes}
                onChange={(event) => patch("showCarrierRoutes", event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--accent-500)]"
              />
            </label>
            {draft.showCarrierRoutes && !draft.enableHomepageMultiPing && (
              <MultiPingNodeConfigControl
                routesOnly
                clients={sortedClients}
                tasks={sortedTasks}
                globalTaskIds={draft.homepageMultiPingTaskIds}
                nodeTaskIds={draft.homepageMultiPingNodeTaskIds}
                nodeLabels={draft.homepageMultiPingNodeLabels}
                nodeRoutes={draft.multiPingNodeRoutes}
                configuredNodeCount={multiPingConfiguredNodeCount}
                disabled={clientsLoading}
                saving={saving}
                saveError={error}
                saveDisabled={saveDisabled}
                onChange={patchNodeMultiPingTaskIds}
                onLabelsChange={patchNodeMultiPingLabels}
                onRoutesChange={patchNodeMultiPingRoutes}
                onSave={handleSave}
              />
            )}
          </div>

          {draft.enableHomepageMultiPing && (
            <div className="text-[11px] text-[var(--text-tertiary)]">
              下方单线路绑定继续用于迷你卡片和列表；大卡片与小卡片使用上方三项任务。
            </div>
          )}

          {(tasksLoading || clientsLoading) && (
            <div className="flex min-h-[20vh] items-center justify-center">
              <Spinner size={24} />
            </div>
          )}

          {noTasksYet && (
            <div className="theme-manage-empty-state">
              <span>当前还没有可用于首页展示的 Ping 任务。</span>
              <a href={adminPingHref} className="theme-manage-inline-link">
                前往后台 Ping 管理创建任务
              </a>
            </div>
          )}

          {noFilteredTaskMatch && (
            <div className="surface-inset px-4 py-5 text-[13px] text-[var(--text-secondary)]">
              没有匹配的 Ping 任务。
            </div>
          )}

          {!tasksLoading &&
            !clientsLoading &&
            !noTasksYet &&
            filteredTasks.map((task) => {
              const expanded = expandedTaskId === task.id;
              return (
                <TaskBindingSection
                  key={task.id}
                  task={task}
                  assigned={
                    draft.homepagePingBindings[String(task.id)] ?? EMPTY_ASSIGNED_CLIENTS
                  }
                  expanded={expanded}
                  clientsById={clientsById}
                  // 收起的卡片收到稳定空值:节点搜索的每次击键只重渲展开的那一张。
                  visibleClients={expanded ? visibleClients : EMPTY_ADMIN_CLIENTS}
                  assignedTaskByClientUuid={assignedTaskByClientUuid}
                  nodeSearch={expanded ? nodeSearch : ""}
                  onNodeSearch={setNodeSearch}
                  onToggleExpand={toggleTaskExpanded}
                  onPatchBindings={patchBindings}
                />
              );
            })}
        </div>
      </InstancePanel>

    </div>
  );
}
