import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { getNodes } from "@/services/api";
import {
  calculateCostSummary,
  calculateCostPremiumBasisAt,
  type CostSummaryDetail,
} from "@/features/billing/cost";
import { getExchangeRates } from "@/features/billing/exchangeRates";
import { HOUR_MS } from "@/utils/time";
import type { ResolvedThemeSettings } from "@/features/settings/themeSettings";
import { localDateInputMax } from "./model";
import type { PremiumBasisAt } from "./premiumEditing";

/** 收购溢价的参考数据：各节点当前剩余价值，以及指定收购日的剩余价值回算。 */
export function useCostPremiumBasis(
  { costRateApiUrl, costIgnoredNodes }: Pick<ResolvedThemeSettings, "costRateApiUrl" | "costIgnoredNodes">,
  now: number,
) {
  // 溢价表格里"当前剩余价值"仅供参考,用已保存的汇率源/忽略名单算(不用草稿里还没保存的
  // 编辑),口径与资产统计页完全一致(同一个 calculateCostSummary),但不叠加溢价本身。
  // 刻意用一次性 getNodes 查询而不是 useAllNodeMeta():后者会启动全局节点 store 的实时
  // 状态轮询(wsStore),设置页只需要静态 meta,不该为一列参考值挂一个常驻轮询。
  const { data: allMeta = [] } = useQuery({
    queryKey: ["theme-manage", "node-meta"],
    queryFn: ({ signal }) => getNodes({ signal }),
    staleTime: 60_000,
    retry: 1,
  });
  const premiumRateQuery = useQuery({
    queryKey: ["cost-rates", costRateApiUrl],
    queryFn: ({ signal }) => getExchangeRates(costRateApiUrl, { signal }),
    staleTime: HOUR_MS,
    enabled: allMeta.length > 0,
    retry: 1,
  });
  const premiumDetailByUuid = useMemo(() => {
    const map = new Map<string, CostSummaryDetail>();
    if (!premiumRateQuery.data) {
      return map;
    }
    const summary = calculateCostSummary(
      allMeta,
      costIgnoredNodes,
      premiumRateQuery.data.rates,
      undefined,
      now,
    );
    for (const detail of summary.details) {
      map.set(detail.uuid, detail);
    }
    return map;
  }, [allMeta, now, costIgnoredNodes, premiumRateQuery.data]);

  // 使用当前价格、周期、到期日和汇率回算指定收购日的剩余价值；结果只在用户编辑
  // 收购价/日期时用于固化溢价，不会因后续续费或汇率变化自动改写。
  const premiumBasisAt = useCallback<PremiumBasisAt>(
    (uuid, acquiredAt) => {
      if (!premiumRateQuery.data) {
        return null;
      }
      if (!acquiredAt || acquiredAt === localDateInputMax()) {
        const detail = premiumDetailByUuid.get(uuid);
        if (!detail) {
          return null;
        }
        if (detail.note === "免费") {
          return 0;
        }
        return detail.counted ? detail.remainingCny : null;
      }
      return calculateCostPremiumBasisAt(
        allMeta,
        costIgnoredNodes,
        premiumRateQuery.data.rates,
        uuid,
        acquiredAt,
        now,
      );
    },
    [
      allMeta,
      now,
      premiumDetailByUuid,
      costIgnoredNodes,
      premiumRateQuery.data,
    ],
  );

  return { premiumDetailByUuid, premiumRateLoading: premiumRateQuery.isLoading, premiumBasisAt };
}
