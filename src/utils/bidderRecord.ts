import { analyseRow } from './bidderAuditExcel';
import { submittedTotal } from './bidderAuditEngine';
import { isUnpricedRow } from './tableFilters';
import { hasBidAmounts } from './recommendation';
import type { AuditLogEntry, BOQItem, TenderProject } from '../types/tender';

// «سجل العطاء» (عرض فقط): أخطاء المجهز كما قدّم عطاءه، وكل تعديل جرى على عطائه. الأخطاء من التحليل نفسه الذي
// تُكتب منه ورقة «أخطاء المجهز» في Excel، فلا تختلف الشاشة عنها، ولا يُخرجها منه تصحيح اللجنة
export interface BidderError {
  item: BOQItem;
  defects: string[];
  explanation: string;
  state: 'pending' | 'corrected';
  /** مفرد ما بعد التصحيح: المبلغ المعتمد ÷ الكمية، كورقة «العطاء بعد التصحيح» (اعتماد المبلغ يغيّر المفرد ضمناً) */
  unitAfter: number;
}

export interface BidderRecord {
  errors: BidderError[];
  unpriced: BOQItem[];
  sumGap: { stated: number; items: number; diff: number } | null;
  /** من الأحدث. shared: تعديل على فقرات المناقصة يسري على كل المجهزين */
  changes: { log: AuditLogEntry; shared: boolean }[];
}

const ERROR_DEFECTS = ['خطأ ضرب', 'تعارض تفقيط'];

// إجراءات بلا مجهز بعينه تمس جدول كل المجهزين
const SHARED_ACTIONS = new Set([
  'تعديل الكلفة التخمينية (مشتركة لكل المجهزين)',
  'تعديل رقم فقرة (مشترك لكل المجهزين)',
  'تحديث الكلفة التخمينية للمشروع',
  'استبدال جدول الفقرات بالكامل',
  'حذف فقرة (من جدول كافة المجهزين)',
  'إضافة فقرة (لكل المجهزين)',
  'تكرار فقرة (لكل المجهزين)',
  'توحيد أرقام الفقرات',
  'توحيد الكلفة التخمينية تلقائياً'
]);

// قيد المبادرات قد يضم أكثر من عطاء وبلا معرّف: يخص المجهز إن تغيّر سجله هو بين القيمتين
const PREFERENCE_ACTIONS = new Set(['تسجيل مبادرات العطاء', 'تسجيل أساس المفاضلة']);
const preferenceOf = (value: unknown, bidderId: string) =>
  JSON.stringify((Array.isArray(value) ? value : []).find(r => r?.bidderId === bidderId) ?? null);
const touchesPreference = (log: AuditLogEntry, bidderId: string) =>
  PREFERENCE_ACTIONS.has(log.action) && preferenceOf(log.oldValue, bidderId) !== preferenceOf(log.newValue, bidderId);

// قيد قديم بلا معرّف يُنسب بصيغة تسمّي المجهز، لا بأي ورود لاسمه بين قوسين (عنوان، عدد، مجهز سابق حُذف)
const namesBidder = (log: AuditLogEntry, name: string) => {
  if (log.action === 'حذف مجهز') return false;
  if (log.action === 'تعديل اسم المجهز') return RENAME.exec(log.details)?.[2] === name;
  return [`عطاء (${name})`, `المجهز (${name})`, `مجهز جديد (${name})`].some(p => log.details.includes(p));
};

export const UNDO_ACTION = 'تراجع عن إجراء';

export const isSharedLog = (log: AuditLogEntry): boolean => SHARED_ACTIONS.has(log.action)
  || (log.action === UNDO_ACTION && log.fieldName === 'shared')
  || (log.action === 'تصحيح قراءة' && !log.bidderId && log.fieldName === 'quantity')
  || (log.action === 'إدخال يدوي' && !log.bidderId && log.details.includes('للكلفة التخمينية'));

const RENAME = /^تم تعديل اسم المجهز من \((.*)\) إلى \((.*)\)$/;

function changesOf(logs: AuditLogEntry[], bidderId: string, currentName: string) {
  const out: { log: AuditLogEntry; shared: boolean }[] = [];
  // مدخلات ما قبل تسجيل المعرّف تُنسب بالاسم. السجل من الأحدث، فعند بلوغ تغيير الاسم يُتابع بالاسم السابق
  let name = currentName;
  for (const log of logs) {
    if (log.bidderId) {
      if (log.bidderId === bidderId) out.push({ log, shared: false });
    } else if (isSharedLog(log)) {
      out.push({ log, shared: true });
    } else if (touchesPreference(log, bidderId) || namesBidder(log, name)) {
      out.push({ log, shared: false });
    }
    // تغيير اسمِ مجهز آخر لا يُتّبع: قد يكون هذا أخذ اسمه القديم بعده
    if (log.action === 'تعديل اسم المجهز' && (!log.bidderId || log.bidderId === bidderId)) {
      const m = RENAME.exec(log.details);
      if (m && m[2] === name) name = m[1];
    }
  }
  return out;
}

export function bidderRecord(project: TenderProject, bidderId: string): BidderRecord | null {
  const bidder = project.bidders.find(b => b.id === bidderId);
  if (!bidder) return null;
  const logs = project.auditLogs ?? [];
  const errors: BidderError[] = [];
  const unpriced: BOQItem[] = [];
  for (const item of bidder.items) {
    const row = analyseRow(item, bidderId, logs);
    const defects = row.defects.filter(d => ERROR_DEFECTS.includes(d));
    if (defects.length > 0) {
      errors.push({
        item, defects, explanation: row.explanation.join('؛ '),
        state: row.corrected && row.pending.length === 0 ? 'corrected' : 'pending',
        unitAfter: item.quantity > 0 ? Math.round((item.bidderTotal / item.quantity) * 100) / 100 : item.enteredUnitPrice || 0
      });
    } else if (item.unpriced || (hasBidAmounts(bidder) && isUnpricedRow(item))) {
      unpriced.push(item);
    }
  }
  const stated = bidder.statedTotal ?? 0;
  const items = submittedTotal(bidder.items);
  const diff = stated - items;
  return {
    errors,
    unpriced,
    sumGap: stated > 0 && Math.abs(diff) > 0.01 ? { stated, items, diff } : null,
    changes: changesOf(logs, bidderId, bidder.name)
  };
}
