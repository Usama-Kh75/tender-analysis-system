import { reviewCommitteeName } from '../utils/orderStatus';
import React, { useEffect, useId, useState } from 'react';
import type { Bidder, TenderProject } from '../types/tender';
import { reducedOfferTargets, type ReducedOfferLetter } from '../utils/reducedOffer';
import { OfficialText } from './OfficialText';

interface ReducedOfferCardProps {
  project: TenderProject;
  /** صاحب التوصية (الافتراضي في القائمة)؛ بغيره «اختر…» */
  defaultBidder?: Bidder;
  /** true إن استُلم */
  onReceive: (bidderId: string, letter: ReducedOfferLetter) => boolean;
  /** كتاب مكتوب لم يُستعمل بعد (يمنع التحديث) */
  onDirtyChange: (dirty: boolean) => void;
}

const field = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none';
const label = 'block text-xs font-bold text-slate-700 mb-1';

// «عرض مخفّض بعد التفاوض»: لا يُطبع
export const ReducedOfferCard: React.FC<ReducedOfferCardProps> = ({ project, defaultBidder, onReceive, onDirtyChange }) => {
  const [bidderId, setBidderId] = useState(defaultBidder?.id ?? '');
  const [letterNo, setLetterNo] = useState('');
  const [letterDate, setLetterDate] = useState('');
  const targets = reducedOfferTargets(project);
  // من خرج من القائمة لا يُستبدل به غيره بصمت
  const bidder = targets.find(b => b.id === bidderId);
  const headingId = useId();
  const dirty = !!letterNo.trim() || !!letterDate;

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!bidder) return;
    if (!window.confirm(`استلام العرض المخفّض من (${bidder.name})؟\nتُحفظ أسعاره السابقة وتُصفَّر خانات السعر لإدخال العرض الجديد، ويُعاد اختيار الترسية.`)) return;
    // البطاقة قد تبقى مكانها (تبويب العطاءات) لاستلام عرض مجهز آخر، فتُفرَّغ حقول الكتاب
    if (onReceive(bidder.id, { letterNo, letterDate: letterDate || undefined })) {
      setLetterNo('');
      setLetterDate('');
    }
  };

  return (
    <section id="reduced-offer-card" tabIndex={-1} aria-labelledby={headingId} className="no-print print:hidden bg-white rounded-3xl border border-slate-200 shadow-sm p-5 space-y-3">
      <h3 id={headingId} className="text-sm sm:text-base font-black text-slate-800">عرض مخفّض بعد التفاوض</h3>
      <div className="text-xs font-bold text-slate-600 leading-relaxed">
        التفاوض من عمل {reviewCommitteeName()}، والمجهز هو من يقدّم العرض المخفّض. تدقّقه اللجنة كأنه أول تقديم.
        <OfficialText legalKey="art16_2_y" />
      </div>
      <p className="text-xs font-semibold text-slate-600">عند الاستلام تُحفظ أسعاره الحالية وتُصفَّر خانات السعر لإدخال الجديد، ويُعاد اختيار الترسية.</p>
      <form onSubmit={submit} className="grid gap-3 sm:grid-cols-3 sm:items-end">
        <div>
          <label htmlFor="reduced-bidder" className={label}>المجهز</label>
          <select id="reduced-bidder" value={bidder?.id ?? ''} onChange={(e) => setBidderId(e.target.value)} className={field}>
            {!bidder && <option value="" disabled>اختر…</option>}
            {targets.map(b => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </div>
        <div>
          <label htmlFor="reduced-letter-no" className={label}>رقم الكتاب (اختياري)</label>
          <input id="reduced-letter-no" type="text" value={letterNo} onChange={(e) => setLetterNo(e.target.value)} className={field} />
        </div>
        <div>
          <label htmlFor="reduced-letter-date" className={label}>تاريخ الكتاب (اختياري)</label>
          <input id="reduced-letter-date" type="date" value={letterDate} onChange={(e) => setLetterDate(e.target.value)} className={field} />
        </div>
        <div className="sm:col-span-3">
          <button type="submit" disabled={!bidder} className="disabled:opacity-50 disabled:cursor-not-allowed text-xs sm:text-sm font-bold px-4 py-2 rounded-xl bg-slate-700 enabled:hover:bg-slate-800 text-white cursor-pointer transition">
            استلام العرض المخفّض وإدخاله
          </button>
        </div>
      </form>
    </section>
  );
};
