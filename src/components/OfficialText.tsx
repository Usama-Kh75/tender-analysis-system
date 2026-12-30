import React, { useId, useState } from 'react';
import { LEGAL_TEXTS, type LegalKey } from '../utils/legalTexts';

// «النص الرسمي» للمادة المذكورة في بطاقة: يبقى النص في الصفحة مخفياً ليشير إليه aria-controls دائماً (عرض فقط، لا يُطبع)
export const OfficialText: React.FC<{ legalKey: LegalKey; text?: string }> = ({ legalKey, text = 'النص الرسمي' }) => {
  const [on, setOn] = useState(false);
  const id = useId();
  const t = LEGAL_TEXTS[legalKey];
  return (
    <>
      {' '}
      <button
        type="button"
        aria-expanded={on}
        aria-controls={id}
        aria-label={`${on ? 'إخفاء' : 'عرض'} النص الرسمي لـ ${t.label}`}
        onClick={() => setOn(!on)}
        className="no-print print:hidden font-bold text-indigo-800 underline cursor-pointer rounded whitespace-nowrap focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-700"
      >
        {on ? 'إخفاء النص' : text}
      </button>
      <blockquote id={id} hidden={!on} className="no-print print:hidden mt-1 rounded-lg border border-indigo-100 bg-white px-3 py-2 leading-relaxed text-slate-700 font-normal">
        «{t.text}» (ص {t.page})
      </blockquote>
    </>
  );
};
