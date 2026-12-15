import type { StatusStage, TenderProject } from '../types/tender';
import { currentStatus } from './orderStatus';
import { singleBidFirstAnnouncement, withoutAnalysis } from './tenderDetails';
import { localDate } from './localDate';
import { buildRecommendation } from './recommendation';

// اسم العطاء الذي اختارته اللجنة للترسية؛ null قبل الاختيار أو في التعادل والإحالة وإعادة الإعلان.
// مساعدة إدخال فقط: لا تكتب موقفاً ولا تدخل في أي حساب
export function chosenWinnerName(project: TenderProject): string | null {
  const rec = buildRecommendation(project);
  if (rec.kind !== 'award' || !rec.chosenByCommittee) return null;
  const name = rec.primary?.name?.trim();
  return name ? name : null;
}

// مراحل يُملأ تفصيلها باسم الفائز إن كان فارغاً
export const WINNER_DETAIL_STAGES = ['referralPending', 'referred'] as const;

export interface StatusFormPreset {
  seq: number;
  stage: StatusStage;
  customText: string;
  memoDate: string;
  note?: string;
}

/**
 * مناقصة لم ترد عطاءات: يُفتح نموذج الموقف مملوءاً مسبقاً بـ«إعادة إعلان» وملاحظة «لم ترد عروض» وتاريخ اليوم
 * (كما تسجّله اللجنة)، ما لم يكن آخر موقف «إعادة إعلان» أصلاً. مساعدة إدخال: لا يُحفظ شيء قبل «إضافة الموقف»
 */
export function noBidsStatusPreset(project: TenderProject, today: string = localDate()): StatusFormPreset | undefined {
  if (!withoutAnalysis(project) || currentStatus(project)?.stage === 'readvertise') return undefined;
  return { seq: 1, stage: 'readvertise', customText: '', memoDate: today, note: readvertiseNote(project) };
}

/** ملاحظة الموقف «إعادة إعلان» لمناقصة بلا تحليل: لورود عرض وحيد، أو لعدم ورود عروض */
export const readvertiseNote = (project: TenderProject): string => singleBidFirstAnnouncement(project) ? 'لورود عرض وحيد' : 'لم ترد عروض';
