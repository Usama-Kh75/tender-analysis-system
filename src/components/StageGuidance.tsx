import React, { useState } from 'react';
import { Scale } from 'lucide-react';
import type { TenderProject } from '../types/tender';
import { stageGuidance } from '../utils/stageGuidance';
import { LEGAL_TEXTS, type LegalKey } from '../utils/legalTexts';

// «ما تقرره التعليمات»: المواد المنطبقة في المرحلة المفتوحة، فوق «الخطوة التالية» فيمهّد لها.
// لونه النيلي للتعليمات وحدها: الكهرماني للعمل المعلّق، والأزرق للتبويب المفتوح. عرض فقط، ولا يُطبع.
// كان بطاقة مطوية، فقال أسامة (2026-11-18): «ربما لا تنتبه إليه اللجنة» ففُتح دائماً. ثم في 2026-12-23
// صار سطراً ظاهراً بأول حكم وعدد الأحكام بدل الصندوق المفتوح، لأن الجدول كان خارج الشاشة.
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700';

const Body: React.FC<{ project: TenderProject; tab: string; open: boolean; onToggle: () => void }> = ({ project, tab, open, onToggle }) => {
  const [shown, setShown] = useState<LegalKey | null>(null);
  const items = stageGuidance(project, tab);
  if (items.length === 0) return null;
  const single = items.length === 1;

  // الحكم ومادته وزر «النص الرسمي»، ثم النص نفسه
  const clause = ({ key, ruling }: (typeof items)[number]) => {
    const t = LEGAL_TEXTS[key];
    const on = shown === key;
    return (
      <>
        <span className="font-semibold">{ruling}</span>{' '}
        <span className="text-indigo-800">({t.label})</span>{' '}
        <button
          type="button"
          aria-expanded={on}
          aria-controls={`legal-text-${key}`}
          aria-label={`${on ? 'إخفاء' : 'عرض'} النص الرسمي لـ ${t.label}`}
          onClick={() => setShown(on ? null : key)}
          className={`font-bold text-indigo-800 underline cursor-pointer rounded whitespace-nowrap ${focus}`}
        >
          {on ? 'إخفاء النص' : 'النص الرسمي'}
        </button>
        {/* النص يبقى في الصفحة مخفياً ليشير إليه aria-controls دائماً */}
        <blockquote id={`legal-text-${key}`} hidden={!on} className="mt-1 rounded-lg border border-indigo-100 bg-white px-3 py-2 leading-relaxed text-slate-700">
          «{t.text}» (ص {t.page})
        </blockquote>
      </>
    );
  };

  const heading = (
    <h2 id="stage-guidance-title" className={`${single ? 'inline-flex align-middle' : 'flex shrink-0'} items-center gap-1.5 text-sm font-black text-indigo-900`}>
      <Scale aria-hidden="true" className="w-4 h-4 shrink-0" />
      ما تقرره التعليمات{single ? ':' : ` (${items.length}):`}
    </h2>
  );

  return (
    <section aria-labelledby="stage-guidance-title" className="no-print print:hidden mt-2 rounded-xl border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs text-indigo-950">
      {single ? (
        <div className="leading-relaxed">
          {heading}{' '}
          {clause(items[0])}
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            {heading}
            {!open && <span className="order-last sm:order-none min-w-0 flex-1 basis-full sm:basis-40 leading-relaxed font-semibold">{items[0].ruling}</span>}
            <button
              type="button"
              aria-expanded={open}
              aria-controls="stage-guidance-list"
              onClick={onToggle}
              className={`ms-auto shrink-0 font-bold text-indigo-800 underline cursor-pointer rounded ${focus}`}
            >
              {open ? 'إخفاء القائمة' : 'عرض الكل'}
            </button>
          </div>
          <ul id="stage-guidance-list" hidden={!open} className="mt-1.5 space-y-1.5 list-disc ps-5 marker:text-indigo-700">
            {items.map(item => (
              <li key={item.key} className="leading-relaxed">{clause(item)}</li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
};

// المفتاح يطوي النصوص المفتوحة عند تبديل المناقصة أو التبويب، وحالة «عرض الكل» خارجه فتبقى ما دامت الصفحة مفتوحة
export const StageGuidance: React.FC<{ project: TenderProject; activeTab: string }> = ({ project, activeTab }) => {
  const [open, setOpen] = useState(false);
  return <Body key={`${project.id}-${activeTab}`} project={project} tab={activeTab} open={open} onToggle={() => setOpen(o => !o)} />;
};
