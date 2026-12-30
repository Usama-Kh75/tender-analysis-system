// حسم الإحالة (قرار أسامة 2026-12-30): هل حُسمت، وإلا فما السبب. مشتق من سجل المواقف، ولا يُخزَّن ولا يدخل في أي حساب
import type { StatusEntry, StatusOrder, TenderProject } from '../types/tender';
import { BRANCH_LABELS, reviewCommitteeName, STAGE_LABELS, statusLine } from './orderStatus';
import { approvalSuperseded, logReviewDecided } from './tenderPath';
import { buildRecommendation } from './recommendation';

export type ReferralSettlement = { settled: true } | {
  settled: false;
  reason: string;
  /** السبب بلا تفصيله المكتوب، حين لا يُفهم من نص «الإجراء» نفسه فيُكتب في عمود الكشف */
  cellReason?: string;
};

/** سبب عدم الحسم من آخر موقف بلا تفصيله المكتوب؛ وnull لما لا يُعرض فيه شيء */
function baseReason(s: StatusEntry, entityName?: string): string | null {
  switch (s.stage) {
    case 'analysis':
    case 'awaitingBidders':
      return statusLine({ ...s, customText: undefined }, entityName);
    case 'audit':
    case 'returnedFromAudit':
      return STAGE_LABELS[s.stage];
    case 'reviewCommittee':
      if (s.branch === 'negotiation') return BRANCH_LABELS.negotiation;
      return s.committee === 'central' ? 'بانتظار قرار اللجنة المركزية، لتجاوز صلاحية لجنة التشكيل' : `بانتظار قرار ${reviewCommitteeName(s.committee, entityName)}`;
    case 'returnedFromReview':
      return s.branch ? BRANCH_LABELS[s.branch] : statusLine({ ...s, customText: undefined }, entityName);
    case 'referralPending':
      return `لم يُسجَّل قرار ${reviewCommitteeName(s.committee, entityName)}`;
    case 'reviewApproved':
      return 'تمت المصادقة على التوصية ولم تتم الإحالة';
    default:
      // «إعادة إعلان» و«إجراء آخر» (ومنه الملغاة) والمرحلة المجهولة
      return null;
  }
}

/** للمناقصة وللطلبية بلا تحليل (حكمها على سجلها وحده) */
export function referralSettlement(item: TenderProject | StatusOrder): ReferralSettlement | null {
  const log = item.statusLog ?? [];
  const s = log.at(-1);
  if (!s) return null;
  if (s.stage === 'referred' || s.stage === 'sentToContracts') return { settled: true };
  const project = 'bidders' in item ? item : undefined;
  let reason = baseReason(s, project?.entityName);
  if (reason === null) return null;
  let unwritten = s.stage === 'referralPending';
  if (logReviewDecided(log)) {
    if (project && approvalSuperseded(project)) {
      reason = 'تغيّرت التوصية بعد المصادقة';
      unwritten = true;
    } else {
      const rec = project ? buildRecommendation(project) : undefined;
      if (!rec || (rec.kind === 'award' && rec.chosenByCommittee)) return { settled: true };
      reason = 'تمت المصادقة على التوصية ولم تتم الإحالة';
      unwritten = true;
    }
  }
  const detail = s.customText?.trim().replace(/\s*\n\s*/g, ' — ');
  return { settled: false, reason: detail ? `${reason} — ${detail}` : reason, ...(unwritten ? { cellReason: reason } : {}) };
}

/** خلية عمود «حسم الإحالة» في الكشف */
export function settlementCell(v: ReferralSettlement | null): { settlement: string; settlementHasReason: boolean } {
  if (!v) return { settlement: '', settlementHasReason: false };
  if (v.settled) return { settlement: 'حُسمت', settlementHasReason: false };
  return { settlement: v.cellReason ? `لم تُحسم: ${v.cellReason}` : 'لم تُحسم', settlementHasReason: !!v.cellReason };
}
