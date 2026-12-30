import React, { useEffect, useRef, useState } from 'react';
import { Undo2, X } from 'lucide-react';

export interface UndoNotice {
  /** معرّف قيد السجل الذي يخصه الشريط */
  key: string;
  projectId: string;
  text: string;
  canUndo: boolean;
}

const HIDE_AFTER_S = 10;

// مفتاحه معرّف القيد فيبدأ العدّ من جديد مع كل إجراء. يتوقف العدّ ما دام المؤشر أو التركيز على الشريط
const Toast: React.FC<{ notice: UndoNotice; onUndo: () => void; onClose: () => void }> = ({ notice, onUndo, onClose }) => {
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const paused = hovered || focused;
  useEffect(() => {
    if (paused) return;
    // نافذة مفتوحة تغطي الشريط (كحذف مجهز من «مقارنة المجهزين»): تُعدّ الثواني التي يُرى فيها وحدها
    let seen = 0;
    const timer = window.setInterval(() => {
      if (!document.hidden && !document.querySelector('[aria-modal="true"]') && ++seen >= HIDE_AFTER_S) onClose();
    }, 1000);
    return () => window.clearInterval(timer);
  }, [paused, onClose]);
  return (
    <div
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setFocused(false); }}
      className="pointer-events-auto flex items-center gap-3 max-w-xl bg-slate-900 text-white text-xs sm:text-sm font-bold rounded-xl shadow-2xl border border-slate-700 px-3 py-2"
    >
      <span className="min-w-0 break-words">{notice.text}</span>
      {notice.canUndo && (
        <button type="button" onClick={onUndo}
          className="shrink-0 flex items-center gap-1 bg-amber-500 hover:bg-amber-400 text-slate-950 font-black px-2.5 py-1 rounded-lg cursor-pointer">
          <Undo2 className="w-3.5 h-3.5" /> تراجع
        </button>
      )}
      <button type="button" onClick={onClose} aria-label="إغلاق شريط التراجع"
        className="shrink-0 p-1 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">
        <X className="w-4 h-4" />
      </button>
    </div>
  );
};

// شريط أسفل الشاشة، طبقته تحت النوافذ (z-40 دون z-50). منطقة الإعلان ثابتة في الصفحة ليقرأ قارئ الشاشة ما يظهر فيها
export const UndoBar: React.FC<{ notice: UndoNotice | null; onUndo: () => void; onClose: () => void }> = ({ notice, onUndo, onClose }) => {
  const barRef = useRef<HTMLDivElement>(null);
  const keepFocus = useRef(false);
  // زر «تراجع» يزول بعد الضغط: من ضغطه بلوحة المفاتيح ينتقل تركيزه إلى زر الإغلاق فلا يضيع
  const undo = () => {
    keepFocus.current = !!barRef.current?.querySelector('button:focus-visible');
    onUndo();
  };
  useEffect(() => {
    if (keepFocus.current) barRef.current?.querySelector('button')?.focus();
    keepFocus.current = false;
  }, [notice?.key]);
  return (
    <div ref={barRef} role="status" className="no-print fixed inset-x-0 bottom-3 z-40 flex justify-center px-3 pointer-events-none">
      {notice && <Toast key={notice.key} notice={notice} onUndo={undo} onClose={onClose} />}
    </div>
  );
};
