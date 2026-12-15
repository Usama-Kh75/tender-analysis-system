import React from 'react';
import { Inbox } from 'lucide-react';

interface NoBidsCardProps {
  /** عطاء واحد في الإعلان الأول لا يُكشف سعره (المادة 20/ثانياً)، لا «لم ترد عطاءات» */
  single?: boolean;
  onOpenSettings: () => void;
  /** طلب اللجنة إدخال سعر العطاء الواحد وتحليله (للعطاء الواحد وحده) */
  onAnalyse?: () => void;
}

/** تبويب العطاءات لمناقصة لم ترد فيها عطاءات: لا كلفة ولا جدول يُدخل، والتوصية بإعادة الإعلان في «الدراسة والتوصية» (المادة 20/ثانياً) */
export const NoBidsCard: React.FC<NoBidsCardProps> = ({ single = false, onOpenSettings, onAnalyse }) => (
  <section aria-labelledby="no-bids-heading" className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
    <div className="flex items-start gap-3">
      <div className="p-2 bg-slate-100 text-slate-500 rounded-lg" aria-hidden="true"><Inbox className="w-5 h-5" /></div>
      <div className="flex-1">
        <h2 id="no-bids-heading" className="text-sm font-black text-slate-900">{single ? 'ورد عطاء واحد في الإعلان الأول' : 'لم ترد عطاءات في هذه المناقصة'}</h2>
        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
          {single
            ? 'سُجّل عدد العطاءات المستلمة (1) والإعلان الأول في معلومات المناقصة، فلا يُكشف سعر العطاء ولا يُحلَّل، ولا كلفة تخمينية ولا جدول يُدخل، والتوصية بإعادة الإعلان في «الدراسة والتوصية».'
            : 'سُجّل عدد العطاءات المستلمة (0) في معلومات المناقصة، فلا كلفة تخمينية ولا جدول يُدخل، والتوصية بإعادة الإعلان في «الدراسة والتوصية».'}
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onOpenSettings}
            className="px-3 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
          >
            تعديل معلومات المناقصة
          </button>
          {single && onAnalyse && (
            <button
              type="button"
              onClick={() => { if (window.confirm('سيُكشف سعر العطاء الواحد ويُحلَّل كسائر العطاءات، وتتوقف توصية إعادة الإعلان لورود عطاء واحد. هل تطلب اللجنة إدخال السعر؟')) onAnalyse(); }}
              className="px-3 py-1.5 text-xs font-bold text-amber-800 border border-amber-300 bg-amber-50 hover:bg-amber-100 rounded-lg cursor-pointer"
            >
              إدخال سعر العطاء وتحليله بطلب اللجنة
            </button>
          )}
        </div>
      </div>
    </div>
  </section>
);

/** تبويب العطاءات حين طلبت اللجنة تحليل العطاء الواحد: تنبيه بأن الأصل غير ذلك، وزر للعودة إليه (المبالغ المدخلة تبقى محفوظة غير معروضة) */
export const SingleBidAnalysisNote: React.FC<{ onRevert: () => void }> = ({ onRevert }) => (
  <div role="status" className="no-print mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
    <span>ورد عطاء واحد في الإعلان الأول، وسعره يُحلَّل بطلب اللجنة (الأصل أن لا يُكشف ولا يُحلَّل، والتوصية إعادة الإعلان).</span>
    <button
      type="button"
      onClick={() => { if (window.confirm('يعود العطاء الواحد إلى الأصل: لا يُكشف سعره ولا يُحلَّل، والتوصية إعادة الإعلان. تبقى المبالغ المدخلة محفوظة غير معروضة. هل تعود؟')) onRevert(); }}
      className="px-3 py-1 font-bold text-amber-900 border border-amber-300 bg-white hover:bg-amber-100 rounded-lg cursor-pointer"
    >
      إعادة الإخفاء وعدم التحليل
    </button>
  </div>
);
