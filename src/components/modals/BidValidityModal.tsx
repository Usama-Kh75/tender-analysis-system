import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Hourglass, X } from 'lucide-react';
import type { Bidder, TenderProject } from '../../types/tender';
import { toLatinDigits } from '../../utils/calculations';
import { executionWord } from '../../utils/recommendationText';
import { bidExpiry, isValidityDays, MAX_VALIDITY_DAYS } from '../../utils/bidValidity';
import { formatSheetDate } from '../../utils/orderStatus';
import { managerElsewhere } from '../../utils/duplicateManagers';
import { useDialogFocus } from '../../app/useDialogFocus';

interface BidValidityModalProps {
  project: TenderProject;
  bidder: Bidder;
  onSave: (bidderId: string, v: { validityDays?: number; validityExtendedTo?: string; nationality?: string; executionDays?: number; authorizedManager?: string; offerDetails?: string }) => void;
  onClose: () => void;
  /** إدخال لم يُحفظ بعد: يمنع «حفظ والتحديث» (blockingWork في App) */
  onDirtyChange: (dirty: boolean) => void;
}

// بيانات عطاء واحد: الجنسية والمدير المفوض ومدة التنفيذ وتفاصيل أخرى (تُذكر في التوصية)، ونفاذيته (المادة 13/أولاً): المدة من تاريخ غلق المناقصة والتمديد، عرض وتنبيه فقط.
export const BidValidityModal: React.FC<BidValidityModalProps> = ({ project, bidder, onSave, onClose, onDirtyChange }) => {
  const [days, setDays] = useState(bidder.validityDays ? String(bidder.validityDays) : '');
  const [extended, setExtended] = useState(bidder.validityExtendedTo ?? '');
  const [nationality, setNationality] = useState(bidder.nationality ?? '');
  const [execution, setExecution] = useState(bidder.executionDays ? String(bidder.executionDays) : '');
  const [manager, setManager] = useState(bidder.authorizedManager ?? '');
  const [details, setDetails] = useState(bidder.offerDetails ?? '');
  const nationalityRef = useRef<HTMLInputElement>(null);
  const executionLabel = `مدة ال${executionWord(project.contractType)} (يوماً)`;

  const executionText = toLatinDigits(execution.trim());
  const executionNum = executionText === '' ? undefined : Number(executionText);
  const executionError = executionNum !== undefined && (!/^\d+$/.test(executionText) || !isValidityDays(executionNum))
    ? `أدخل عدداً صحيحاً موجباً من الأيام لا يزيد على ${MAX_VALIDITY_DAYS}` : null;

  const daysText = toLatinDigits(days.trim());
  const daysNum = daysText === '' ? undefined : Number(daysText);
  const daysError = daysNum !== undefined && (!/^\d+$/.test(daysText) || !isValidityDays(daysNum))
    ? `أدخل عدداً صحيحاً موجباً من الأيام لا يزيد على ${MAX_VALIDITY_DAYS}` : null;
  const dirty = daysText !== (bidder.validityDays ? String(bidder.validityDays) : '') || extended !== (bidder.validityExtendedTo ?? '')
    || manager.trim() !== (bidder.authorizedManager ?? '') || details.trim() !== (bidder.offerDetails ?? '')
    || nationality.trim() !== (bidder.nationality ?? '') || executionText !== (bidder.executionDays ? String(bidder.executionDays) : '');

  const dirtyRef = useRef(dirty);
  useEffect(() => { dirtyRef.current = dirty; onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const requestClose = useCallback(() => {
    if (dirtyRef.current && !window.confirm('في النافذة إدخال لم يُحفظ. أتغلقها دونه؟')) return;
    onClose();
  }, [onClose]);
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { initialFocus: nationalityRef, onEscape: requestClose });

  // تنبيه حيّ لا يمنع الحفظ (المادة 10/أولاً/ي)
  const sameManager = managerElsewhere(project, bidder.id, manager);

  const preview = bidExpiry(project, { ...bidder, validityDays: daysError ? undefined : daysNum, validityExtendedTo: extended || undefined });
  const hasClosing = !!formatSheetDate(project.closingDate);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (daysError || executionError) return;
    onSave(bidder.id, { validityDays: daysNum, validityExtendedTo: extended || undefined, nationality: nationality.trim() || undefined, executionDays: executionNum, authorizedManager: manager.trim() || undefined, offerDetails: details.trim() || undefined });
    onClose();
  };

  return (
    <div ref={dialogRef} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:hidden" role="dialog" aria-modal="true" aria-labelledby="bid-validity-title">
      <form onSubmit={submit} className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md max-h-[90vh] flex flex-col overflow-hidden">
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="shrink-0 p-2 bg-amber-500/20 text-amber-400 rounded-lg"><Hourglass className="w-5 h-5" /></div>
            <h2 id="bid-validity-title" className="min-w-0 wrap-break-word text-base font-bold">بيانات العطاء: <bdi>{bidder.name}</bdi></h2>
          </div>
          <button type="button" onClick={requestClose} aria-label="إغلاق" className="shrink-0 p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="p-4 space-y-3 text-sm overflow-y-auto">
          <p className="text-xs font-semibold text-slate-600">الجنسية والمدة تُذكران في توصية المحضر (ضوابط رقم (4) أحد عشر/7)، ومعهما المدير المفوض وتفاصيل العطاء إن كُتبا</p>
          <div>
            <label htmlFor="bid-nationality" className="block text-xs font-bold text-slate-700 mb-1">الجنسية</label>
            <input
              id="bid-nationality"
              ref={nationalityRef}
              type="text"
              placeholder="مثال: عراقية"
              value={nationality}
              onChange={(e) => setNationality(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="bid-manager" className="block text-xs font-bold text-slate-700 mb-1">المدير المفوض</label>
            <input
              id="bid-manager"
              type="text"
              value={manager}
              onChange={(e) => setManager(e.target.value)}
              aria-describedby={sameManager.length ? 'bid-manager-duplicate' : undefined}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
            {/* منطقة إعلان ثابتة يتغير نصها، فيقرأ قارئ الشاشة التنبيه لحظة ظهوره */}
            <p id="bid-manager-duplicate" role="status" className={sameManager.length ? 'text-xs font-bold text-amber-800 mt-1 leading-relaxed' : undefined}>
              {sameManager.length > 0 && (
                <>
                  <span aria-hidden="true">⚠ </span>هذا المدير المفوض مسجَّل أيضاً في عطاء: {sameManager.map((n, i) => <React.Fragment key={i}>{i > 0 && '، '}<bdi>{n}</bdi></React.Fragment>)} (المادة (10)/أولاً/ي)
                </>
              )}
            </p>
          </div>
          <div>
            <label htmlFor="bid-execution-days" className="block text-xs font-bold text-slate-700 mb-1">{executionLabel}</label>
            <input
              id="bid-execution-days"
              type="text"
              inputMode="numeric"
              value={execution}
              onChange={(e) => setExecution(e.target.value)}
              aria-invalid={!!executionError}
              aria-describedby={executionError ? 'bid-execution-error' : undefined}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
            {executionError && <p id="bid-execution-error" role="alert" className="text-xs font-bold text-rose-700 mt-1">{executionError}</p>}
          </div>
          <div>
            <label htmlFor="bid-offer-details" className="block text-xs font-bold text-slate-700 mb-1">تفاصيل أخرى تُذكر في التوصية</label>
            <textarea
              id="bid-offer-details"
              rows={3}
              placeholder="المنشأ، الضمان، مكان التسليم…"
              value={details}
              onChange={(e) => setDetails(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="bid-validity-days" className="block text-xs font-bold text-slate-700 mb-1">مدة نفاذية العطاء (يوماً)</label>
            <input
              id="bid-validity-days"
              type="text"
              inputMode="numeric"
              value={days}
              onChange={(e) => setDays(e.target.value)}
              aria-invalid={!!daysError}
              aria-describedby={daysError ? 'bid-validity-error' : undefined}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
            {daysError && <p id="bid-validity-error" role="alert" className="text-xs font-bold text-rose-700 mt-1">{daysError}</p>}
          </div>
          <div>
            <label htmlFor="bid-validity-ext" className="block text-xs font-bold text-slate-700 mb-1">ممدَّدة لغاية (إن مدّدها المجهز)</label>
            <input
              id="bid-validity-ext"
              type="date"
              value={extended}
              onChange={(e) => setExtended(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>
          <p className="text-xs font-bold rounded-lg bg-slate-50 border border-slate-200 px-3 py-2 text-slate-700" aria-live="polite">
            {preview
              ? <>تنتهي النفاذية في <bdi className="font-mono">{formatSheetDate(preview)}</bdi></>
              : !hasClosing && !extended
                ? 'أدخل تاريخ غلق المناقصة في إعدادات المناقصة ليُحسب انتهاء النفاذية'
                : 'أدخل مدة النفاذية ليُحسب انتهاؤها'}
          </p>
        </div>
        <div className="p-4 border-t border-slate-200 flex justify-end gap-2">
          <button type="button" onClick={requestClose} className="px-4 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer">إلغاء</button>
          <button type="submit" disabled={!!daysError || !!executionError} className="px-4 py-2 text-sm font-bold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded-lg cursor-pointer">حفظ</button>
        </div>
      </form>
    </div>
  );
};
