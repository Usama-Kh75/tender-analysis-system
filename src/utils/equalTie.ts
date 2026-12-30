import type { Bidder, TenderProject } from '../types/tender';
import { buildRecommendation, equalPriceBids } from './recommendation';
import { initiativeState, isInitiativeSettled, preferenceRecordOf, type InitiativeState } from './preferenceBasis';

export interface EqualTie {
  bids: { bidder: Bidder; state: InitiativeState }[];
  /** لا يبقى عطاء متساوٍ ينتظر طلب مبادرته أو تسجيلها */
  settled: boolean;
}

/** عطاءات تساوت أسعارها لأصغر فئة نقدية قبل اختيار الفائز؛ المتقاربة غير المتساوية لا تدخل */
export function equalTie(project: TenderProject): EqualTie | null {
  const rec = buildRecommendation(project);
  if (rec.kind !== 'tie') return null;
  const equal = equalPriceBids(rec.closeBids);
  if (equal.length < 2) return null;
  const bids = equal.map(bidder => ({ bidder, state: initiativeState(preferenceRecordOf(project, bidder.id)) }));
  return { bids, settled: bids.every(b => isInitiativeSettled(b.state)) };
}
