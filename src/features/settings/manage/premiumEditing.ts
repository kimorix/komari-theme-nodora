import { calculateCostPremiumAmount, type CostPremiumEntry } from "@/features/billing/cost";
import { buildPremiumEntry, localDateInputMax } from "./model";

export type CostPremiums = Record<string, CostPremiumEntry>;

/** 某节点在某天的剩余价值；汇率或节点数据没到位时为 null。 */
export type PremiumBasisAt = (uuid: string, acquiredAt?: string) => number | null;

function storedBasis(entry: CostPremiumEntry | undefined): number | null {
  if (entry?.paidCny == null) {
    return null;
  }
  const basis = entry.paidCny - entry.amount;
  return Number.isFinite(basis) ? basis : null;
}

/** 改收购价。清空即删条目；溢价按收购日的剩余价值算出并固化，不随后续续费、汇率漂移。 */
export function editPremiumPaid(
  premiums: CostPremiums,
  uuid: string,
  rawValue: string,
  premiumBasisAt: PremiumBasisAt,
): CostPremiums {
  const current = premiums[uuid];
  if (rawValue.trim() === "") {
    if (!current) {
      return premiums;
    }
    const next = { ...premiums };
    delete next[uuid];
    return next;
  }
  const paid = Number(rawValue);
  if (!Number.isFinite(paid) || paid < 0 || (current && Object.is(current.paidCny, paid))) {
    return premiums;
  }
  const acquiredAt = current?.acquiredAt ?? localDateInputMax();
  const basis = storedBasis(current) ?? premiumBasisAt(uuid, acquiredAt);
  if (basis == null) {
    return premiums;
  }
  const amount = calculateCostPremiumAmount(paid, basis, current);
  return { ...premiums, [uuid]: buildPremiumEntry(amount, paid, acquiredAt) };
}

/** 改收购日期：重新回算该日剩余价值并固化新溢价，保存后保持固定。 */
export function editPremiumAcquiredAt(
  premiums: CostPremiums,
  uuid: string,
  rawValue: string,
  premiumBasisAt: PremiumBasisAt,
): CostPremiums {
  const current = premiums[uuid];
  const acquiredAt = rawValue.trim() || undefined;
  if (!current || current.acquiredAt === acquiredAt) {
    return premiums;
  }
  let amount = current.amount;
  if (acquiredAt && current.paidCny != null) {
    const basis = premiumBasisAt(uuid, acquiredAt);
    if (basis == null) {
      return premiums;
    }
    amount = calculateCostPremiumAmount(current.paidCny, basis);
  }
  return { ...premiums, [uuid]: buildPremiumEntry(amount, current.paidCny, acquiredAt) };
}
