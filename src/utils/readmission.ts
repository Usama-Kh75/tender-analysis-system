import type { Bidder, Readmission, TenderProject } from '../types/tender';
import { formatSheetDate } from './orderStatus';

/**
 * سند إلغاء استبعاد سُجّل خطأً (كتاب وسبب): سجل وعرض على الشاشة فقط، لا يُطبع ولا يدخل حساباً. ليس «إعادة قبول»
 * بعد إنضاج: العرض غير المطابق فنياً لا يصير مطابقاً في الإعلان نفسه، وغير الواضح يُطلب توضيحه قبل الحكم
 */
export type ReadmissionInput = Pick<Readmission, 'letterNo' | 'letterDate' | 'note'>;

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim()) ? v.trim() : undefined;

/** السجل يبقى ولو بلا سند (وقت التسجيل وحده) ليظهر «تعديل» فيُضاف السند لاحقاً؛ undefined لما ليس سجلاً */
export function cleanReadmission(raw: unknown): Readmission | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Readmission;
  const letterNo = text(r.letterNo);
  const letterDate = formatSheetDate(r.letterDate) !== '' ? r.letterDate : undefined;
  const note = text(r.note);
  const recordedAt = typeof r.recordedAt === 'string' ? r.recordedAt : '';
  if (!letterNo && !letterDate && !note && !recordedAt) return undefined;
  return {
    ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}), ...(note ? { note } : {}),
    recordedAt
  };
}

/** تُقارَن الحقول لا السطر المعروض: حقلان مختلفان قد يعطيان النص نفسه */
export const sameReadmissionBasis = (a?: Readmission, b?: Readmission): boolean =>
  a?.letterNo === b?.letterNo && a?.letterDate === b?.letterDate && a?.note === b?.note;

export function readmissionLine(r: Readmission): string {
  const date = formatSheetDate(r.letterDate);
  const letter = [r.letterNo && `كتاب (${r.letterNo})`, date && `بتاريخ ${date}`].filter(Boolean).join(' ');
  return [letter, r.note].filter(Boolean).join(' — ') || 'بلا سند مسجَّل';
}

/** الاستبعاد الفني يلزم لإلغائه سبب مكتوب */
export const needsReadmissionNote = (bidder: Pick<Bidder, 'exclusionReasons'>): boolean =>
  (bidder.exclusionReasons ?? []).some(x => x.ground === 'technical');

/** تنظيف عند التحميل: بلا تغيير updatedAt ولا قيد */
export function sanitizeReadmission(project: TenderProject): TenderProject {
  if (!Array.isArray(project.bidders)) return project;
  const bad = (raw: unknown) => raw !== undefined && JSON.stringify(cleanReadmission(raw)) !== JSON.stringify(raw);
  if (!project.bidders.some(b => b && bad(b.readmission))) return project;
  return {
    ...project,
    bidders: project.bidders.map(b => {
      if (!b || !bad(b.readmission)) return b;
      const { readmission, ...rest } = b;
      const clean = cleanReadmission(readmission);
      return clean ? { ...rest, readmission: clean } : rest;
    })
  };
}
