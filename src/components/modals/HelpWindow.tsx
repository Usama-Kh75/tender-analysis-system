import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { HelpCircle, X } from 'lucide-react';
import { HELP_TOPICS, helpTopicForTab, type HelpTask } from '../../help/helpTopics';
import { versionLabel } from '../../changelog';
import { useDialogFocus } from '../../app/useDialogFocus';
import type { MainTab } from '../../resume';

// أسماء الأزرار والتبويبات بين «» غامقة
const rich = (text: string): React.ReactNode =>
  text.split(/(«[^»]+»)/).map((part, i) => (i % 2 ? <b key={i} className="font-black text-slate-900">{part}</b> : part));

const Answer: React.FC<{ task: HelpTask }> = ({ task }) => (
  <section className="space-y-1">
    <h4 className="text-sm font-black text-slate-900">{rich(task.q)}</h4>
    {task.a && <p>{rich(task.a)}</p>}
    {task.steps && <ol className="list-decimal pr-5 space-y-0.5">{task.steps.map((s, i) => <li key={i}>{rich(s)}</li>)}</ol>}
    {task.list && <ul className="list-disc pr-5 space-y-0.5">{task.list.map((s, i) => <li key={i}>{rich(s)}</li>)}</ul>}
  </section>
);

interface HelpWindowProps {
  /** التبويب المفتوح فتُفتح النافذة على موضوعه؛ غيابه (شاشة البداية) على الأول */
  tab?: MainTab;
  /** «افتح التبويب»؛ غيابه (شاشة البداية) يخفي الزر */
  onOpenTab?: (tab: MainTab) => void;
  onClose: () => void;
}

/** «مساعدة»: نصوص ثابتة من help/helpTopics.ts، بلا إنترنت. تُركَّب عند فتحها وحده */
export const HelpWindow: React.FC<HelpWindowProps> = ({ tab, onOpenTab, onClose }) => {
  const [topicId, setTopicId] = useState(() => helpTopicForTab(tab));
  const topic = HELP_TOPICS.find(t => t.id === topicId) ?? HELP_TOPICS[0];
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const handoffRef = useRef(false);
  useDialogFocus(dialogRef, { initialFocus: closeRef, handoff: handoffRef, onEscape: onClose });

  const show = (id: string) => { setTopicId(id); if (bodyRef.current) bodyRef.current.scrollTop = 0; };
  const openTab = (target: MainTab) => {
    handoffRef.current = true;
    onClose();
    onOpenTab?.(target);
    // بعد زوال النافذة يأخذ زر التبويب التركيز
    setTimeout(() => document.getElementById(`tab-${target}`)?.focus(), 0);
  };

  return createPortal(
    <div ref={dialogRef} className="fixed inset-0 z-[60] bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-2 sm:p-4 no-print print:hidden"
      role="dialog" aria-modal="true" aria-labelledby="help-title">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-4xl h-[88vh] flex flex-col overflow-hidden">
        <div className="p-3 sm:p-4 bg-slate-900 text-white flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/20 text-amber-300 rounded-lg"><HelpCircle className="w-5 h-5" /></div>
            <h2 id="help-title" className="text-base sm:text-lg font-bold">مساعدة</h2>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="إغلاق" className="p-1.5 max-sm:min-w-10 max-sm:min-h-10 flex items-center justify-center text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* على الهاتف قائمة اختيار بدل العمود */}
        <div className="sm:hidden p-2 border-b border-slate-200">
          <select value={topic.id} onChange={(e) => show(e.target.value)} aria-label="الموضوع" className="w-full bg-white border border-slate-300 rounded-lg px-2 py-2 text-sm font-bold">
            {HELP_TOPICS.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
        </div>

        <div className="flex-1 min-h-0 flex">
          <nav aria-label="مواضيع المساعدة" className="hidden sm:flex w-56 shrink-0 flex-col gap-0.5 overflow-y-auto border-l border-slate-200 bg-slate-50 p-2">
            {HELP_TOPICS.map(t => (
              <button key={t.id} type="button" aria-current={t.id === topic.id ? 'true' : undefined} onClick={() => show(t.id)}
                className={`text-start text-sm font-bold rounded-lg px-3 py-2 cursor-pointer ${t.id === topic.id ? 'bg-slate-900 text-white' : 'text-slate-700 hover:bg-slate-200'}`}>
                <span aria-hidden="true">{t.icon}</span> {t.label}
              </button>
            ))}
          </nav>
          <div ref={bodyRef} className="flex-1 min-w-0 overflow-y-auto p-4 sm:p-5 space-y-4 text-sm leading-relaxed text-slate-700" tabIndex={0} role="region" aria-label={topic.label}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-black text-slate-900"><span aria-hidden="true">{topic.icon}</span> {topic.label}</h3>
              {topic.tab && onOpenTab && (
                <button type="button" onClick={() => openTab(topic.tab!)} className="text-xs font-black px-3 py-1.5 max-sm:min-h-10 rounded-lg bg-slate-700 hover:bg-slate-800 text-white cursor-pointer">
                  افتح التبويب
                </button>
              )}
            </div>
            <p className="font-semibold text-slate-600">{rich(topic.lead)}</p>
            {topic.tasks.map(t => <Answer key={t.q} task={t} />)}
            {topic.about && (
              <dl className="border-t border-slate-200 pt-3 space-y-1">
                <div className="flex gap-2"><dt className="font-bold">التوقيع:</dt><dd className="font-black text-slate-900">إعداد المهندس أسامة خليل هاشم</dd></div>
                <div className="flex gap-2"><dt className="font-bold">الإصدار:</dt><dd><bdi dir="ltr">{versionLabel()}</bdi></dd></div>
              </dl>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
