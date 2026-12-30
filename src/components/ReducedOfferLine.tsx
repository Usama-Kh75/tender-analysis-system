import React from 'react';
import type { Bidder, TenderProject } from '../types/tender';
import { formatCurrency, formatNumber } from '../utils/calculations';
import { itemsCountGenitive } from '../utils/arabicCount';
import { lostPreviousRows, reducedOfferSummary } from '../utils/reducedOffer';

const SHOWN_RAISED = 10;

interface ReducedOfferLineProps {
  project: TenderProject;
  bidder: Bidder;
  onRestore: (bidderId: string) => string | null;
}

/** سطر العرض المخفّض تحت ملخص المجهز: المبلغان والفرق، وما ارتفع مفرده، و«العودة إلى العرض السابق» */
export const ReducedOfferLine: React.FC<ReducedOfferLineProps> = ({ project, bidder, onRestore }) => {
  const s = reducedOfferSummary(bidder);
  if (!s) return null;
  const money = (v: number) => <bdi className="font-mono">{formatCurrency(v, project.currency)}</bdi>;
  const amber = s.notReduced || s.raised.length > 0;

  const restore = () => {
    const { lost } = lostPreviousRows(bidder);
    const warning = lost > 0 ? `\nتنبيه: ${itemsCountGenitive(lost)} من العرض السابق لم تعد في الجدول فلا تعود أسعارها.` : '';
    if (!window.confirm(`العودة إلى العرض السابق لعطاء (${bidder.name})؟ تُحذف أسعار العرض المخفّض المُدخلة.${warning}`)) return;
    const error = onRestore(bidder.id);
    if (error) window.alert(error);
  };

  return (
    <div className={`no-print mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border px-3 py-1.5 text-xs font-bold ${amber ? 'bg-amber-50 border-amber-200 text-amber-900' : 'bg-slate-50 border-slate-200 text-slate-700'}`}>
      {s.currentTotal === null ? (
        <span>بانتظار إدخال العرض المخفّض — المبلغ السابق: {money(s.previousTotal)}، أدخله من شريط الجدول أدناه</span>
      ) : (
        <span>
          عرض مخفّض (الجولة {s.round.toLocaleString('en-US')}): من {money(s.previousTotal)} إلى {money(s.currentTotal)}
          {s.notReduced
            ? ' — تنبيه: المبلغ لم ينخفض عن العرض السابق'
            : <>، خُفّض {money(s.reduction)} (<bdi dir="ltr">{formatNumber(s.reductionPercent, 2)}%</bdi>)</>}
        </span>
      )}
      {s.raised.length > 0 && (
        <span>
          تنبيه: ارتفع مفرد {itemsCountGenitive(s.raised.length)} عن العرض السابق:{' '}
          {s.raised.slice(0, SHOWN_RAISED).map((no, i) => <React.Fragment key={i}>{i > 0 && '، '}<bdi>{no}</bdi></React.Fragment>)}
          {s.raised.length > SHOWN_RAISED && ' وغيرها'}
        </span>
      )}
      <button type="button" onClick={restore} className="ms-auto shrink-0 px-2.5 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 cursor-pointer">
        العودة إلى العرض السابق
      </button>
    </div>
  );
};
