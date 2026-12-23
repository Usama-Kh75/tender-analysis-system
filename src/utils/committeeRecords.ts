// سجلات صغيرة للجنة، تسجيل وعرض فقط، لا تدخل حساباً ولا ترتيباً ولا توصية:
// (1) إيعاز التحقق من المرشحين الثلاثة الأوائل (ضوابط رقم (4) أحد عشر/4 و5): تاريخ اختياري وتذكير على الشاشة، لا يُطبع ولا يُصدَّر.
// (2) أوجه الخلاف في الرأي بين أعضاء اللجنة (أحد عشر/6): نص حر يُطبع في المحضر إن كُتب وحده.
import type { TenderProject } from '../types/tender';
import type { Recommendation } from './recommendation';
import { formatSheetDate } from './orderStatus';
import type { LegalKey } from './legalTexts';

/**
 * رئيس اللجنة وأعضاؤها للمناقصة الجديدة: من أحدث مناقصة فيها أسماء، عدا التجريبية (project-1) فأسماؤها وهمية.
 * اللجنة واحدة لكل نسخة من البرنامج، وكانت تُكتب من جديد في كل مناقصة
 */
export function inheritedCommittee(projects: TenderProject[]): Pick<TenderProject, 'committeeChairman' | 'committeeMembers'> | undefined {
  const named = projects
    .filter(p => p.id !== 'project-1' && (p.committeeChairman?.trim() || p.committeeMembers?.some(m => m.trim())))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0];
  return named && { committeeChairman: named.committeeChairman ?? '', committeeMembers: [...(named.committeeMembers ?? [])] };
}

export const CANDIDATES_CHECK_KEYS: LegalKey[] = ['ann4_11_4', 'ann4_11_5'];
export const DISSENT_KEY: LegalKey = 'ann4_11_6';

export const CANDIDATES_CHECK_REMINDER =
  'قبل التوصية بالإحالة: توجّه التعليمات اللجنة إلى الإيعاز لتشكيلات العقود بالتحقق من صحة بيانات المرشحين الثلاثة الأوائل وسلامة موقفهم من القائمة السوداء وقائمة الشركات المتلكئة';

const validDate = (v: unknown): v is string => typeof v === 'string' && formatSheetDate(v) !== '';

/** تاريخ الإيعاز المسجَّل، أو undefined */
export const candidatesCheckDateOf = (project: TenderProject): string | undefined =>
  validDate(project.candidatesCheckDate) ? project.candidatesCheckDate : undefined;

/** عند التحميل: تاريخ غير صحيح يُحذف، بلا تغيير updatedAt ولا قيد سجل */
export function sanitizeCandidatesCheckDate(project: TenderProject): TenderProject {
  if (project.candidatesCheckDate === undefined || validDate(project.candidatesCheckDate)) return project;
  const { candidatesCheckDate: _drop, ...rest } = project;
  void _drop;
  return rest as TenderProject;
}

/** النص بعد توحيد نهايات الأسطر وقص أطرافه؛ فارغ ← undefined */
export const cleanDissentNote = (v: unknown): string | undefined => {
  if (typeof v !== 'string') return undefined;
  const t = v.replace(/\r\n?/g, '\n').trim();
  return t === '' ? undefined : t;
};

/** عند التحميل: ما ليس نصاً أو يصير فارغاً بعد القص يُحذف، وإلا يبقى كما هو (بلا updatedAt ولا قيد سجل) */
export function sanitizeDissentNote(project: TenderProject): TenderProject {
  if (project.dissentNote === undefined) return project;
  const clean = cleanDissentNote(project.dissentNote);
  if (clean === project.dissentNote) return project;
  const { dissentNote: _drop, ...rest } = project;
  void _drop;
  return (clean === undefined ? rest : { ...rest, dissentNote: clean }) as TenderProject;
}

// (3) مسوغات اختيار غير الأوطأ (المادة (10)/أولاً/هـ): تُطبع في توصية المحضر.
/** عند التحميل: بنية صحيحة ونص غير فارغ لمجهز موجود، وإلا يُحذف بلا updatedAt ولا قيد سجل */
export function sanitizeAwardJustification(project: TenderProject): TenderProject {
  if (project.awardJustification === undefined) return project;
  const j = project.awardJustification as Partial<NonNullable<TenderProject['awardJustification']>> | null;
  if (j && typeof j.text === 'string' && j.text.trim()
    && Array.isArray(project.bidders) && project.bidders.some(b => b.id === j.bidderId)) return project;
  const { awardJustification: _drop, ...rest } = project;
  void _drop;
  return rest as TenderProject;
}

/** نص المبرر حين يكون الموصى به هو صاحبه وهو غير الأوطأ، وإلا undefined */
export function awardJustificationOf(project: TenderProject, rec: Recommendation): string | undefined {
  const j = project.awardJustification;
  return j && rec.chosenNotLowest && j.bidderId === rec.primary?.id ? cleanDissentNote(j.text) : undefined;
}

export interface DissentBlock {
  title: string;
  lines: string[];
  /** السند الذي يُطبع نصه الرسمي بعد الأسطر */
  legalKey: LegalKey;
}

/** كتلة «أوجه الخلاف في الرأي» في المحضر: null بغياب النص، فلا يتغير المحضر بحرف */
export function dissentBlock(project: TenderProject): DissentBlock | null {
  const note = cleanDissentNote(project.dissentNote);
  if (!note) return null;
  return { title: 'أوجه الخلاف في الرأي', lines: note.split('\n'), legalKey: DISSENT_KEY };
}
