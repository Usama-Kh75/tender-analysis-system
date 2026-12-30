// قفل المراحل: لا يُنتقل إلى تبويب ما لم تكتمل متطلبات ما قبله (أسامة 2026-12-30). كله مستنتج ولا يُخزَّن.
import type { TenderProject } from '../types/tender';
import { itemsWithErrorsText } from './arabicCount';
import { equalTie } from './equalTie';
import { isPlaceholderBidder } from './placeholderBidder';
import { hasBidAmounts } from './recommendation';
import { withoutAnalysis } from './tenderDetails';
import { bidderAuditState, reportLeftCommittee, stageStates, tenderPath, type NextStepAction, type StageId } from './tenderPath';

export interface StageGap { text: string; action?: NextStepAction }
export interface StageGate { open: boolean; gaps: StageGap[] }

const OPEN: StageGate = { open: true, gaps: [] };
const PREVIOUS: Record<StageId, StageId> = { bids: 'bids', study: 'bids', report: 'study' };
const AWARD_GAP = 'اختيار العطاء الفائز بزر «اختيار للترسية»';
const TO_STUDY: NextStepAction = { label: 'الانتقال إلى الدراسة والتوصية', target: 'study' };

/** مجهز واحد أُدخل وحده لاستخراج الأسعار الموزونة: تصديره من «المحضر» ولا ترسية تُنتظر */
const weightedPricesOnly = (p: TenderProject): boolean =>
  p.bidders.length === 1 && !isPlaceholderBidder(p, p.bidders[0]) && p.receivedBidsCount == null;

/** نواقص «العطاءات والتدقيق» كلها */
function bidsGaps(p: TenderProject): StageGap[] {
  const path = tenderPath(p);
  const gaps: StageGap[] = [];
  if (!path.hasEstimate) {
    gaps.push({ text: 'استيراد كشف الكلف التخمينية', action: { label: 'استيراد كشف الكلف التخمينية', target: 'importEstimate' } });
  }
  // بعد اختيار الترسية لا يمنع مجهز بلا مبالغ اكتمال المرحلة (stageStates)
  if (!path.award) {
    for (const b of p.bidders.filter(b => !hasBidAmounts(b) && b.status !== 'disqualified')) {
      // الحامل لا زر استبعاد له
      const excludeHint = isPlaceholderBidder(p, b) ? '' : '، أو استبعاده إن استُبعد قبل التحليل التجاري';
      gaps.push({ text: `إدخال عطاء «${b.name}»${excludeHint}`, action: { label: 'إدخال العطاء', target: 'bids', bidderId: b.id } });
    }
  }
  for (const b of p.bidders.filter(b => b.status !== 'disqualified')) {
    const state = bidderAuditState(b);
    if (state.kind !== 'pending') continue;
    gaps.push({ text: `عطاء «${b.name}»: ${itemsWithErrorsText(state.count)} لم تُعالج`, action: { label: 'فتح التدقيق', target: 'audit', bidderId: b.id } });
  }
  return gaps;
}

export function stageGate(p: TenderProject, tab: StageId): StageGate {
  if (tab === 'bids' || withoutAnalysis(p)) return OPEN;
  const states = stageStates(p);
  // محضر خرج من اللجنة: لا تُقفل المناقصة المكتملة ولو عادت علامة على فقرة فيها. لا يُشترط قرار المصادقة
  // (فلا تُقفل طلبية قديمة آخر موقفها التدقيق)، وبالإعادة إلى اللجنة يسقط الاستثناء
  const path = tenderPath(p);
  if ((path.award !== null || path.noWinner !== null) && reportLeftCommittee(p)) return OPEN;
  if (tab === 'study') return states.bids === 'done' ? OPEN : { open: false, gaps: bidsGaps(p) };
  if (states.bids === 'done') {
    if (states.study === 'done' || weightedPricesOnly(p)) return OPEN;
    const gaps: StageGap[] = [];
    const tie = equalTie(p);
    if (tie && !tie.settled) gaps.push({ text: 'تسجيل المبادرات للعطاءات المتساوية', action: TO_STUDY });
    gaps.push({ text: AWARD_GAP, action: TO_STUDY });
    return { open: false, gaps };
  }
  const gaps = bidsGaps(p);
  if (states.study !== 'done' && !weightedPricesOnly(p)) gaps.push({ text: `ثم ${AWARD_GAP} بعد اكتمال «العطاءات والتدقيق»` });
  return { open: false, gaps };
}

/** التبويب نفسه إن كان مفتوحاً، وإلا أقرب مرحلة سابقة مفتوحة */
export function openStage(p: TenderProject, tab: StageId): StageId {
  let id = tab;
  while (!stageGate(p, id).open) id = PREVIOUS[id];
  return id;
}
