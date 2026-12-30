import type { Bidder, Clarification, ClarificationOutcome, TenderProject } from '../types/tender';
import { formatSheetDate } from './orderStatus';

/**
 * طلبات التوضيح عما أُبهم في العطاء، ومنه العرض الفني (ضوابط رقم (4) ثامناً و ثامناً/3): سجل وعرض على الشاشة فقط،
 * لا تُطبع ولا تدخل حساباً، ولا تستبعد عطاءً من نفسها.
 */
export const CLARIFICATION_OUTCOMES: Record<ClarificationOutcome, string> = {
  clear: 'أوضح المجهز، والعرض مطابق',
  nonConforming: 'تبيّن بعد التوضيح عدم المطابقة',
  noReply: 'لم يرد التوضيح'
};

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim()) ? v.trim() : undefined;
const date = (v: unknown): string | undefined => formatSheetDate(v as string | undefined) !== '' ? v as string : undefined;
const isOutcome = (v: unknown): v is ClarificationOutcome =>
  typeof v === 'string' && Object.prototype.hasOwnProperty.call(CLARIFICATION_OUTCOMES, v);

/** undefined لما لا موضوع له أو لا معرّف */
export function cleanClarification(raw: unknown): Clarification | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const c = raw as Clarification;
  const id = text(c.id);
  const subject = text(c.subject);
  if (!id || !subject) return undefined;
  const letterNo = text(c.letterNo);
  const letterDate = date(c.letterDate);
  const replyDate = date(c.replyDate);
  const replyNote = text(c.replyNote);
  return {
    id, subject,
    ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}),
    ...(isOutcome(c.outcome) ? { outcome: c.outcome } : {}),
    ...(replyDate ? { replyDate } : {}), ...(replyNote ? { replyNote } : {}),
    recordedAt: typeof c.recordedAt === 'string' ? c.recordedAt : ''
  };
}

export const cleanClarifications = (raw: unknown): Clarification[] =>
  (Array.isArray(raw) ? raw : []).map(cleanClarification).filter((c): c is Clarification => !!c);

export const openClarificationsOf = (bidder: Bidder): Clarification[] => (bidder.clarifications ?? []).filter(c => !c.outcome);

/** سطر العرض: الموضوع، وكتاب الطلب، والنتيجة والرد */
export function clarificationLine(c: Clarification): string {
  const letterDate = formatSheetDate(c.letterDate);
  const letter = [c.letterNo && `كتاب (${c.letterNo})`, letterDate && `بتاريخ ${letterDate}`].filter(Boolean).join(' ');
  const replyDate = formatSheetDate(c.replyDate);
  const reply = [c.outcome ? CLARIFICATION_OUTCOMES[c.outcome] : 'بانتظار التوضيح', replyDate && `ورد ${replyDate}`, c.replyNote].filter(Boolean).join('، ');
  return [c.subject, letter, reply].filter(Boolean).join(' — ');
}

/** تنظيف عند التحميل: بلا تغيير updatedAt ولا قيد */
export function sanitizeClarifications(project: TenderProject): TenderProject {
  if (!Array.isArray(project.bidders)) return project;
  const same = (raw: unknown) => {
    const clean = cleanClarifications(raw);
    return Array.isArray(raw) && raw.length > 0 && clean.length === raw.length
      && clean.every((c, i) => Object.keys(raw[i]).length === Object.keys(c).length
        && Object.entries(c).every(([k, v]) => (raw[i] as Record<string, unknown>)[k] === v));
  };
  const bad = (b: Bidder) => b.clarifications !== undefined && !same(b.clarifications);
  if (!project.bidders.some(b => b && bad(b))) return project;
  return {
    ...project,
    bidders: project.bidders.map(b => {
      if (!b || !bad(b)) return b;
      const { clarifications, ...rest } = b;
      const clean = cleanClarifications(clarifications);
      return clean.length ? { ...rest, clarifications: clean } : rest;
    })
  };
}
