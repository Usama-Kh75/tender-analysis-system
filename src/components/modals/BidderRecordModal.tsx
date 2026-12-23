import React, { useRef, useState } from 'react';
import { X } from 'lucide-react';
import type { TenderProject } from '../../types/tender';
import { useDialogFocus } from '../../app/useDialogFocus';
import { bidderRecord } from '../../utils/bidderRecord';
import { asSubmitted } from '../../utils/bidderAuditEngine';
import { formatNumber } from '../../utils/calculations';
import { displayDateTime } from '../../utils/localDate';

interface Props {
  project: TenderProject;
  bidderId: string;
  onClose: () => void;
}

const num = (v: number) => formatNumber(v, Number.isInteger(v) ? 0 : 2);

// «سجل العطاء»: أخطاء المجهز كما قدّم عطاءه، وكل تعديل جرى عليه بعد ذلك. عرض فقط
export const BidderRecordModal: React.FC<Props> = ({ project, bidderId, onClose }) => {
  const [tab, setTab] = useState<'errors' | 'changes'>('errors');
  const ref = useRef<HTMLDivElement>(null);
  useDialogFocus(ref, { active: true, onEscape: onClose });

  const bidder = project.bidders.find(b => b.id === bidderId);
  const record = bidderRecord(project, bidderId);
  if (!bidder || !record) return null;
  const { errors, unpriced, sumGap, changes } = record;
  const pending = errors.filter(e => e.state === 'pending').length;
  const tabs = [
    ['errors', `أخطاؤه كما قدّم عطاءه (${errors.length + (sumGap ? 1 : 0)})`],
    ['changes', `التعديلات على العطاء (${changes.length})`]
  ] as const;

  return (
    <div ref={ref} className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 no-print"
      role="dialog" aria-modal="true" aria-labelledby="bidder-record-title">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-3xl max-h-[85vh] flex flex-col overflow-hidden">
        <div className="p-4 bg-slate-900 text-white flex items-center justify-between gap-3">
          <h2 id="bidder-record-title" className="text-base sm:text-lg font-bold min-w-0 break-words [overflow-wrap:anywhere]">
            سجل العطاء: <bdi>{bidder.name}</bdi>
          </h2>
          <button type="button" onClick={onClose} aria-label="إغلاق" className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-3 bg-slate-100 border-b border-slate-200 flex gap-1.5 flex-wrap" role="group" aria-label="قسم السجل">
          {tabs.map(([value, label]) => (
            <button key={value} type="button" onClick={() => setTab(value)} aria-pressed={tab === value}
              className={`px-3 py-1.5 rounded-xl text-xs font-black transition cursor-pointer border ${
                tab === value ? 'bg-slate-800 text-white border-slate-900' : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
              }`}>
              {label}
            </button>
          ))}
        </div>

        {/* key: كل قسم يبدأ من أعلاه */}
        <div key={tab} className="flex-1 overflow-y-auto p-4 bg-slate-50 space-y-3">
          {tab === 'errors' ? (
            <>
              {errors.length === 0 && !sumGap && (
                <p className="text-center py-10 text-slate-500 text-sm">لا خطأ ضرب ولا تعارض تفقيط ولا خطأ جمع في هذا العطاء</p>
              )}
              {pending > 0 && (
                <p className="text-xs font-bold text-amber-800">بانتظار قرار اللجنة: {pending} من {errors.length}</p>
              )}
              {sumGap && (
                <div className="bg-white rounded-xl p-3.5 border border-rose-300">
                  <div className="text-xs font-black text-rose-800">خطأ جمع</div>
                  <p className="text-xs text-slate-700 mt-1">
                    كتب المجهز الإجمالي <bdi className="font-mono font-bold">{num(sumGap.stated)}</bdi>، ومجموع فقراته كما دوّنها{' '}
                    <bdi className="font-mono font-bold">{num(sumGap.items)}</bdi>. الفرق <bdi className="font-mono font-bold">{num(Math.abs(sumGap.diff))}</bdi>.
                  </p>
                </div>
              )}
              {errors.map(({ item, defects, explanation, state, unitAfter }, i) => {
                const was = asSubmitted(item);
                return (
                  <div key={`${item.id}-${i}`} className="bg-white rounded-xl p-3.5 border border-slate-200">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="bg-slate-100 text-slate-700 text-[11px] font-mono font-bold px-1.5 py-0.5 rounded">فقرة {item.itemNo}</span>
                      <span className="text-xs font-black text-rose-800">{defects.join(' + ')}</span>
                      <span className={`text-[11px] font-black rounded-full px-2 py-0.5 border ${
                        state === 'corrected' ? 'text-emerald-800 bg-emerald-50 border-emerald-300' : 'text-amber-800 bg-amber-50 border-amber-300'
                      }`}>
                        {state === 'corrected' ? '✓ صحّحتها اللجنة' : 'بانتظار قرار اللجنة'}
                      </span>
                    </div>
                    <p className="text-xs font-bold text-slate-900 mt-1.5" dir="auto">{item.description}</p>
                    <p className="text-xs text-slate-600 mt-1">{explanation}</p>
                    {state === 'corrected' && (
                      <p className="text-xs text-slate-700 mt-2 bg-emerald-50/60 border border-emerald-100 rounded-lg px-2 py-1.5">
                        بعد التصحيح: سعر المفرد <bdi className="font-mono font-bold">{num(unitAfter)}</bdi>
                        {Math.abs(unitAfter - was.unit) > 0.01 && was.unit > 0 && <> (كان <bdi className="font-mono">{num(was.unit)}</bdi>)</>}
                        ، ومبلغ الفقرة <bdi className="font-mono font-bold">{num(item.bidderTotal)}</bdi>
                        {Math.abs(item.bidderTotal - was.total) > 0.01 && <> (كان <bdi className="font-mono">{num(was.total)}</bdi>)</>}
                        {item.originalWrittenText !== undefined && <>، والتفقيط المعتمد «{item.writtenText}» (كتب المجهز «{item.originalWrittenText}»)</>}
                      </p>
                    )}
                  </div>
                );
              })}
              {unpriced.length > 0 && (
                <div className="bg-white rounded-xl p-3.5 border border-slate-200">
                  <div className="text-xs font-black text-slate-700">فقرات لم يسعّرها ({unpriced.length}) — ليست أخطاء (المادة 10/أولاً/ط)</div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">{unpriced.map(i => i.itemNo).join('، ')}</p>
                </div>
              )}
            </>
          ) : changes.length === 0 ? (
            <p className="text-center py-10 text-slate-500 text-sm">لا تعديلات مسجلة على هذا العطاء</p>
          ) : (
            changes.map(({ log, shared }) => (
              <div key={log.id} className="bg-white rounded-xl p-3 border border-slate-200">
                <div className="flex items-baseline justify-between gap-3 flex-wrap">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900 text-xs">{log.action}</span>
                    {shared && (
                      <span className="text-[10px] font-black text-slate-700 bg-slate-100 border border-slate-300 rounded-full px-2 py-0.5">يسري على كل المجهزين</span>
                    )}
                  </div>
                  <time className="text-[11px] text-slate-500 font-mono" dateTime={log.timestamp}>
                    {displayDateTime(log.timestamp)}
                  </time>
                </div>
                <p className="text-xs text-slate-600 mt-1">{log.details}</p>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
