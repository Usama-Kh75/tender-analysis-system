import React, { useState } from 'react';
import type { Bidder, Negotiation, TenderProject } from '../types/tender';
import { formatCurrency, formatNumber, formatPercent } from '../utils/calculations';
import { exclusionThresholdOf } from '../utils/recommendation';
import { budgetApprovalNote } from '../utils/budgetTypes';
import { NEGOTIATION_BASIS_LABELS, negotiatedRows, negotiationSummary } from '../utils/negotiatedPrices';
import { exportNegotiatedToExcel } from '../utils/bidderAuditExcel';
import { formatSheetDate } from '../utils/orderStatus';
import { OfficialText } from './OfficialText';
import { NegotiationModal } from './modals/NegotiationModal';

interface NegotiationCardProps {
  project: TenderProject;
  bidder: Bidder;
  onSave: (bidderId: string, input: Omit<Negotiation, 'fromAmount' | 'basisKey' | 'recordedAt'>) => string | null;
  onDelete: (bidderId: string) => string | null;
  onDirtyChange: (dirty: boolean) => void;
}

const button = 'text-xs sm:text-sm font-bold px-4 py-2 rounded-xl cursor-pointer transition disabled:opacity-50 disabled:cursor-not-allowed';
const th = 'border border-slate-300 p-2 text-center';
const td = 'border border-slate-200 p-2 text-center';

// «بعد التفاوض»: لجنة المراجعة هي التي تفاوض، والنظام يسجل المبلغ الذي أقرّته ويحسب جدول الأسعار الجديد (لا يُطبع)
export const NegotiationCard: React.FC<NegotiationCardProps> = ({ project, bidder, onSave, onDelete, onDirtyChange }) => {
  const [editing, setEditing] = useState(false);
  const [open, setOpen] = useState(false);
  const record = bidder.negotiation;
  const summary = negotiationSummary(project, bidder);
  const table = record ? negotiatedRows(bidder, record.amount, record.basis) : null;
  const threshold = exclusionThresholdOf(project);
  const approval = summary ? budgetApprovalNote(project.budgetType, summary.newDeviation) : null;
  const tableId = `negotiated-table-${bidder.id}`;
  const money = (v: number) => <bdi dir="ltr" className="font-mono">{formatCurrency(v, project.currency)}</bdi>;

  return (
    <section className="no-print print:hidden bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-3">
      <h3 className="text-sm sm:text-base font-black text-slate-800">بعد التفاوض</h3>
      <div className="text-xs font-bold text-slate-600 leading-relaxed">
        تتفاوض لجنة المراجعة مع صاحب العطاء (<bdi>{bidder.name}</bdi>)، ويسجل النظام المبلغ النهائي الذي أقرّته ويحسب جدول الأسعار الجديد.
        <OfficialText legalKey="art16_2_y" />
      </div>

      {!record || !summary || !table ? (
        <button type="button" onClick={() => setEditing(true)} className={`${button} bg-slate-700 hover:bg-slate-800 text-white`}>
          تسجيل المبلغ المخفّض
        </button>
      ) : (
        <>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-2 text-sm font-bold text-slate-900">
            {[
              { label: 'مبلغ العطاء قبل التفاوض', value: money(bidder.totals.totalBidderAmount) },
              { label: 'المبلغ بعد التخفيض', value: money(record.amount) },
              { label: 'التخفيض', value: <>{money(summary.reduction)} (<bdi dir="ltr">{formatPercent(summary.reductionPercent, 2).replace('+', '')}</bdi>)</> },
              { label: 'الانحراف الجديد عن التخمينية', value: <bdi dir="ltr" className="font-mono">{formatPercent(summary.newDeviation, 2, threshold)}</bdi> }
            ].map(({ label, value }) => (
              <div key={label} className="rounded-xl bg-slate-50 border border-slate-200 p-3">
                <dt className="text-xs text-slate-600">{label}</dt>
                <dd className="mt-1">{value}</dd>
              </div>
            ))}
          </dl>
          <p className="text-xs font-bold text-slate-700">
            أساس الأسعار: {NEGOTIATION_BASIS_LABELS[record.basis]}
            {record.letterNo && <> — كتاب لجنة المراجعة <bdi>{record.letterNo}</bdi></>}
            {record.letterDate && <> — بتاريخ <bdi>{formatSheetDate(record.letterDate)}</bdi></>}
          </p>
          {approval?.kind === 'note' && (
            <div className="text-xs font-bold text-slate-700">{approval.text}<OfficialText legalKey={approval.ref} /></div>
          )}
          {approval?.kind === 'missing' && (
            <p className="text-xs font-bold text-amber-700">حدّد نوع الموازنة في إعدادات المناقصة لتظهر الموافقة المطلوبة.</p>
          )}
          {summary.stillExcluded && (
            <div className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              الانحراف الجديد ما زال فوق حد الاستبعاد (المادة 20/أولاً).<OfficialText legalKey="art20_1" />
            </div>
          )}
          {summary.belowLimit && (
            <div className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              صار المبلغ أقل من الكلفة التخمينية بأكثر من حد الاستبعاد (ضوابط رقم (4) سادساً/5).<OfficialText legalKey="ann4_6_5" />
            </div>
          )}
          {summary.stale && (
            <p role="status" className="text-xs font-bold text-rose-800 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2">
              {Math.abs(record.fromAmount - bidder.totals.totalBidderAmount) >= 0.005
                ? <>تغيّر مبلغ العطاء بعد تسجيل التخفيض (كان {money(record.fromAmount)})</>
                : 'تغيّرت أسعار الأساس بعد تسجيل التخفيض، فتغيّر توزيع الجدول وإن بقي مجموعه'}: لا يُصدَّر الجدول حتى يُعاد الحفظ من «تعديل».
            </p>
          )}
          {table.residual !== 0 && (
            <p className="text-xs font-bold text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
              فرق تقريب باقٍ لم يُسوَّ: <bdi dir="ltr">{formatNumber(table.residual, 2)}</bdi>
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" aria-expanded={open} aria-controls={tableId} onClick={() => setOpen(!open)} className={`${button} bg-slate-700 hover:bg-slate-800 text-white`}>
              {open ? 'إخفاء الجدول' : 'عرض الجدول'}
            </button>
            <button type="button" disabled={summary.stale} onClick={() => exportNegotiatedToExcel(project, bidder)} className={`${button} bg-emerald-700 hover:bg-emerald-800 text-white`}>
              تصدير الجدول (Excel)
            </button>
            <button type="button" onClick={() => setEditing(true)} className={`${button} border border-slate-300 text-slate-700 hover:bg-slate-100`}>
              تعديل
            </button>
            <button
              type="button"
              onClick={() => { if (window.confirm(`حذف تسجيل تخفيض التفاوض لعطاء (${bidder.name})؟`)) onDelete(bidder.id); }}
              className={`${button} border border-rose-200 text-rose-700 hover:bg-rose-50`}
            >
              حذف
            </button>
          </div>
          <div
            id={tableId}
            hidden={!open}
            tabIndex={0}
            role="region"
            aria-label={`الجدول بعد التفاوض لعطاء ${bidder.name}`}
            className="overflow-x-auto rounded-xl border border-slate-200 bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
          >
            <table className="w-full min-w-[620px] text-xs text-right border-collapse">
              <caption className="sr-only">الجدول بعد التفاوض لعطاء {bidder.name}</caption>
              <thead className="bg-slate-100 font-bold">
                <tr>
                  <th scope="col" className={`${th} w-10`}>ت</th>
                  <th scope="col" className="border border-slate-300 p-2 text-right">الوصف</th>
                  <th scope="col" className={th}>الكمية</th>
                  <th scope="col" className={th}>المفرد قبل التفاوض</th>
                  <th scope="col" className={th}>المفرد الجديد</th>
                  <th scope="col" className={th}>المبلغ الجديد</th>
                </tr>
              </thead>
              <tbody>
                {table.rows.map(({ item, dash, before, unit, total }) => (
                  <tr key={item.id}>
                    <td className={`${td} font-bold`}>{item.itemNo}</td>
                    <td className="border border-slate-200 p-2 text-slate-800">{item.description}</td>
                    <td className={`${td} whitespace-nowrap`}>{formatNumber(item.quantity)}</td>
                    <td className={`${td} whitespace-nowrap`}>{dash ? '—' : formatNumber(before, 2)}</td>
                    <td className={`${td} whitespace-nowrap`}>{dash ? '—' : formatNumber(unit, 2)}</td>
                    <td className={`${td} whitespace-nowrap font-bold`}>{dash ? '—' : formatNumber(total, 2)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-50 font-black">
                <tr>
                  <th scope="row" className={th} colSpan={5}>المجموع</th>
                  <td className={`${th} whitespace-nowrap`}>{formatNumber(table.sum, 2)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}

      {editing && (
        <NegotiationModal
          project={project}
          bidder={bidder}
          onSave={onSave}
          onClose={() => setEditing(false)}
          onDirtyChange={onDirtyChange}
        />
      )}
    </section>
  );
};
