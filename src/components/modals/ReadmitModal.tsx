import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import type { Bidder } from '../../types/tender';
import { needsReadmissionNote, type ReadmissionInput } from '../../utils/readmission';
import { OfficialText } from '../OfficialText';
import { useDialogFocus, bidderSelect } from '../../app/useDialogFocus';

interface ReadmitModalProps {
  bidder: Bidder;
  /** الحالة المختارة؛ العطاء غير المستبعد تبقى حالته ويُعدَّل السند وحده */
  status: 'pending' | 'qualified';
  onSave: (bidderId: string, status: 'pending' | 'qualified', input: ReadmissionInput) => string | null;
  onClose: () => void;
}

const field = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none';
const label = 'block text-xs font-bold text-slate-700 mb-1';

// إلغاء استبعاد سُجّل خطأً: سند القرار (اختياري إلا سبب الاستبعاد الفني). إغلاق النافذة يُبقي العطاء مستبعداً
export const ReadmitModal: React.FC<ReadmitModalProps> = ({ bidder, status, onSave, onClose }) => {
  const excluded = bidder.status === 'disqualified';
  // عطاء استُبعد من جديد يبدأ بحقول فارغة لا بسند المرة السابقة
  const previous = excluded ? undefined : bidder.readmission;
  const [letterNo, setLetterNo] = useState(previous?.letterNo ?? '');
  const [letterDate, setLetterDate] = useState(previous?.letterDate ?? '');
  const [note, setNote] = useState(previous?.note ?? '');
  // تُعرض الحالة وتُغيَّر هنا: أسهم لوحة المفاتيح على قائمة المصفوفة تفتح النافذة عند أول خيار
  const [target, setTarget] = useState(status);
  const [error, setError] = useState('');
  const technical = needsReadmissionNote(bidder);
  const dirty = letterNo !== (previous?.letterNo ?? '') || letterDate !== (previous?.letterDate ?? '')
    || note !== (previous?.note ?? '') || target !== status;
  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const requestClose = useCallback(() => {
    if (dirtyRef.current && !window.confirm('في النافذة إدخال لم يُحفظ. أتغلقها دونه؟')) return;
    onClose();
  }, [onClose]);
  const firstRef = useRef<HTMLInputElement>(null);
  const statusRef = useRef<HTMLSelectElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { initialFocus: excluded ? statusRef : firstRef, onEscape: requestClose, fallback: bidderSelect });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const message = onSave(bidder.id, target, { letterNo, letterDate: letterDate || undefined, note });
    if (message) { setError(message); return; }
    onClose();
  };

  return (
    <div ref={dialogRef} className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 no-print" role="dialog" aria-modal="true" aria-labelledby="readmit-title">
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="shrink-0 p-2 bg-emerald-500/20 text-emerald-300 rounded-lg"><RotateCcw className="w-5 h-5" /></div>
            <h2 id="readmit-title" className="min-w-0 wrap-break-word text-base font-bold">{excluded ? 'إلغاء استبعاد عطاء' : 'سند الإلغاء'} (<bdi>{bidder.name}</bdi>)</h2>
          </div>
          <button type="button" onClick={requestClose} aria-label="إغلاق" className="shrink-0 p-1.5 max-sm:min-w-10 max-sm:min-h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-sm overflow-y-auto">
          <p className="text-xs font-semibold text-slate-600">تُحفظ في سجل التتبع ولا تُطبع في المحضر. {technical ? 'سبب إلغاء الاستبعاد إلزامي، وغيره اختياري.' : 'الحقول اختيارية.'}</p>
          {technical && (
            <div role="note" className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 leading-relaxed">
              العرض غير المطابق فنياً لا يصير مطابقاً في الإعلان نفسه. إن كان غير واضح فالإجراء طلب توضيح من المجهز قبل الحكم عليه (ضوابط رقم (4) ثامناً/3). ألغِ الاستبعاد إن سُجّل خطأً فقط.
              <OfficialText legalKey="ann4_8_3" />
            </div>
          )}
          {excluded && (
            <div>
              <label htmlFor="readmit-status" className={label}>الحالة بعد إلغاء الاستبعاد</label>
              <select id="readmit-status" ref={statusRef} value={target} onChange={(e) => { setError(''); setTarget(e.target.value as 'pending' | 'qualified'); }} className={field}>
                <option value="pending">قيد التدقيق</option>
                <option value="qualified">مؤهل فنياً ومالياً</option>
              </select>
            </div>
          )}
          <div>
            <label htmlFor="readmit-letter-no" className={label}>رقم الكتاب (إن وُجد)</label>
            <input id="readmit-letter-no" ref={firstRef} type="text" value={letterNo} onChange={(e) => { setError(''); setLetterNo(e.target.value); }} className={field} />
          </div>
          <div>
            <label htmlFor="readmit-letter-date" className={label}>تاريخ الكتاب</label>
            <input id="readmit-letter-date" type="date" value={letterDate} onChange={(e) => { setError(''); setLetterDate(e.target.value); }} className={field} />
          </div>
          <div>
            <label htmlFor="readmit-note" className={label}>سبب إلغاء الاستبعاد {technical ? '(إلزامي)' : '(اختياري)'}</label>
            <textarea id="readmit-note" rows={3} value={note} required={technical} placeholder="مثال: سُجّل الاستبعاد خطأً على هذا العطاء" onChange={(e) => { setError(''); setNote(e.target.value); }} className={field} />
          </div>
        </div>
        <div className="p-4 border-t border-slate-200 flex flex-wrap justify-end gap-2">
          {error && <p role="alert" className="w-full text-xs font-bold text-rose-700">{error}</p>}
          <button type="button" onClick={requestClose} className="px-4 py-2 max-sm:min-h-10 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer">إغلاق</button>
          <button type="submit" className="px-4 py-2 max-sm:min-h-10 text-sm font-bold bg-blue-600 hover:bg-blue-700 text-white rounded-lg cursor-pointer">{excluded ? 'إلغاء الاستبعاد' : 'حفظ'}</button>
        </div>
      </form>
    </div>
  );
};
