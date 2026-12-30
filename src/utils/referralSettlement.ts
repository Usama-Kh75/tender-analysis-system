// حسم الإحالة (قرار أسامة 2026-12-30): هل حُسمت، وإلا فما السبب. مشتق من سجل المواقف، ولا يُخزَّن ولا يدخل في أي حساب
import type { StatusEntry, StatusOrder, TenderProject } from '../types/tender';
import { BRANCH_LABELS, reviewCommitteeName, STAGE_LABELS, statusLine } from './orderStatus';
import { approvalSuperseded, logReviewDecided } from './tenderPath';
import { buildRecommendation } from './recommendation';

export type ReferralSettlement = { settled: true } | { settled: false; reason: string };

/** سبب عدم الحسم من آخر موقف بلا تفصيله المكتوب؛ وnull لما لا يُعرض فيه شيء */
function baseReason(s: StatusEntry): string | null {
  switch (s.stage) {
    case 'analysis':
    case 'awaitingBidders':
      return statusLine({ ...s, customText: undefined });
    case 'audit':
    case 'returnedFromAudit':
      return STAGE_LABELS[s.stage];
    case 'reviewCommittee':
      return s.branch === 'negotiation' ? BRANCH_LABELS.negotiation : `بانتظار قرار ${reviewCommitteeName(s.committee)}`;
    case 'returnedFromReview':
      return s.branch ? BRANCH_LABELS[s.branch] : statusLine({ ...s, customText: undefined });
    case 'referralPending':
      return 'لم يُسجَّل قرار لجنة المراجعة';
    case 'reviewApproved':
      return 'صادقت اللجنة على التوصية ولم تتم الإحالة';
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
  let reason = baseReason(s);
  if (reason === null) return null;
  const project = 'bidders' in item ? item : undefined;
  if (logReviewDecided(log)) {
    if (project && approvalSuperseded(project)) {
      reason = 'تغيّرت التوصية بعد المصادقة';
    } else {
      const rec = project ? buildRecommendation(project) : undefined;
      if (!rec || (rec.kind === 'award' && rec.chosenByCommittee)) return { settled: true };
      reason = 'صادقت اللجنة على التوصية ولم تتم الإحالة';
    }
  }
  const detail = s.customText?.trim().replace(/\s*\n\s*/g, ' — ');
  return { settled: false, reason: detail ? `${reason} — ${detail}` : reason };
}

export const settlementLabel = (v: ReferralSettlement | null): string => (v ? (v.settled ? 'حُسمت' : 'لم تُحسم') : '');
