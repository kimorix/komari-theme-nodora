import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, SlidersHorizontal, X } from "lucide-react";
import { clsx } from "clsx";
import { Flag } from "@/components/ui/Flag";
import type { AdminClient, PingTask } from "@/types/komari";
import { isImeKeyEvent } from "@/utils/ime";
import { lockBodyScroll } from "@/utils/scrollLock";
import { ThemeConfigSaveFooter } from "./ThemeConfigSaveFooter";
import { NodeConfigList, NodeListTools } from "./multi-ping/NodeConfigList";
import { NodeRouteEditor } from "./multi-ping/NodeRouteEditor";
import { NodeTaskEditor } from "./multi-ping/NodeTaskEditor";
import {
  createNodeConfigActions,
  filterClients,
  listClientGroups,
  useInvalidTasks,
  useTaskDirectory,
  type NodeConfigDrafts,
  type NodeListQuery,
} from "./multi-ping/nodeConfigModel";

const INITIAL_QUERY: NodeListQuery = { search: "", group: "", filter: "all" };

interface MultiPingNodeConfigPanelProps extends NodeConfigDrafts {
  open: boolean;
  clients: AdminClient[];
  tasks: PingTask[];
  saving: boolean;
  saveDisabled: boolean;
  saveError: string | null;
  onClose: () => void;
  onSave: () => Promise<boolean>;
  /** 只编辑回程路线（三网延迟关闭、但路线显示开启时）：隐藏探测点 / 显示名部分。 */
  routesOnly?: boolean;
}

/** 弹层打开期间锁滚动、把焦点放到关闭按钮，Esc 关闭。 */
function useConfigDialog(open: boolean, onClose: () => void) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  // onClose 用 ref 存：锁只在 open 变化时走，父组件重渲染不触发反复加锁/解锁。
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    if (!open) {
      return;
    }
    const unlock = lockBodyScroll();
    closeButtonRef.current?.focus();
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isImeKeyEvent(event)) {
        onCloseRef.current();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      unlock();
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return closeButtonRef;
}

export function MultiPingNodeConfigPanel(props: MultiPingNodeConfigPanelProps) {
  const { open, clients, tasks, nodeTaskIds, onClose, routesOnly = false } = props;
  const [query, setQuery] = useState(INITIAL_QUERY);
  const [selectedUuid, setSelectedUuid] = useState(() => clients[0]?.uuid ?? "");
  const [mobileEditorOpen, setMobileEditorOpen] = useState(false);
  const closeButtonRef = useConfigDialog(open, onClose);

  const directory = useTaskDirectory(tasks);
  const invalidTasks = useInvalidTasks(clients, props, directory);
  const groups = useMemo(() => listClientGroups(clients), [clients]);
  const customCount = useMemo(
    () => clients.filter((client) => nodeTaskIds[client.uuid]).length,
    [clients, nodeTaskIds],
  );
  const filteredClients = useMemo(
    () => filterClients(clients, query, nodeTaskIds),
    [clients, query, nodeTaskIds],
  );
  const selectedClient =
    filteredClients.find((client) => client.uuid === selectedUuid) ?? filteredClients[0];

  // 选中的服务器被筛掉后改选第一台，清掉筛选也停在新选的这台。
  const effectiveUuid = selectedClient?.uuid ?? "";
  useEffect(() => {
    if (open) {
      setSelectedUuid(effectiveUuid);
    }
  }, [open, effectiveUuid]);

  if (!open) {
    return null;
  }

  const selectClient = (uuid: string) => {
    setSelectedUuid(uuid);
    setMobileEditorOpen(true);
  };

  const renderEditors = (client: AdminClient) => {
    const actions = createNodeConfigActions(client.uuid, props, tasks);
    return (
      <>
        {!routesOnly && (
          <NodeTaskEditor
            client={client}
            overrideTaskIds={nodeTaskIds[client.uuid]}
            globalTaskIds={props.globalTaskIds}
            invalidTaskIds={invalidTasks.lookup(client.uuid)}
            labels={props.nodeLabels[client.uuid]}
            directory={directory}
            actions={actions}
          />
        )}
        <NodeRouteEditor
          client={client}
          routes={props.nodeRoutes[client.uuid]}
          onPatch={actions.patchRoute}
        />
      </>
    );
  };

  return createPortal(
    <div className="multi-ping-config-backdrop" onMouseDown={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="multi-ping-config-title"
        className="multi-ping-config-panel"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <header className="multi-ping-config-header">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold text-[var(--text-tertiary)]">
              <SlidersHorizontal size={14} />
              {routesOnly ? "三网线路" : "三网延迟"}
            </div>
            <h2
              id="multi-ping-config-title"
              className="mt-1 text-[19px] font-semibold text-[var(--text-primary)]"
            >
              {routesOnly ? "按服务器配置去程 / 回程" : "按服务器配置探测点"}
            </h2>
            <p className="mt-1 text-[12px] text-[var(--text-secondary)]" hidden={routesOnly}>
              已单独配置 {customCount} / {clients.length} 台，其余继承全局默认
              {invalidTasks.count > 0 ? `，${invalidTasks.count} 台含未绑定探测点。` : "。"}
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            className="multi-ping-config-icon-button"
            aria-label="关闭配置面板"
            title="关闭"
          >
            <X size={18} />
          </button>
        </header>

        <div className="multi-ping-config-body">
          <aside
            className={clsx("multi-ping-config-sidebar", mobileEditorOpen && "is-mobile-hidden")}
          >
            <NodeListTools
              query={query}
              groups={groups}
              total={clients.length}
              customCount={customCount}
              onChange={setQuery}
            />
            <NodeConfigList
              clients={filteredClients}
              query={query}
              selectedUuid={selectedClient?.uuid}
              directory={directory}
              getOverride={(uuid) => nodeTaskIds[uuid]}
              getInvalidTaskIds={invalidTasks.lookup}
              onSelect={selectClient}
            />
          </aside>

          <main className={clsx("multi-ping-config-editor", mobileEditorOpen && "is-mobile-open")}>
            {selectedClient ? (
              <NodeConfigEditor
                client={selectedClient}
                onBack={() => setMobileEditorOpen(false)}
              >
                {renderEditors(selectedClient)}
              </NodeConfigEditor>
            ) : (
              <div className="flex min-h-[18rem] items-center justify-center text-[13px] text-[var(--text-tertiary)]">
                选择一台服务器开始配置。
              </div>
            )}
          </main>
        </div>

        <ThemeConfigSaveFooter
          saving={props.saving}
          saveDisabled={props.saveDisabled}
          saveError={props.saveError}
          onClose={onClose}
          onSave={props.onSave}
        />
      </section>
    </div>,
    document.body,
  );
}

interface NodeConfigEditorProps {
  client: AdminClient;
  onBack: () => void;
  children: React.ReactNode;
}

/** 右侧编辑区的外框：手机上带返回列表的按钮。 */
function NodeConfigEditor({ client, onBack, children }: NodeConfigEditorProps) {
  return (
    <>
      <div className="multi-ping-config-editor-head">
        <button type="button" onClick={onBack} className="multi-ping-config-mobile-back">
          <ArrowLeft size={15} />
          服务器列表
        </button>
        <div className="flex items-start gap-3">
          <Flag region={client.region} size={20} />
          <div className="min-w-0">
            <h3 className="truncate text-[17px] font-semibold text-[var(--text-primary)]">
              {client.name || client.uuid}
            </h3>
            <p className="mt-1 break-all text-[11px] text-[var(--text-tertiary)]">
              {[client.group, client.region, client.uuid].filter(Boolean).join(" · ")}
            </p>
          </div>
        </div>
      </div>
      <div className="multi-ping-config-editor-content">{children}</div>
    </>
  );
}
