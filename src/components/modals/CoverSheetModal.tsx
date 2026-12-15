import React, { useRef } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer } from 'lucide-react';
import type { TenderProject } from '../../types/tender';
import { coverSheetRows } from '../../utils/coverSheet';
import { useDialogFocus } from '../../app/useDialogFocus';

interface CoverSheetModalProps {
  isOpen: boolean;
  onClose: () => void;
  projects: TenderProject[];
  selectedIds: string[];
  // اسم اللجنة؛ يُطبع فوق العنوان إن وُجد
  committeeName?: string | null;
}

const cell = 'border border-black px-2 py-2 align-middle';

// الورقة الجامعة: صفحة A4 عمودية واحدة تسبق محاضر المناقصات المنفصلة. بلا توقيع مشترك ولا دمج للتوصيات (قرار أسامة 2026-12-15)
export const CoverSheetModal: React.FC<CoverSheetModalProps> = ({ isOpen, onClose, projects, selectedIds, committeeName }) => {
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { active: isOpen, onEscape: onClose });
  if (!isOpen) return null;

  const rows = coverSheetRows(projects, selectedIds);

  return createPortal(
    <div
      ref={dialogRef}
      className="print-report-portal fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:static print:block print:bg-white print:p-0 print:backdrop-blur-none"
      role="dialog" aria-modal="true" aria-labelledby="cover-sheet-title"
    >
      <style>{'@media print { @page { size: A4 portrait; margin: 12mm; } .cover-sheet-head th { -webkit-print-color-adjust: exact; print-color-adjust: exact; } }'}</style>
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl max-h-[95vh] flex flex-col overflow-hidden print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:shadow-none print:border-0 print:block">
        <div className="p-4 bg-slate-950 text-white flex items-center justify-between gap-3 no-print border-b border-amber-500/30">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-amber-400" />
            <div className="text-base font-bold">الورقة الجامعة لمحاضر التحليل</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              disabled={rows.length === 0}
              className="flex items-center gap-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-600 disabled:opacity-40 disabled:cursor-not-allowed text-slate-950 px-3 py-1.5 rounded-lg cursor-pointer"
            >
              <Printer className="w-4 h-4" /> طباعة
            </button>
            <button type="button" onClick={onClose} aria-label="إغلاق" autoFocus className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        <div className="p-6 sm:p-10 flex-1 min-h-0 overflow-auto bg-white text-black print:overflow-visible print:p-0" dir="rtl">
          <div className="flex items-start justify-between gap-3 mb-3 text-xs font-bold">
            <div className="text-base font-black">{committeeName}</div>
            <div className="text-left shrink-0 whitespace-nowrap">
              <div>العدد: <span className="inline-block w-24 border-b border-dotted border-slate-500"></span></div>
              <div>التاريخ: <span className="inline-block w-24 border-b border-dotted border-slate-500"></span></div>
            </div>
          </div>
          <h1 id="cover-sheet-title" className="text-center text-lg font-black mb-1">ورقة جامعة لمحاضر تحليل الطلبيات</h1>
          <p className="text-center text-xs text-slate-700 mb-4">تُرفق بهذه الورقة محاضر التحليل المنفصلة للطلبيات المدرجة أدناه، ولكل طلبية محضرها وتوصيتها.</p>
          {rows.length === 0 ? (
            <p className="text-center text-sm text-slate-500 py-8">لم تُختر مناقصة.</p>
          ) : (
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="cover-sheet-head bg-slate-100 font-black text-center">
                  <th scope="col" className={cell}>ت</th>
                  <th scope="col" className={cell}>رقم الطلبية</th>
                  <th scope="col" className={cell}>الموضوع</th>
                  <th scope="col" className={cell}>التوصية</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(r => (
                  <tr key={r.no} className="break-inside-avoid">
                    <td className={`${cell} text-center`}>{r.no}</td>
                    <td className={`${cell} text-center whitespace-nowrap`}>{r.referenceNumber}</td>
                    <td className={cell}>{r.title}</td>
                    <td className={cell}>{r.recommendation}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
