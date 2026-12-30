import { addAuditLog } from '../utils/storageService';
import { COMMITTEE_STAGES, currentStatus, formatSheetDate, isValidDate, statusLine, validateStatusEntry } from '../utils/orderStatus';
import { announcementLabel, receivedBidsCountError, receivedBidsText, withoutAnalysis } from '../utils/tenderDetails';
import { localDate } from '../utils/localDate';
import { readvertiseNote } from '../utils/statusPreset';
import type { StatusEntry, TenderProject } from '../types/tender';

export type StatusInput = Omit<StatusEntry, 'id' | 'recordedAt'>;

// وصف الإدخال في سجل التدقيق: الإجراء والمذكرة وتاريخها إن وُجد
export const describeStatus = (e: StatusEntry, entityName?: string): string =>
  `${statusLine(e, entityName) || 'غير محدد'}${e.memoNo ? ` — مذكرة رقم (${e.memoNo})` : ''}${e.memoDate ? ` — بتاريخ ${formatSheetDate(e.memoDate)}` : ''}`;

// الملاحظة متعددة الأسطر: توحيد نهايات الأسطر، وحذف الأسطر الفارغة وفراغات نهاية كل سطر، وتبقى الأسطر الداخلية كما كُتبت
const cleanNote = (note?: string): string | undefined =>
  note?.replace(/\r\n?/g, '\n').trim().replace(/[ \t]+$/gm, '') || undefined;

// ينظّف المدخل: فراغات الأطراف، والحقول الفارغة تُحذف (والتاريخ الفارغ أيضاً)، والتفصيل النصي لكل إجراء
const clean = (input: StatusInput): StatusInput => ({
  stage: input.stage,
  branch: input.branch || undefined,
  ...(input.committee && COMMITTEE_STAGES.includes(input.stage) ? { committee: input.committee } : {}),
  customText: input.customText?.trim() || undefined,
  memoNo: input.memoNo?.trim() || undefined,
  memoDate: input.memoDate?.trim() || undefined,
  note: cleanNote(input.note)
});

// عمليات السجل النقية، مشتركة بين المناقصات والطلبيات بلا تحليل: ترجع الخطأ أو السجل الجديد
export type LogChange = { error: string } | { log: StatusEntry[]; entry: StatusEntry; old?: StatusEntry };

export function applyStatusAdd(log: StatusEntry[], input: StatusInput): LogChange {
  const data = clean(input);
  const error = validateStatusEntry(data);
  if (error) return { error };
  const now = Date.now();
  const entry: StatusEntry = { ...data, id: `status-${now}-${Math.random().toString(36).substring(2, 6)}`, recordedAt: new Date(now).toISOString() };
  return { log: [...log, entry], entry };
}

export function applyStatusEdit(log: StatusEntry[], id: string, input: StatusInput): LogChange {
  const old = log.find(e => e.id === id);
  if (!old) return { error: 'الموقف المطلوب تعديله غير موجود' };
  const data = clean(input);
  const error = validateStatusEntry(data);
  if (error) return { error };
  const entry: StatusEntry = { ...data, id: old.id, recordedAt: old.recordedAt };
  return { log: log.map(e => e.id === id ? entry : e), entry, old };
}

export function applyStatusDelete(log: StatusEntry[], id: string): { log: StatusEntry[]; old: StatusEntry } | null {
  const old = log.find(e => e.id === id);
  return old ? { log: log.filter(e => e.id !== id), old } : null;
}

/**
 * الموقف الافتراضي لمناقصة بلا تحليل (لم ترد عطاءات، أو عطاء واحد في الإعلان الأول): «إعادة إعلان» يُسجَّل تلقائياً لحظة تصير المناقصة
 * كذلك (قرار أسامة 2026-12-15)، ما لم يكن آخر موقف «إعادة إعلان» أصلاً. لا يُسجَّل إلا عند الانتقال من «بتحليل» إلى «بلا تحليل»،
 * فما تغيّره اللجنة بعده بطلبها يبقى كما سجّلته. قيد واحد في السجل وقيد في سجل التدقيق؛ لا يمسّ أي حساب
 */
export function withDefaultReadvertise(next: TenderProject, wasWithoutAnalysis: boolean, today: string = localDate()): TenderProject {
  if (wasWithoutAnalysis || !withoutAnalysis(next) || currentStatus(next)?.stage === 'readvertise') return next;
  const r = applyStatusAdd(next.statusLog ?? [], { stage: 'readvertise', memoDate: today, note: readvertiseNote(next) });
  if ('error' in r) return next;
  return addAuditLog(
    { ...next, statusLog: r.log, updatedAt: new Date().toISOString() },
    'إضافة موقف للطلبية', `سُجّل الموقف الافتراضي تلقائياً: ${describeStatus(r.entry, next.entityName)}`, { newValue: describeStatus(r.entry, next.entityName) }
  );
}

// معالجات موقف الطلبية: سجل فقط، لا تأثير على أي حساب. تعمل على أي مناقصة تُمرَّر (لا الحالية وحدها)،
// فيحرّر كشف الموقف مناقصات أخرى. تُبنى من المناقصة وقت العرض
export function createStatusHandlers(project: TenderProject, saveProject: (p: TenderProject) => void) {
  const log = project.statusLog ?? [];

  const commit = (statusLog: StatusEntry[], action: string, details: string, extra?: { oldValue?: string; newValue?: string }) => {
    const updated: TenderProject = addAuditLog(
      { ...project, statusLog, updatedAt: new Date().toISOString() },
      action, details, extra
    );
    saveProject(updated);
  };

  const handleAddStatus = (input: StatusInput): string | null => {
    const r = applyStatusAdd(log, input);
    if ('error' in r) return r.error;
    commit(r.log, 'إضافة موقف للطلبية', `سُجّل الموقف: ${describeStatus(r.entry, project.entityName)}`, { newValue: describeStatus(r.entry, project.entityName) });
    return null;
  };

  const handleEditStatus = (id: string, input: StatusInput): string | null => {
    const r = applyStatusEdit(log, id, input);
    if ('error' in r) return r.error;
    commit(
      r.log,
      'تعديل موقف الطلبية',
      `عُدّل الموقف من (${describeStatus(r.old!, project.entityName)}) إلى (${describeStatus(r.entry, project.entityName)})`,
      { oldValue: describeStatus(r.old!, project.entityName), newValue: describeStatus(r.entry, project.entityName) }
    );
    return null;
  };

  const handleDeleteStatus = (id: string): void => {
    const r = applyStatusDelete(log, id);
    if (!r) return;
    commit(r.log, 'حذف موقف من الطلبية', `حُذف الموقف: ${describeStatus(r.old, project.entityName)}`, { oldValue: describeStatus(r.old, project.entityName) });
  };

  // الإعلان وتاريخ الاستلام من كشف الموقف: بصياغة حفظ الإعدادات نفسها، ولا يمسّان statusLog أبداً
  const handleSaveDetails = (d: { announcementNo?: number; receivedAt?: string; receivedBidsCount?: number }): string | null => {
    const receivedAt = d.receivedAt?.trim() || undefined;
    if (receivedAt && !isValidDate(receivedAt)) return 'تاريخ الاستلام غير صالح';
    // العدد المستلم هو حقل المناقصة نفسه في الإعدادات، فبشروطه نفسها (لا يقل عن المحلَّلة، ولا صفر مع مجهز له سجل)
    const countError = receivedBidsCountError(project, d.receivedBidsCount);
    if (countError) return countError;
    const changes: string[] = [];
    const change = (label: string, a?: string, b?: string) => {
      if ((a ?? '') !== (b ?? '')) changes.push(` — ${label}: ${b ?? 'غير محدد'}`);
    };
    change('الإعلان', announcementLabel(project.announcementNo), announcementLabel(d.announcementNo));
    change('تاريخ الاستلام', formatSheetDate(project.receivedAt) || undefined, formatSheetDate(receivedAt) || undefined);
    change('عدد العطاءات المستلمة', receivedBidsText(project.receivedBidsCount) || undefined, receivedBidsText(d.receivedBidsCount) || undefined);
    if (changes.length === 0) return null;
    const updated = addAuditLog(
      { ...project, announcementNo: d.announcementNo, receivedAt, receivedBidsCount: d.receivedBidsCount, updatedAt: new Date().toISOString() },
      'تعديل إعدادات المناقصة',
      `تم تحديث بيانات المناقصة من كشف الموقف${changes.join('')}`
    );
    saveProject(updated);
    return null;
  };

  // رفع تذكير «السابق» من كشف الموقف أو إعادته: علم على السجل لا يحذف شيئاً.
  // بلا updatedAt: هو الفيصل الأخير في اختيار السجل الأحدث (statusSheetRows)، فتغييره بالرفع قد يقدّم السجل القديم (مراجعة Codex)
  const handleSetHiddenAsPrevious = (hidden: boolean): string | null => {
    if ((project.hiddenAsPrevious === true) === hidden) return null;
    const { hiddenAsPrevious: _drop, ...rest } = project;
    void _drop;
    const next: TenderProject = hidden ? { ...rest, hiddenAsPrevious: true } : rest;
    // addAuditLog يحدّث updatedAt، فيُعاد إلى قيمته
    saveProject({
      ...addAuditLog(
        next,
        hidden ? 'رفع تذكير الموقف السابق من كشف الموقف' : 'إعادة إظهار الموقف السابق في كشف الموقف',
        hidden ? 'رُفع سطر «السابق» لهذه الطلبية من كشف الموقف ولم يُحذف السجل' : 'أُعيد إظهار سطر «السابق» لهذه الطلبية في كشف الموقف'
      ),
      updatedAt: project.updatedAt
    });
    return null;
  };

  return { handleAddStatus, handleEditStatus, handleDeleteStatus, handleSaveDetails, handleSetHiddenAsPrevious };
}
