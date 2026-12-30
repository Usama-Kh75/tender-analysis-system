import React, { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { Bidder, Negotiation, NegotiationBasis, TenderProject } from '../../types/tender';
import { formatCurrency, formatPercent, toLatinDigits } from '../../utils/calculations';
import { exclusionThresholdOf } from '../../utils/recommendation';
import { NEGOTIATION_BASIS_LABELS, negotiationError, negotiationFigures, suggestedBasis } from '../../utils/negotiatedPrices';
import { useDialogFocus } from '../../app/useDialogFocus';

interface NegotiationModalProps {
  project: TenderProject;
  bidder: Bidder;
  onSave: (bidderId: string, input: Omit<Negotiation, 'fromAmount' | 'basisKey' | 'recordedAt'>) => string | null;
  onClose: () => void;
  /** إدخال لم يُحفظ بعد: يمنع «حفظ والتحديث» (blockingWork في App) */
  onDirtyChange: (dirty: boolean) => void;
}

const field = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none';
const label = 'block text-xs font-bold text-slate-700 mb-1';

export const NegotiationModal: React.FC<NegotiationModalProps> = ({ project, bidder, onSave, onClose, onDirtyChange }) => {
  const old = bidder.negotiation;
  const [amountText, setAmountText] = useState(old ? String(old.amount) : '');
  const [letterNo, setLetterNo] = useState(old?.letterNo ?? '');
  const [letterDate, setLetterDate] = useState(old?.letterDate ?? '');
  // null: يتبع الاقتراح مع تغيّر المبلغ حتى يختار المستخدم
  const [chosen, setChosen] = useState<NegotiationBasis | null>(old?.basis ?? null);
  const [saveError, setSaveError] = useState<string | null>(null);

  // رقم بلا فواصل، أو بفواصل آلاف في مواضعها فقط: «5.627.222» لا يُقرأ 5.627، و«1,25» لا يُقرأ 125 بصمت
  const cleaned = toLatinDigits(amountText.trim()).replace(/[،٬]/g, ',').replace(/٫/g, '.');
  const readable = /^(\d+|\d{1,3}(,\d{3})+)(\.\d+)?$/.test(cleaned);
  const amount = readable ? Math.round(Number(cleaned.replace(/,/g, '')) * 100) / 100 : 0;
  const suggestion = suggestedBasis(project, bidder, amount);
  const basis = chosen ?? suggestion;
  // خطأ العطاء نفسه (أخطاء معلّقة) يظهر قبل الكتابة، وخطأ المبلغ بعدها
  const blocked = negotiationError(project, bidder, bidder.totals.totalBidderAmount / 2);
  const error = blocked ?? (!amountText.trim() ? null
    : readable ? negotiationError(project, bidder, amount) : 'اكتب المبلغ أرقاماً: الفاصلة كل ثلاثة أرقام للآلاف، والنقطة للكسور فقط، مثل 5,000,000 أو 5,000,000.25');
  const shownError = error ?? saveError;
  const valid = !error && amount > 0;
  const figures = valid ? negotiationFigures(project, bidder, amount) : null;
  const dirty = amountText.trim() !== (old ? String(old.amount) : '') || letterNo.trim() !== (old?.letterNo ?? '')
    || letterDate !== (old?.letterDate ?? '') || (chosen !== null && chosen !== old?.basis);

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const requestClose = () => {
    if (dirty && !window.confirm('في النافذة إدخال لم يُحفظ. إغلاقها؟')) return;
    onClose();
  };
  const dialogRef = useRef<HTMLDivElement>(null);
  const amountRef = useRef<HTMLInputElement>(null);
  useDialogFocus(dialogRef, { initialFocus: amountRef, onEscape: requestClose });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    const failed = onSave(bidder.id, { amount, basis, letterNo: letterNo.trim() || undefined, letterDate: letterDate || undefined });
    if (failed) setSaveError(failed); else onClose();
  };

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:hidden" role="dialog" aria-modal="true" aria-labelledby="negotiation-title">
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] overflow-y-auto">
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-2">
          <h2 id="negotiation-title" className="min-w-0 break-words text-base font-bold">المبلغ بعد التفاوض: <bdi>{bidder.name}</bdi></h2>
          <button type="button" onClick={requestClose} aria-label="إغلاق" className="shrink-0 p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-sm">
          <p className="text-xs font-semibold text-slate-600">
            مبلغ العطاء بعد التصحيح: <bdi dir="ltr">{formatCurrency(bidder.totals.totalBidderAmount, project.currency)}</bdi>
          </p>
          <div>
            <label htmlFor="negotiation-amount" className={label}>المبلغ النهائي بعد التخفيض</label>
            <input
              id="negotiation-amount"
              ref={amountRef}
              type="text"
              inputMode="decimal"
              dir="ltr"
              value={amountText}
              onChange={(e) => { setAmountText(e.target.value); setSaveError(null); }}
              aria-invalid={!!shownError}
              aria-describedby={shownError ? 'negotiation-error' : undefined}
              className={field}
            />
            {shownError && <p id="negotiation-error" role="alert" className="text-xs font-bold text-rose-700 mt-1">{shownError}</p>}
          </div>
          <div className="text-xs font-bold rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-slate-700" aria-live="polite">
            {figures ? (
              <>
                التخفيض: <bdi dir="ltr">{formatCurrency(figures.reduction, project.currency)}</bdi>
                {' '}(<bdi dir="ltr">{formatPercent(figures.reductionPercent, 2).replace('+', '')}</bdi>)
                <br />
                الانحراف الجديد عن التخمينية: <bdi dir="ltr">{formatPercent(figures.newDeviation, 2, exclusionThresholdOf(project))}</bdi>
                {figures.belowLimit && <span className="block text-amber-800">⚠ أقل من التخمينية بأكثر من حد الاستبعاد</span>}
                {figures.stillExcluded && <span className="block text-amber-800">⚠ ما زال فوق حد الاستبعاد</span>}
              </>
            ) : 'يظهر مقدار التخفيض والانحراف الجديد بعد كتابة المبلغ'}
          </div>
          <div>
            <label htmlFor="negotiation-letter-no" className={label}>رقم كتاب لجنة المراجعة (اختياري)</label>
            <input id="negotiation-letter-no" type="text" value={letterNo} onChange={(e) => setLetterNo(e.target.value)} className={field} />
          </div>
          <div>
            <label htmlFor="negotiation-letter-date" className={label}>تاريخ الكتاب (اختياري)</label>
            <input id="negotiation-letter-date" type="date" value={letterDate} onChange={(e) => setLetterDate(e.target.value)} className={field} />
          </div>
          <fieldset>
            <legend className={label}>أساس الأسعار الجديدة</legend>
            {(['weighted', 'own'] as const).map(value => (
              <label key={value} className="flex items-center gap-2 py-1 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="radio" name="negotiation-basis" checked={basis === value} onChange={() => setChosen(value)} />
                {NEGOTIATION_BASIS_LABELS[value]}{suggestion === value && ' (المقترح)'}
              </label>
            ))}
          </fieldset>
        </div>
        <div className="p-4 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={requestClose} className="px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer">إلغاء</button>
          <button type="submit" disabled={!valid} className="px-4 py-2 text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg cursor-pointer">حفظ</button>
        </div>
      </form>
    </div>
  );
};
