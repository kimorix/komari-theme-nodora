import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { calculateCostSummary } from "@/features/billing/cost";
import { getExchangeRates } from "@/features/billing/exchangeRates";
import { canViewCosts } from "@/features/settings/themeSettings";
import { useThemeSettings } from "@/features/settings/useThemeSettings";
import { useAuth } from "@/hooks/useAuth";
import type { NodeInfo } from "@/types/komari";
import { runWhenIdle } from "@/utils/idle";
import { HOUR_MS } from "@/utils/time";

interface HomeCostsOptions {
  nodes: NodeInfo[];
  now: number;
  sortByPrice: boolean;
  preloadAssets: () => void;
}

/** 首页的资产入口与「价格」排序键；费用不对当前访客公开时一概为空。 */
export function useHomeCosts({ nodes, now, sortByPrice, preloadAssets }: HomeCostsOptions) {
  const settings = useThemeSettings();
  const { costRateApiUrl, costIgnoredNodes, costPremiums } = settings;
  const { data: me } = useAuth();
  const costsVisible = settings.isReady && canViewCosts(settings, me?.logged_in === true);
  const hasNodes = nodes.length > 0;
  const showAssets = costsVisible && hasNodes && settings.showCostSummary;

  React.useEffect(
    () => (showAssets ? runWhenIdle(preloadAssets) : undefined),
    [preloadAssets, showAssets],
  );

  // 资产入口存在时预热汇率，供概览、价格排序和资产页复用。
  const { data: exchange } = useQuery({
    queryKey: ["cost-rates", costRateApiUrl],
    queryFn: ({ signal }) => getExchangeRates(costRateApiUrl, { signal }),
    staleTime: HOUR_MS,
    // 「价格」排序也要汇率换算月化价，即便没显示资产入口也得拉一次；空列表无需拉。
    enabled: costsVisible && hasNodes && (showAssets || sortByPrice),
    retry: 1,
  });
  const summary = React.useMemo(
    () =>
      costsVisible && exchange
        ? calculateCostSummary(nodes, costIgnoredNodes, exchange.rates, costPremiums, now)
        : null,
    [costIgnoredNodes, costPremiums, costsVisible, exchange, nodes, now],
  );
  // 月化价格（CNY）；免费/忽略/汇率缺失的节点为 null，排到默认序之后。
  const priceByUuid = React.useMemo(
    () =>
      new Map(
        summary?.details.map((detail) => [
          detail.uuid,
          detail.counted ? detail.monthlyCny : null,
        ]),
      ),
    [summary],
  );
  return { costsVisible, showAssets, remainingCny: summary?.remainingCny ?? null, priceByUuid };
}
