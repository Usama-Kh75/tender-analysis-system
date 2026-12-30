import React from 'react';
import { returnedNotice, stageStep, type NextStepAction } from '../utils/tenderPath';
import type { TenderProject } from '../types/tender';

interface NextStepBarProps {
  project: TenderProject;
  onGo: (a: NextStepAction) => void;
  /** التبويب المفتوح: يُعرض نص خطوة مرحلته وأزرارها وحدها (stageStep) */
  activeTab?: string;
  /** المجهز المعروض في الجدول (يحدد صياغة خطوة التدقيق في تبويب العطاءات) */
  activeBidderId?: string;
}

// «الخطوة التالية» تحت عنوان المناقصة: خطوة واحدة تُستنتج من حالة المناقصة ولا يُخزَّن شيء.
// الكهرماني لعمل معلّق (الكلفة، التدقيق، العطاءات)، والحيادي لما بعده (التوصية، المحضر).
export const NextStepBar: React.FC<NextStepBarProps> = ({ project, onGo, activeTab, activeBidderId }) => {
  // خطوة مرحلة التبويب المفتوح وحدها، بنصها وأزرارها (stageStep)
  const step = stageStep(project, activeTab, activeBidderId);
  // الإعادة من لجنة المصادقة على الإحالة تُذكر فوق خطوة تبويبي العطاءات والدراسة ولا تحل محلها (تبويب المحضر خطوته هي)
  const returned = activeTab === 'report' ? null : returnedNotice(project);
  const notice = returned && (
    <div className="mt-2 rounded-xl border border-amber-200 bg-amber-50 text-amber-900 px-3 py-1.5 text-xs font-bold wrap-break-word no-print print:hidden">{returned}</div>
  );
  if (!step) return notice || null;
  const pendingWork = step.kind === 'estimate' || step.kind === 'audit' || step.kind === 'bids';
  const tone = pendingWork
    ? 'bg-amber-50 border-amber-200 text-amber-900'
    : 'bg-slate-50 border-slate-200 text-slate-700';
  const btn = pendingWork
    ? 'bg-amber-700 hover:bg-amber-800 text-white'
    : 'bg-slate-700 hover:bg-slate-800 text-white';
  const actions = step.actions;
  const className = `mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-xl border px-3 py-1.5 text-xs ${tone}`;
  const content = (
    <>
      <span className="font-bold min-w-0 grow basis-60">{step.text}</span>
      {actions.length > 0 && (
        <span className="flex shrink-0 items-center gap-2">
          {actions.map(a => (
            <button
              type="button"
              key={a.label}
              onClick={() => onGo(a)}
              // الاستيراد وعرض الموقف يفتحان نافذة، وبقية الأهداف تنقل داخل الصفحة أو بين التبويبات
              aria-haspopup={a.target === 'importEstimate' || a.target === 'status' ? 'dialog' : undefined}
              className={`font-bold whitespace-nowrap px-3 py-1.5 rounded-lg cursor-pointer transition ${btn}`}
            >
              {a.label}
            </button>
          ))}
        </span>
      )}
    </>
  );
  return (
    <>
      {notice}
      {actions.length > 0
        ? <nav aria-label="الخطوة التالية" className={className}>{content}</nav>
        : <div className={className}>{content}</div>}
    </>
  );
};
