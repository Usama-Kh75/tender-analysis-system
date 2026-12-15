import React from 'react';
import { Inbox } from 'lucide-react';

interface NoBidsCardProps {
  onOpenSettings: () => void;
}

/** تبويب العطاءات لمناقصة لم ترد فيها عطاءات: لا كلفة ولا جدول يُدخل، والتوصية بإعادة الإعلان في «الدراسة والتوصية» (المادة 20/ثانياً) */
export const NoBidsCard: React.FC<NoBidsCardProps> = ({ onOpenSettings }) => (
  <section aria-labelledby="no-bids-heading" className="no-print mb-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
    <div className="flex items-start gap-3">
      <div className="p-2 bg-slate-100 text-slate-500 rounded-lg" aria-hidden="true"><Inbox className="w-5 h-5" /></div>
      <div className="flex-1">
        <h2 id="no-bids-heading" className="text-sm font-black text-slate-900">لم ترد عطاءات في هذه المناقصة</h2>
        <p className="mt-1 text-xs text-slate-600 leading-relaxed">
          سُجّل عدد العطاءات المستلمة (0) في معلومات المناقصة، فلا كلفة تخمينية ولا جدول يُدخل، والتوصية بإعادة الإعلان في «الدراسة والتوصية».
        </p>
        <button
          type="button"
          onClick={onOpenSettings}
          className="mt-3 px-3 py-1.5 text-xs font-bold text-slate-700 border border-slate-300 hover:bg-slate-50 rounded-lg cursor-pointer"
        >
          تعديل معلومات المناقصة
        </button>
      </div>
    </div>
  </section>
);
