import { ADOPTION_ACTIONS } from './bidderAuditEngine';

// تصنيف مدخلات سجل التتبع لعرض «التصحيحات» وحدها (عرض فقط). تصحيح اللجنة قرار حسابي على عطاء المجهز،
// وتصحيح القراءة إصلاح لما أخطأ النظام في قراءته من الورقة: يُعرضان منفصلين فلا يُحسب الثاني خطأ مجهز
export type CorrectionKind = 'committee' | 'reading';

const COMMITTEE_ACTIONS = new Set<string>([
  ...Object.values(ADOPTION_ACTIONS),
  'إلغاء تصحيح اللجنة لتصحيح قراءة',
  'إلغاء تصحيح اللجنة',
  'تأشير توقيع المجهز إزاء التصحيح',
  'إزالة تأشير توقيع المجهز'
]);
const READING_ACTIONS = new Set<string>(['تصحيح قراءة', 'مطابقة قراءة بالورقة']);

export const correctionKind = (action: string): CorrectionKind | null =>
  COMMITTEE_ACTIONS.has(action) ? 'committee' : READING_ACTIONS.has(action) ? 'reading' : null;
