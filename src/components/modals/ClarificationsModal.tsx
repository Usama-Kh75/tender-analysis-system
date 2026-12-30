import React, { useCallback, useEffect, useRef, useState } from 'react';
import { MessageCircleQuestion, X } from 'lucide-react';
import type { Bidder, Clarification, ClarificationOutcome } from '../../types/tender';
import { CLARIFICATION_OUTCOMES, cleanClarifications } from '../../utils/clarifications';
import { OfficialText } from '../OfficialText';
import { useDialogFocus } from '../../app/useDialogFocus';

interface ClarificationsModalProps {
  bidder: Bidder;
  /** يعيد رسالة خطأ عربية أو null */
  onSave: (bidderId: string, list: Clarification[]) => string | null;
  /** «استبعاد العطاء وتسجيل السبب» (المسار القائم) */
  onDisqualify: (bidderId: string) => void;
  onClose: () => void;
  /** إدخال لم يُحفظ بعد (يمنع التحديث: blockingWork) */
  onDirtyChange: (dirty: boolean) => void;
}

const field = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none';
const label = 'block text-xs font-bold text-slate-700 mb-1';
const negative = (c: Clarification) => c.outcome === 'nonConforming' || c.outcome === 'noReply';
const newEntry = (): Clarification => ({
  id: `clar-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`, subject: '', recordedAt: new Date().toISOString()
});

export const ClarificationsModal: React.FC<ClarificationsModalProps> = ({ bidder, onSave, onDisqualify, onClose, onDirtyChange }) => {
  const saved = cleanClarifications(bidder.clarifications);
  const [list, setList] = useState<Clarification[]>(() => saved.length ? saved : [newEntry()]);
  const [error, setError] = useState('');
  // طلب نتيجته سلبية حُفظ للتو: يُشار إلى زر استبعاده حتى أول تعديل
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  // الفارغة الجديدة التي لم يُكتب فيها شيء ليست إدخالاً ولا تمنع الحفظ؛ أما المحفوظة فلا يسقطها مسح موضوعها
  const filled = list.filter(c => saved.some(s => s.id === c.id)
    || c.subject.trim() || c.letterNo?.trim() || c.letterDate?.trim() || c.outcome || c.replyDate?.trim() || c.replyNote?.trim());
  const dirty = JSON.stringify(cleanClarifications(filled)) !== JSON.stringify(saved) || filled.some(c => !c.subject.trim());
  const dirtyRef = useRef(dirty);

  useEffect(() => { dirtyRef.current = dirty; onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const requestClose = useCallback(() => {
    if (dirtyRef.current && !window.confirm('في النافذة إدخال لم يُحفظ. أتغلقها دونه؟')) return;
    onClose();
  }, [onClose]);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useDialogFocus(dialogRef, { initialFocus: closeRef, onEscape: requestClose });

  // أي تعديل يُسقط رسالة الخطأ وسطر الحفظ
  const edit = (fn: (l: Clarification[]) => Clarification[]) => { setError(''); setSavedNotice(null); setList(fn); };
  const patch = (id: string, change: Partial<Clarification>) => edit(l => l.map(c => c.id === id ? { ...c, ...change } : c));

  useEffect(() => {
    if (!savedNotice) return;
    const button = document.getElementById(`${savedNotice}-disqualify`);
    button?.focus();
    button?.scrollIntoView({ block: 'nearest' });
  }, [savedNotice]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const message = onSave(bidder.id, filled);
    if (message) { setError(message); return; }
    setError('');
    // تبقى مفتوحة حين تُسجَّل نتيجة تجيز الاستبعاد، ليظهر زره
    const fresh = filled.some(c => negative(c) && saved.find(s => s.id === c.id)?.outcome !== c.outcome);
    if (fresh && bidder.status !== 'disqualified') {
      setList(cleanClarifications(filled));
      setSavedNotice(filled.find(c => negative(c) && saved.find(s => s.id === c.id)?.outcome !== c.outcome)!.id);
    } else onClose();
  };

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="clarifications-title">
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="shrink-0 p-2 bg-indigo-500/20 text-indigo-300 rounded-lg"><MessageCircleQuestion className="w-5 h-5" /></div>
            <h2 id="clarifications-title" className="min-w-0 wrap-break-word text-base font-bold">طلبات التوضيح: <bdi>{bidder.name}</bdi></h2>
          </div>
          <button ref={closeRef} type="button" onClick={requestClose} aria-label="إغلاق" className="shrink-0 p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-3 overflow-y-auto">
          <div className="text-xs font-semibold text-slate-600 leading-relaxed">
            ما أُبهم في العطاء، ومنه العرض الفني، يُطلب توضيحه من المجهز عن طريق تشكيل العقود قبل الحكم عليه. تُحفظ للعرض ولا تُطبع في المحضر.
            <OfficialText legalKey="ann4_8" text="النص الرسمي (ثامناً)" />
            <OfficialText legalKey="ann4_8_3" text="النص الرسمي (ثامناً/3)" />
          </div>
          {list.map((c, i) => (
            <fieldset key={c.id} className="border border-slate-200 rounded-xl p-3 space-y-2 bg-slate-50">
              <legend className="px-1 text-xs font-black text-slate-800">الطلب {(i + 1).toLocaleString('en-US')}</legend>
              <div>
                <label htmlFor={`${c.id}-subject`} className={label}>ما طُلب توضيحه</label>
                <textarea id={`${c.id}-subject`} rows={2} value={c.subject} onChange={(e) => patch(c.id, { subject: e.target.value })} className={field} />
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <div>
                  <label htmlFor={`${c.id}-no`} className={label}>رقم كتاب الطلب</label>
                  <input id={`${c.id}-no`} type="text" value={c.letterNo ?? ''} onChange={(e) => patch(c.id, { letterNo: e.target.value || undefined })} className={field} />
                </div>
                <div>
                  <label htmlFor={`${c.id}-date`} className={label}>تاريخ كتاب الطلب</label>
                  <input id={`${c.id}-date`} type="date" value={c.letterDate ?? ''} onChange={(e) => patch(c.id, { letterDate: e.target.value || undefined })} className={field} />
                </div>
                <div>
                  <label htmlFor={`${c.id}-outcome`} className={label}>النتيجة</label>
                  <select id={`${c.id}-outcome`} value={c.outcome ?? ''} onChange={(e) => patch(c.id, { outcome: (e.target.value || undefined) as ClarificationOutcome | undefined })} className={field}>
                    <option value="">بانتظار التوضيح</option>
                    {(Object.keys(CLARIFICATION_OUTCOMES) as ClarificationOutcome[]).map(k => <option key={k} value={k}>{CLARIFICATION_OUTCOMES[k]}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor={`${c.id}-reply-date`} className={label}>تاريخ الرد</label>
                  <input id={`${c.id}-reply-date`} type="date" value={c.replyDate ?? ''} onChange={(e) => patch(c.id, { replyDate: e.target.value || undefined })} className={field} />
                </div>
              </div>
              <div>
                <label htmlFor={`${c.id}-reply`} className={label}>ملاحظة على الرد</label>
                <input id={`${c.id}-reply`} type="text" value={c.replyNote ?? ''} onChange={(e) => patch(c.id, { replyNote: e.target.value || undefined })} className={field} />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {negative(c) && bidder.status !== 'disqualified' && (dirty
                  ? <span className="text-xs font-bold text-amber-800">احفظ أولاً ليظهر زر الاستبعاد.</span>
                  : <button id={`${c.id}-disqualify`} type="button" onClick={() => onDisqualify(bidder.id)} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-rose-300 bg-rose-50 text-rose-900 hover:bg-rose-100 cursor-pointer">استبعاد العطاء وتسجيل السبب</button>)}
                <button type="button" onClick={() => edit(l => l.filter(x => x.id !== c.id))} aria-label={`حذف الطلب ${i + 1}`} className="ms-auto text-xs font-bold px-3 py-1.5 rounded-lg text-rose-700 hover:bg-rose-50 cursor-pointer">حذف</button>
              </div>
            </fieldset>
          ))}
          <button type="button" onClick={() => edit(l => [...l, newEntry()])} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer">+ طلب توضيح</button>
        </div>
        <div className="p-4 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
          {error && <p role="alert" className="w-full text-xs font-bold text-rose-700">{error}</p>}
          <p role="status" className="me-auto text-xs font-bold text-emerald-800">
            {savedNotice && 'حُفظ. يمكنك الآن استبعاد العطاء وتسجيل السبب، أو إغلاق النافذة.'}
          </p>
          <button type="button" onClick={requestClose} className="px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer">إلغاء</button>
          <button type="submit" disabled={!dirty} className="px-4 py-2 text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg cursor-pointer">حفظ</button>
        </div>
      </form>
    </div>
  );
};
