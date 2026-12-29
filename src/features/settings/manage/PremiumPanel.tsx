import { useMemo, useState, type ComponentProps } from "react";
import { Search } from "lucide-react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { Spinner } from "@/components/feedback/Spinner";
import { localDateInputMax, filterClients } from "./model";
import { PremiumList } from "./PremiumList";

type PremiumListProps = ComponentProps<typeof PremiumList>;

interface PremiumPanelProps
  extends Pick<
    PremiumListProps,
    "clients" | "costPremiums" | "detailByUuid" | "rateLoading" | "onPatchPaid" | "onPatchAcquiredAt"
  > {
  clientsLoading: boolean;
}

/** 07 溢价：按收购价与收购日固化每台的溢价。 */
export function PremiumPanel({
  clients,
  clientsLoading,
  costPremiums,
  detailByUuid,
  rateLoading,
  onPatchPaid,
  onPatchAcquiredAt,
}: PremiumPanelProps) {
  const [search, setSearch] = useState("");
  const filteredClients = useMemo(() => filterClients(clients, search), [clients, search]);

  return (
    <InstancePanel
      kicker={<><span className="instance-panel-kicker-num">07</span>溢价</>}
      title="收购溢价"
      description="填写实际收购价（人民币），系统使用当前价格、周期、到期日和汇率回算收购日的剩余价值，再固化溢价（收购价 − 收购日剩余价值，可正可负）。后续续费和汇率变化不会自动改写；主动修改收购日期时会重新计算并固化。收购日期同时用于溢价月摊与尚未摊销价值；免费节点的收购价全额记为溢价，留空即清除记录。"
      aside={
        <div className="text-[11px] text-[var(--text-tertiary)]">
          {clientsLoading ? "载入中" : `已设置 ${Object.keys(costPremiums).length} 个节点`}
        </div>
      }
    >
      <div className="flex flex-col gap-3">
        <label className="surface-inset flex items-center gap-2 px-3 py-2">
          <Search size={14} className="text-[var(--text-tertiary)]" />
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="搜索节点名称 / UUID / 分组 / 地区"
            aria-label="搜索节点"
            className="min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--text-tertiary)]"
          />
        </label>

        {clientsLoading && (
          <div className="flex min-h-[15vh] items-center justify-center">
            <Spinner size={24} />
          </div>
        )}

        {!clientsLoading && clients.length === 0 && (
          <div className="theme-manage-empty-state">
            <span>还没有任何节点。</span>
          </div>
        )}

        {!clientsLoading && clients.length > 0 && filteredClients.length === 0 && (
          <div className="surface-inset px-4 py-5 text-[13px] text-[var(--text-secondary)]">
            没有匹配的节点。
          </div>
        )}

        {!clientsLoading && filteredClients.length > 0 && (
          <PremiumList
            clients={filteredClients}
            costPremiums={costPremiums}
            detailByUuid={detailByUuid}
            rateLoading={rateLoading}
            acquiredAtMax={localDateInputMax()}
            onPatchPaid={onPatchPaid}
            onPatchAcquiredAt={onPatchAcquiredAt}
          />
        )}
      </div>
    </InstancePanel>
  );
}
