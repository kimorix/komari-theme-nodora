import * as React from "react";
import {
  RISK_KINDS,
  loadRiskLists,
  lookupSegmentRisks,
  riskListsAvailable,
  type RiskKind,
  type RiskLists,
} from "./riskLists";

const NO_LISTS: RiskLists = { tor: null, malicious: null, attacker: null, reported: null };
const NOT_READY: Record<RiskKind, boolean> = {
  tor: false,
  malicious: false,
  attacker: false,
  reported: false,
};

/**
 * 四张风险名单：各自独立加载、每完成一张就更新一次，不等最慢的表全到才渲染。
 * enabled 为 false 时不拉（名单同样来自第三方）；卸载时取消在途下载。
 */
export function useSegmentRisks(addresses: string[], enabled: boolean) {
  const [lists, setLists] = React.useState<RiskLists | null>(null);
  /** 该维度是否有结论（成功或失败都算）；没有时详情显示“加载中…”而不是“未知”。 */
  const [ready, setReady] = React.useState(NOT_READY);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    if (!enabled) {
      return;
    }
    const controller = new AbortController();
    setReady(NOT_READY);
    void loadRiskLists(controller.signal, (kind, data) => {
      setReady((prev) => ({ ...prev, [kind]: true }));
      setLists((prev) => ({ ...(prev ?? NO_LISTS), [kind]: data }));
    });
    return () => controller.abort();
  }, [enabled, attempt]);

  const flags = React.useMemo(
    () => (lists ? lookupSegmentRisks(addresses, lists) : null),
    [addresses, lists],
  );
  const available = React.useMemo(() => riskListsAvailable(lists), [lists]);
  /** 失败的维度重新拉取；成功的走内存缓存，不重拉。 */
  const reload = React.useCallback(() => setAttempt((value) => value + 1), []);

  const settled = RISK_KINDS.every((kind) => ready[kind]);
  return {
    flags,
    ready,
    available,
    failedKinds: settled ? RISK_KINDS.filter((kind) => !available[kind]) : [],
    reload,
  };
}
