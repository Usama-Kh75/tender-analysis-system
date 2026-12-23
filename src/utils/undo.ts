// «تراجع» داخل الجلسة: دوال نقية على مكدس في الذاكرة وحدها (لا يُخزَّن ولا يدخل النسخة الاحتياطية).
// كل عنصر يحفظ المناقصة قبل الإجراء ومعرّف أول قيد في سجلها بعده؛ فإن تغيّر رأس السجل بمسار آخر بطل التراجع
import { addAuditLog } from './storageService';
import { isSharedLog, UNDO_ACTION } from './bidderRecord';
import type { TenderProject } from '../types/tender';

export const UNDO_LIMIT = 20;

export interface UndoEntry {
  projectId: string;
  before: TenderProject;
  action: string;
  details: string;
  bidderId?: string;
  /** الإجراء يمس جدول كل المجهزين: يظهر قيد التراجع في «سجل العطاء» عند كل منهم */
  shared: boolean;
  /** أول قيد في السجل بعد الإجراء */
  logId: string;
  /** كل قيود الإجراء: تُسجَّل في قيد التراجع فلا يقرأها أحد على أنها سارية */
  logIds: string[];
}

// المقارنة بلا المجهز المعروض ووقت التعديل
const dataOf = (p: TenderProject) => JSON.stringify({ ...p, activeBidderId: undefined, updatedAt: undefined });

export function recordSave(stack: UndoEntry[], before: TenderProject, next: TenderProject): UndoEntry[] {
  const prevHead = before.auditLogs?.[0]?.id;
  const head = next.auditLogs?.[0];
  const others = () => stack.filter(e => e.projectId !== next.id);
  // حفظ بلا قيد: تبديل المجهز المعروض لا يُتراجع عنه؛ وأي تغيير آخر يُسقط عناصر المناقصة كي لا يمحوه التراجع بصمت
  if (!head || head.id === prevHead) {
    if (dataOf(before) === dataOf(next)) return stack;
    const rest = others();
    return rest.length === stack.length ? stack : rest;
  }
  const known = new Set((before.auditLogs ?? []).map(l => l.id));
  const added = next.auditLogs.filter(l => !known.has(l.id));
  const top = stack.filter(e => e.projectId === next.id).at(-1);
  // سلسلة مقطوعة: تغيّرت المناقصة خارج المكدس بعد آخر عنصر
  const broken = !!top && top.logId !== prevHead;
  const base = broken ? others() : stack;
  // كتابة متتالية طُويت في القيد السابق: العنصر نفسه بنسخته الأقدم
  const merged = prevHead !== undefined && !next.auditLogs.some(l => l.id === prevHead);
  if (merged && top && !broken) {
    return base.map(e => e === top
      ? { ...e, action: head.action, details: head.details, logId: head.id, logIds: [...e.logIds, head.id] }
      : e);
  }
  // الموقف التلقائي يتبع الإجراء الأصلي، فيُسمّى التراجع باسم الأصلي
  const main = added.find(l => l.action !== 'إضافة موقف للطلبية') ?? head;
  return [...base, {
    projectId: next.id, before, action: main.action, details: main.details, bidderId: main.bidderId,
    shared: added.some(isSharedLog), logId: head.id, logIds: added.map(l => l.id)
  }].slice(-UNDO_LIMIT);
}

/** العنصر الذي يصح التراجع عنه في المناقصة، أو null */
export function undoableEntry(stack: UndoEntry[], current: TenderProject): UndoEntry | null {
  const top = stack.filter(e => e.projectId === current.id).at(-1);
  return top && top.logId === current.auditLogs?.[0]?.id ? top : null;
}

/** النسخة السابقة مع بقاء السجل الحالي كاملاً وقيد «تراجع عن إجراء» */
export function applyUndo(current: TenderProject, entry: UndoEntry): TenderProject {
  const stays = entry.before.bidders.some(b => b.id === current.activeBidderId);
  return addAuditLog(
    { ...entry.before, auditLogs: current.auditLogs, activeBidderId: stays ? current.activeBidderId : entry.before.activeBidderId },
    UNDO_ACTION,
    `تراجع عن: ${entry.action} — ${entry.details}`,
    { bidderId: entry.bidderId, fieldName: entry.shared ? 'shared' : undefined, undoneLogIds: entry.logIds }
  );
}

/** ينفّذ التراجع ويعيد المكدس: يأخذ العنصر الذي تحته معرّف قيد التراجع ليصح التراجع المتعدد */
export function performUndo(stack: UndoEntry[], current: TenderProject): { project: TenderProject; stack: UndoEntry[] } | null {
  const entry = undoableEntry(stack, current);
  if (!entry) return null;
  const project = applyUndo(current, entry);
  const rest = stack.filter(e => e !== entry);
  const below = rest.filter(e => e.projectId === current.id).at(-1);
  const chained = below && below.logId === entry.before.auditLogs?.[0]?.id;
  return { project, stack: rest.map(e => chained && e === below ? { ...e, logId: project.auditLogs[0].id } : e) };
}
