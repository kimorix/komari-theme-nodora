import * as React from "react";
import { Flag } from "@/components/ui/Flag";
import type { AdminClient } from "@/types/komari";
import {
  calculateCostSummary,
  formatCnyMoney,
  formatSignedCny,
} from "@/features/billing/cost";
import type {
  ThemeDraft,
} from "./model";

type PremiumDetail = ReturnType<typeof calculateCostSummary>["details"][number];

function remainingValueLabel(detail: PremiumDetail | undefined): string {
  if (!detail) {
    return "--";
  }
  return detail.counted ? formatCnyMoney(detail.remainingCny) : detail.note || "--";
}

/** 多付为红、捡漏为绿。 */
function premiumTone(amount: number): "over" | "under" | undefined {
  if (amount === 0) {
    return undefined;
  }
  return amount > 0 ? "over" : "under";
}

// 溢价录入列表。memo:编辑其他设置的击键不重渲整表——引用变化只来自
// costPremiums 切片、搜索结果与汇率加载态。
export const PremiumList = React.memo(function PremiumList({
  clients,
  costPremiums,
  detailByUuid,
  rateLoading,
  acquiredAtMax,
  onPatchPaid,
  onPatchAcquiredAt,
}: {
  clients: AdminClient[];
  costPremiums: ThemeDraft["costPremiums"];
  detailByUuid: Map<string, PremiumDetail>;
  rateLoading: boolean;
  acquiredAtMax: string;
  onPatchPaid: (uuid: string, rawValue: string) => void;
  onPatchAcquiredAt: (uuid: string, rawValue: string) => void;
}) {
  return (
    <ul className="ns-list" aria-label="服务器收购价">
      {clients.map((client) => {
        const entry = costPremiums[client.uuid];
        const detail = detailByUuid.get(client.uuid);
        const canCompute = detail != null && (detail.counted || detail.note === "免费");
        const blockedHint = canCompute ? undefined : "该节点已忽略或汇率缺失，无法折算剩余价值";
        return (
          <li key={client.uuid} className="ns-row is-stacked">
            <Flag region={client.region ?? ""} size={18} />
            <div className="ns-name">
              <strong title={client.name}>{client.name}</strong>
              <span title="按账单周期折算的当前剩余价值，不含溢价">
                剩余价值 {rateLoading ? "计算中" : remainingValueLabel(detail)}
                {entry && (
                  <>
                    {" · "}
                    <em
                      data-tone={premiumTone(entry.amount)}
                      title={
                        entry.paidCny != null
                          ? "溢价 = 收购价 − 收购日剩余价值；该折算基准已经固化"
                          : "旧格式：直接记录的溢价，填写收购价后自动升级"
                      }
                    >
                      溢价 {formatSignedCny(entry.amount)}
                    </em>
                  </>
                )}
              </span>
            </div>
            <div className="ns-fields" title={blockedHint}>
              <label className="ns-paid">
                <span aria-hidden>¥</span>
                <input
                  type="number"
                  inputMode="decimal"
                  step="any"
                  min="0"
                  value={entry?.paidCny ?? ""}
                  onChange={(event) => {
                    // 键入 `-`/`e` 等非法中间态时 value 为空串,不能误当"留空即清除"删掉记录。
                    if (event.target.validity.badInput) {
                      return;
                    }
                    onPatchPaid(client.uuid, event.target.value);
                  }}
                  placeholder={canCompute ? "收购价" : "无法折算"}
                  disabled={!canCompute}
                  aria-label={`${client.name} 的收购价`}
                />
              </label>
              <span
                className="ns-date"
                data-empty={!entry?.acquiredAt}
                data-hint={entry ? "选收购日期" : "先填收购价"}
              >
                <input
                  type="date"
                  max={acquiredAtMax}
                  value={entry?.acquiredAt ?? ""}
                  onChange={(event) => onPatchAcquiredAt(client.uuid, event.target.value)}
                  // 与收购价同门槛:汇率/基准未就绪时 patchPremiumAcquiredAt 无法回算,
                  // 放开输入只会被静默丢弃(受控值弹回旧日期)。
                  disabled={!entry || !canCompute}
                  aria-label={`${client.name} 的收购日期`}
                />
              </span>
            </div>
          </li>
        );
      })}
    </ul>
  );
});
