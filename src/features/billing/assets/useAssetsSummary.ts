import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { buildShareSlices } from "@/features/billing/assetShare";
import { calculateCostSummary } from "@/features/billing/cost";
import { getExchangeRates } from "@/features/billing/exchangeRates";
import { useVisibleNodes } from "@/features/nodes/hooks/useVisibleNodes";
import { getRenewalReminders } from "@/features/reminders/renewalModel";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useHourlyClock } from "@/hooks/useClock";
import { HOUR_MS } from "@/utils/time";
import { buildExchangeRateRows, renewalNoteOf, type AssetsSummary } from "./assetsModel";

function sharesOf(summary: AssetsSummary | null) {
  const slices = buildShareSlices(
    (summary?.details ?? [])
      .filter((detail) => detail.counted)
      .map(({ uuid, name, remainingCny }) => ({ uuid, name, value: remainingCny })),
  );
  const sliceKeyByUuid = new Map(
    slices.flatMap((slice) => slice.uuids.map((uuid) => [uuid, slice.key] as const)),
  );
  return { slices, sliceKeyByUuid };
}

/** 资产页的数据：汇率查询、费用汇总、剩余价值占比与临期节点。只在允许查看费用时挂载。 */
export function useAssetsSummary() {
  const now = useHourlyClock();
  const nodes = useVisibleNodes();
  const { costRateApiUrl, costIgnoredNodes, costPremiums } = useThemeSettings();
  const forceRateRefresh = React.useRef(false);
  const rateQuery = useQuery({
    queryKey: ["cost-rates", costRateApiUrl],
    queryFn: ({ signal }) => {
      const ignoreCache = forceRateRefresh.current;
      forceRateRefresh.current = false;
      return getExchangeRates(costRateApiUrl, { signal, ignoreCache });
    },
    staleTime: HOUR_MS,
    enabled: nodes.length > 0,
    retry: 1,
  });
  const rates = rateQuery.data?.rates;

  // 资产详情页是风险核对入口：这里始终按真实到期数据展示，不读取首页的关闭/稍后偏好。
  const renewalByUuid = React.useMemo(
    () =>
      new Map(
        getRenewalReminders(nodes, now).map(
          (item) => [item.uuid, renewalNoteOf(item.daysRemaining)] as const,
        ),
      ),
    [nodes, now],
  );
  const summary = React.useMemo(
    () => (rates ? calculateCostSummary(nodes, costIgnoredNodes, rates, costPremiums, now) : null),
    [costIgnoredNodes, costPremiums, nodes, now, rates],
  );
  const shares = React.useMemo(() => sharesOf(summary), [summary]);
  const rateRows = React.useMemo(() => buildExchangeRateRows(rates), [rates]);

  return {
    hasNodes: nodes.length > 0,
    summary,
    ...shares,
    renewalByUuid,
    rateRows,
    rateFailed: rateQuery.isError,
    refreshing: rateQuery.isFetching,
    refresh: () => {
      forceRateRefresh.current = true;
      void rateQuery.refetch();
    },
  };
}
