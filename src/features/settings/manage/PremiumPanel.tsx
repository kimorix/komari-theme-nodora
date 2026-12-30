import * as React from "react";
import type { ComponentProps } from "react";
import { InstancePanel } from "@/components/layout/InstancePanel";
import { Spinner } from "@/components/feedback/Spinner";
import { localDateInputMax, filterClients } from "./model";
import { NodeListSearch, SEARCH_MIN_NODES } from "./NodeListSearch";
import { PremiumList } from "./PremiumList";

type PremiumListProps = ComponentProps<typeof PremiumList>;

interface PremiumPanelProps
  extends Pick<
    PremiumListProps,
    "clients" | "costPremiums" | "detailByUuid" | "rateLoading" | "onPatchPaid" | "onPatchAcquiredAt"
  > {
  clientsLoading: boolean;
}

/** 溢价：按收购价与收购日固化每台的溢价。 */
export function PremiumPanel({
  clients,
  clientsLoading,
  costPremiums,
  detailByUuid,
  rateLoading,
  onPatchPaid,
  onPatchAcquiredAt,
}: PremiumPanelProps) {
  const [search, setSearch] = React.useState("");
  const filteredClients = React.useMemo(() => filterClients(clients, search), [clients, search]);

  return (
    <InstancePanel
      title="收购溢价"
      description="二手收来的机器填上实际付的人民币，溢价会自动算好。清空收购价即删除记录。"
      aside={
        <div className="text-caption text-tertiary">
          {clientsLoading ? "载入中" : `已设置 ${Object.keys(costPremiums).length} 个节点`}
        </div>
      }
    >
      <div className="ns">
        {clients.length >= SEARCH_MIN_NODES && (
          <NodeListSearch value={search} onChange={setSearch} label="搜索节点" />
        )}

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
          <p className="ns-empty">没有匹配的节点。</p>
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

        <details className="ns-help">
          <summary>溢价怎么算</summary>
          <ul>
            <li>溢价 = 收购价 − 收购当天的剩余价值，可正可负；免费节点的收购价全部算溢价。</li>
            <li>剩余价值按当前价格、周期、到期日和汇率折算到收购日。</li>
            <li>算好后就固定下来，之后续费或汇率变化都不影响；改收购日期会重新算。</li>
            <li>收购日期还用来按月分摊溢价。</li>
          </ul>
        </details>
      </div>
    </InstancePanel>
  );
}
