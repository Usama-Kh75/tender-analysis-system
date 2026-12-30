import type { Readmission, TenderProject } from '../types/tender';
import { formatSheetDate } from './orderStatus';

/** سند إعادة قبول عطاء كان مستبعداً (كتاب الجهة الفنية وسببه): سجل وعرض على الشاشة فقط، لا يُطبع ولا يدخل حساباً */
export type ReadmissionInput = Pick<Readmission, 'letterNo' | 'letterDate' | 'note'>;

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim()) ? v.trim() : undefined;

/** undefined إن لم يبق فيه شيء يُذكر */
export function cleanReadmission(raw: unknown): Readmission | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Readmission;
  const letterNo = text(r.letterNo);
  const letterDate = formatSheetDate(r.letterDate) !== '' ? r.letterDate : undefined;
  const note = text(r.note);
  if (!letterNo && !letterDate && !note) return undefined;
  return {
    ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}), ...(note ? { note } : {}),
    recordedAt: typeof r.recordedAt === 'string' ? r.recordedAt : ''
  };
}

export function readmissionLine(r: Readmission): string {
  const date = formatSheetDate(r.letterDate);
  const letter = [r.letterNo && `كتاب (${r.letterNo})`, date && `بتاريخ ${date}`].filter(Boolean).join(' ');
  return [letter, r.note].filter(Boolean).join(' — ');
}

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
