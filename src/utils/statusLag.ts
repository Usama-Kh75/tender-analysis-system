// تنبيه تأخر الموقف المسجَّل عن عمل اللجنة في النظام (عرض فقط: لا يكتب موقفاً ولا يغيّر تاريخاً ولا سجلاً)
import type { TenderProject, StatusStage } from '../types/tender';
import { buildRecommendation } from './recommendation';
import { liveLogs, RECEIVE_REDUCED_ACTION } from './bidderAuditEngine';

export interface StatusLag {
  kind: 'award' | 'preference' | 'recommendation';
  text: string;
}

/** مواقف تسبق الترسية: إن بقي أحدها بعد اختيار اللجنة فالموقف متأخر */
export const PRE_AWARD_STAGES: StatusStage[] = ['analysis', 'awaitingBidders', 'readvertise'];

/** مواقف تخص توصية مرفوعة: تغيّرها بعد عرض مخفّض يجعل الموقف متأخراً */
const SUBMITTED_STAGES: StatusStage[] = ['reviewCommittee', 'reviewApproved', 'referralPending', 'referred', 'sentToContracts'];

export function isPreAwardStatus(project: TenderProject): boolean {
  const last = project.statusLog?.at(-1);
  return !last || PRE_AWARD_STAGES.includes(last.stage);
}

const stamp = (iso?: string) => (iso ? Date.parse(iso) : NaN);

function newestLog(project: TenderProject, test: (action: string, details: string) => boolean): number {
  let best = NaN;
  for (const l of liveLogs(project.auditLogs ?? [])) {
    if (!test(l.action, l.details ?? '')) continue;
    const t = stamp(l.timestamp);
    if (!Number.isNaN(t) && (Number.isNaN(best) || t > best)) best = t;
  }
  return best;
}

const isChoice = (action: string, details: string): boolean =>
  action === 'تحديث حالة العطاء' && (details.includes('إلى (recommended)') || details.includes('إلى (awarded)'));

export function statusLag(project: TenderProject): StatusLag | null {
  const last = project.statusLog?.at(-1);
  const lastAt = stamp(last?.recordedAt);

  const rec = buildRecommendation(project);
  if (rec.kind === 'award' && rec.chosenByCommittee && rec.primary && isPreAwardStatus(project)) {
    const choiceAt = newestLog(project, isChoice);
    if (!last || Number.isNaN(choiceAt) || Number.isNaN(lastAt) || choiceAt > lastAt) {
      const name = rec.primary.name;
      return {
        kind: 'award',
        text: last
          ? `اختارت اللجنة في النظام الترسية على «${name}» بعد تسجيل هذا الموقف: حدّث الموقف إن تغيّر`
          : `اختارت اللجنة في النظام الترسية على «${name}» ولم يُسجَّل موقف للطلبية`
      };
    }
  }

  // الشرط على الاستلام يمنع تنبيهاً كاذباً في طلبيات قديمة سُجّل موقفها قبل اختيارها في النظام
  if (rec.kind === 'award' && rec.chosenByCommittee && last && SUBMITTED_STAGES.includes(last.stage) && !Number.isNaN(lastAt)) {
    const receiveAt = newestLog(project, a => a === RECEIVE_REDUCED_ACTION);
    if (receiveAt > lastAt && newestLog(project, isChoice) > receiveAt) {
      return { kind: 'recommendation', text: 'تغيّرت التوصية بعد تسجيل هذا الموقف: حدّث الموقف' };
    }
  }

  if (last?.stage === 'awaitingBidders' && !Number.isNaN(lastAt)) {
    const prefAt = newestLog(project, a => a === 'تسجيل أساس المفاضلة');
    if (!Number.isNaN(prefAt) && prefAt > lastAt) {
      return { kind: 'preference', text: 'سجّلت اللجنة في النظام أساس المفاضلة (المبادرات) بعد تسجيل هذا الموقف: حدّث الموقف إن تغيّر' };
    }
  }
  return null;
}
