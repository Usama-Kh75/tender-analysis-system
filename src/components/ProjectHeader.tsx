import React, { useEffect, useId, useRef, useState } from 'react';
import { Settings, Pencil, Lock, X } from 'lucide-react';
import type { MainTab } from '../resume';
import { TenderProject } from '../types/tender';
import { contractTypeInfo } from '../utils/contractTypes';
import { budgetTypeInfo } from '../utils/budgetTypes';
import { announcementLabel, bidCountsLabel, tenderDetailParts } from '../utils/tenderDetails';
import { statusBadgeText } from '../utils/orderStatus';
import { statusLag } from '../utils/statusLag';
import { stageStates, type NextStepAction, type StageState } from '../utils/tenderPath';
import { stageGate, type StageGap } from '../utils/stageLock';
import { itemsWithErrorsText } from '../utils/arabicCount';
import { validityAlert, validityMissing } from '../utils/bidValidity';
import { localDate, displayDate } from '../utils/localDate';
import { LEGAL_TEXTS } from '../utils/legalTexts';
import { NextStepBar } from './NextStepBar';
import { StageGuidance } from './StageGuidance';

// ثلاثة تبويبات لمراحل المناقصة الواحدة: لكل واحد سؤال واحد يظهر تحت اسمه
const TABS: { id: MainTab; label: string; question: string }[] = [
  { id: 'bids', label: 'العطاءات والتدقيق', question: 'ماذا قدّم كل مجهز؟' },
  { id: 'study', label: 'الدراسة والتوصية', question: 'من الأفضل، وبماذا توصي اللجنة؟' },
  { id: 'report', label: 'المحضر', question: 'ماذا يُثبت المحضر ويُطبع؟' }
];

// بطاقات المراحل (النموذج ب، اختيار أسامة 2026-11-18): الشريط العلوي والشارة لحال المرحلة،
// والإطار الأزرق للتبويب المفتوح، فلا يختلط الأمران. الأزرق لا يُستعمل لحال المرحلة
const STAGE_LOOK: Record<StageState, { bar: string; pill: string; mark: string; text: string }> = {
  done: { bar: 'bg-emerald-600', pill: 'bg-emerald-100 text-emerald-800', mark: '✓', text: 'مكتملة' },
  current: { bar: 'bg-amber-500', pill: 'bg-amber-100 text-amber-800', mark: '●', text: 'قيد العمل' },
  upcoming: { bar: 'bg-slate-300', pill: 'bg-slate-100 text-slate-600', mark: '○', text: 'لم تبدأ' }
};

// التبويب المقفل: قفل بدل علامة الحال (utils/stageLock.ts)
const LOCKED_LOOK = { bar: 'bg-slate-300', pill: 'bg-slate-200 text-slate-700', mark: '', text: 'مقفلة' };

/** لوحة نواقص مرحلة مقفلة؛ returnedTo حين رجعت المناقصة إلى مرحلة سابقة فأُقفل التبويب المفتوح */
export interface StageLockNotice { tab: MainTab; returnedTo?: MainTab }

const tabLabel = (id: MainTab): string => TABS.find(t => t.id === id)!.label;

// الأسماء بين «» تُعزل باتجاهها
const withIsolatedNames = (text: string): React.ReactNode =>
  text.split(/«([^»]*)»/).map((part, i) => (i % 2 ? <React.Fragment key={i}>«<bdi>{part}</bdi>»</React.Fragment> : part));

/** عنوان لوحة النواقص، ظاهراً ومعلَناً */
const lockTitle = (notice: StageLockNotice): string => notice.returnedTo
  ? `عادت المناقصة إلى مرحلة «${tabLabel(notice.returnedTo)}»، فأُقفل «${tabLabel(notice.tab)}» حتى يكتمل:`
  : `تبويب «${tabLabel(notice.tab)}» يُفتح بعد إكمال ما يأتي:`;

const StageLockPanel: React.FC<{ id: string; listId: string; notice: StageLockNotice; gaps: StageGap[]; onGo: (a: NextStepAction) => void; onClose: () => void }> = ({ id, listId, notice, gaps, onGo, onClose }) => {
  const panelRef = useRef<HTMLDivElement>(null);
  // رجوع المرحلة قد يزيل العنصر المركَّز: اللوحة تأخذ التركيز حين يضيع وحده ولا نافذة مفتوحة
  useEffect(() => {
    if (notice.returnedTo && document.activeElement === document.body && !document.querySelector('[aria-modal="true"]')) panelRef.current?.focus();
  }, [notice.returnedTo, notice.tab]);
  return (
  <div ref={panelRef} tabIndex={-1} role="group" aria-labelledby={id} className="no-print print:hidden mt-2 rounded-xl border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
    <div className="flex items-start justify-between gap-2">
      {/* الإعلان من المنطقة الثابتة في الرأس، فلا role=status هنا كي لا يُعلن مرتين */}
      <p id={id} className="font-black leading-relaxed">{lockTitle(notice)}</p>
      <button type="button" onClick={onClose} aria-label="إغلاق قائمة النواقص" className="shrink-0 w-10 h-10 -m-2 flex items-center justify-center rounded-lg hover:bg-amber-100 cursor-pointer">
        <X className="w-4 h-4" />
      </button>
    </div>
    <ul id={listId} className="mt-1 space-y-1.5">
      {gaps.map(g => (
        <li key={`${g.text}:${g.action?.bidderId ?? ''}`} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <span className="font-bold min-w-0 grow basis-52 leading-relaxed">{withIsolatedNames(g.text)}</span>
          {g.action && (
            <button
              type="button"
              onClick={() => onGo(g.action!)}
              aria-haspopup={g.action.target === 'importEstimate' ? 'dialog' : undefined}
              className="shrink-0 font-bold whitespace-nowrap px-3 py-1.5 rounded-lg cursor-pointer transition bg-amber-700 hover:bg-amber-800 text-white"
            >
              {g.action.label}
            </button>
          )}
        </li>
      ))}
    </ul>
  </div>
  );
};

interface ProjectHeaderProps {
  lockNotice: StageLockNotice | null;
  onCloseLockNotice: () => void;
  activeTab: MainTab;
  onSelectTab: (t: MainTab) => void;
  /** فقرات فيها أخطاء: شارة على تبويب العطاءات والتدقيق تختفي عند الصفر */
  pendingAudit: number;
  project: TenderProject;
  onOpenSettings: () => void;
  /** زر الموقف يفتح سجله في نافذة */
  onOpenStatus: () => void;
  onGo: (a: NextStepAction) => void;
  /** المجهز المعروض في الجدول، يمرَّر إلى شريط «الخطوة التالية» */
  activeBidderId?: string;
  /** تعديل العنوان من الرأس مباشرة */
  onRenameTitle: (title: string) => void;
  /** النص المكتوب في حقل العنوان لم يُحفظ بعد (يمنع التحديث) */
  onTitleDirtyChange: (dirty: boolean) => void;
}

// عنوان المناقصة مع تعديل مباشر: حفظ/إلغاء صريحان، Enter يحفظ وEscape يلغي. يُرسم بمفتاح معرّف المناقصة فيبدأ نظيفاً عند تبديلها
const TitleEditor: React.FC<{ title: string; onRename: (t: string) => void; onDirtyChange: (d: boolean) => void }> = ({ title, onRename, onDirtyChange }) => {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [error, setError] = useState('');
  const dirty = editing && draft !== title;
  const errorId = useId();
  // بعد الحفظ أو الإلغاء يعود التركيز إلى زر القلم (يُحذف الحقل من الصفحة فيضيع التركيز)
  const editButton = useRef<HTMLButtonElement | null>(null);
  const wasEditing = useRef(false);
  useEffect(() => {
    if (wasEditing.current && !editing) editButton.current?.focus();
    wasEditing.current = editing;
  }, [editing]);
  useEffect(() => {
    onDirtyChange(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);

  const save = () => {
    const next = draft.trim();
    if (!next) { setError('عنوان المناقصة لا يكون فارغاً'); return; }
    if (next !== title) onRename(next);
    setEditing(false);
    setError('');
  };
  const cancel = () => { setEditing(false); setError(''); };

  if (!editing) {
    return (
      <div className="flex items-start gap-2">
        <h1 className="min-w-0 break-words text-lg sm:text-xl font-black text-slate-900 tracking-tight">{title}</h1>
        <button
          ref={editButton}
          type="button"
          onClick={() => { setDraft(title); setError(''); setEditing(true); }}
          className="no-print print:hidden shrink-0 mt-0.5 p-1.5 text-slate-500 hover:text-blue-700 hover:bg-slate-100 rounded-lg transition cursor-pointer"
          title="تعديل عنوان المناقصة"
          aria-label="تعديل عنوان المناقصة"
        >
          <Pencil className="w-4 h-4" />
        </button>
      </div>
    );
  }
  return (
    <div className="no-print print:hidden" onKeyDown={(e) => { if (e.key === 'Escape') cancel(); }}>
      <div className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => { setDraft(e.target.value); setError(''); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } }}
          className="flex-1 min-w-[200px] bg-white border border-blue-400 rounded-lg px-2 py-1 text-base sm:text-lg font-black text-slate-900 focus:outline-none ring-2 ring-blue-500/20"
          aria-label="عنوان المناقصة"
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? errorId : undefined}
          autoFocus
        />
        <button type="button" onClick={save} className="shrink-0 bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer">حفظ</button>
        <button type="button" onClick={cancel} className="shrink-0 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold px-2.5 py-1.5 rounded-lg cursor-pointer">إلغاء</button>
      </div>
      {error && <p id={errorId} role="alert" className="mt-1 text-xs font-bold text-red-700">{error}</p>}
    </div>
  );
};

// بطاقة رأس المناقصة: رقم الطلبية وبياناتها للقراءة فقط (التعديل من الإعدادات)، والعنوان يُعدَّل من الرأس مباشرة، والخطوة التالية
export const ProjectHeader: React.FC<ProjectHeaderProps> = ({
  project: currentProject, onOpenSettings, onOpenStatus, onGo,
  activeTab, onSelectTab, pendingAudit, activeBidderId, onRenameTitle, onTitleDirtyChange, lockNotice, onCloseLockNotice
}) => {
  const states = stageStates(currentProject);
  // النواقص تُحسب حيّة فتقلّ كلما أُنجز شيء
  const lockGate = lockNotice ? stageGate(currentProject, lockNotice.tab) : null;
  const shownLock = lockNotice && lockGate && !lockGate.open ? lockNotice : null;
  const lockPanelId = useId();
  const lockListId = useId();
  const lag = statusLag(currentProject);
  const validity = validityAlert(currentProject, localDate());
  const missing = validity ? 0 : validityMissing(currentProject);
  const [legalOpen, setLegalOpen] = useState(false);
  const announcement = announcementLabel(currentProject.announcementNo);
  const contract = contractTypeInfo(currentProject.contractType);
  const budget = budgetTypeInfo(currentProject.budgetType);
  const bidCounts = bidCountsLabel(currentProject);
  // بيانات القراءة: سطر هادئ واحد، وما نقص منه يبقى مميزاً
  const facts: { key: string; node: React.ReactNode }[] = [
    // يميّز إعلانات الطلبية الواحدة
    { key: 'announcement', node: announcement ? announcement : <span className="text-slate-500">الإعلان: غير محدد</span> },
    ...(currentProject.entityName ? [{ key: 'entity', node: currentProject.entityName }] : []),
    {
      key: 'contract',
      node: contract ? `نوع العقد: ${contract.label}` : (
        <span title="نوع العقد يحدد معايير المفاضلة في التوصية (ضوابط رقم 5)" className="font-bold text-amber-800"><span aria-hidden="true">⚠️ </span>نوع العقد: غير محدد</span>
      )
    },
    {
      key: 'budget',
      node: budget ? `نوع الموازنة: ${budget.label}` : (
        <span title="نوع الموازنة يحدد صلاحية قبول العطاء الزائد على الكلفة التخمينية (ضوابط رقم 2 رابعاً)" className="text-slate-500">نوع الموازنة: غير محدد</span>
      )
    },
    // أسلوب الدعوة والجهة المستفيدة: ما أُدخل فقط، وصياغته من tenderDetailParts (الإعلان والأعداد لها مكانها)
    ...tenderDetailParts(currentProject, { withCounts: false, withAnnouncement: false }).map(part => ({ key: part, node: part })),
    ...(bidCounts ? [{ key: 'bidCounts', node: bidCounts }] : []),
    { key: 'updated', node: `آخر تحديث: ${displayDate(currentProject.updatedAt)}` }
  ];
  return (
    <div className="bg-white rounded-2xl p-3 sm:p-4 border border-slate-200 shadow-xs mb-4">

      {/* الصف الأول: رقم الطلبية، ثم العنوان (يُعدَّل من هنا)، ثم الموقف والإعدادات */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="max-w-full break-words bg-amber-100 text-amber-900 border border-amber-300 text-xs font-black px-3 py-1 rounded-full font-mono shadow-2xs">
          {currentProject.referenceNumber || "رقم الطلبية: غير محدد"}
        </span>
        <div className="flex-1 min-w-0 basis-60">
          <TitleEditor key={currentProject.id} title={currentProject.title} onRename={onRenameTitle} onDirtyChange={onTitleDirtyChange} />
        </div>
        <div className="ms-auto flex flex-wrap items-center gap-2">
          {/* زر الموقف: آخر مدخل في statusLog (الأخير في المصفوفة لا الأحدث تاريخاً)، يظهر دائماً ويفتح السجل في نافذة */}
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={onOpenStatus}
            title={lag ? lag.text : 'سجل موقف الطلبية'}
            className={lag
              ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 text-xs font-bold px-3.5 py-1 rounded-full border border-amber-300 cursor-pointer transition'
              : 'bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-bold px-3.5 py-1 rounded-full border border-blue-200 cursor-pointer transition'}
          >
            {lag && <span aria-hidden="true">⚠ </span>}
            {statusBadgeText(currentProject.statusLog, currentProject.entityName)}
            {lag && <span className="sr-only"> — {lag.text}</span>}
          </button>
          <button
            onClick={onOpenSettings}
            title="تعديل بيانات المناقصة"
            className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-700 text-xs font-bold px-3.5 py-1 rounded-full border border-slate-300 cursor-pointer transition"
          >
            <Settings className="w-3.5 h-3.5" />
            إعدادات المناقصة
          </button>
        </div>
      </div>

      {/* الصف الثاني: بيانات المناقصة للقراءة */}
      <p className="mt-1.5 text-xs text-slate-600 leading-relaxed">
        {facts.map(({ key, node }, i) => (
          <React.Fragment key={key}>
            {i > 0 && <span aria-hidden="true"> · </span>}
            {i > 0 && <span className="sr-only">، </span>}
            <span>{node}</span>
          </React.Fragment>
        ))}
      </p>

      {/* نفاذية العطاءات: تنبيه عرض فقط، لا يُطبع ولا يدخل المحضر */}
      {validity && (
        <div
          className={`no-print print:hidden wrap-break-word mt-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${validity.level === 'warn' ? 'bg-amber-50 border-amber-300 text-amber-900' : 'bg-rose-50 border-rose-300 text-rose-900'}`}
        >
          <span aria-hidden="true">⏳ </span><span>{validity.text}</span>{' '}
          <button
            type="button"
            aria-expanded={legalOpen}
            aria-controls="validity-legal-texts"
            onClick={() => setLegalOpen(o => !o)}
            className="underline cursor-pointer rounded whitespace-nowrap"
          >
            {legalOpen ? 'إخفاء النص' : 'النص الرسمي'}
          </button>
          <div id="validity-legal-texts" hidden={!legalOpen} className="mt-1.5 space-y-1 font-normal text-slate-700">
            {validity.legalKeys.map(k => (
              <blockquote key={k} className="rounded-lg border border-slate-200 bg-white px-3 py-2 leading-relaxed">
                <span className="font-bold">{LEGAL_TEXTS[k].label}: </span>«{LEGAL_TEXTS[k].text}» (ص {LEGAL_TEXTS[k].page})
              </blockquote>
            ))}
          </div>
        </div>
      )}
      {!validity && missing > 0 && (
        <p className="no-print print:hidden mt-1 text-[11px] text-slate-500">لم تُدخل نفاذية {missing === 1 ? 'عطاء واحد' : `${missing} عطاءات`} (زر «بيانات العطاء» في تبويب «العطاءات والتدقيق»)</p>
      )}

      {/* تبويبات المراحل: بطاقات تحت بيانات المناقصة، وحال كل مرحلة مستنتجة (stageStates) */}
      <div
        role="tablist"
        aria-label="مراحل المناقصة"
        className="mt-2.5 grid grid-cols-3 gap-1.5 sm:gap-2.5"
        onKeyDown={(e) => {
          // اتجاه RTL: السهم الأيسر = التالي بصرياً
          // الموضع من التبويب المركَّز لا المفتوح: على مقفل ينتقل التركيز وتُعرض نواقصه بلا نقل
          const tabs = Array.from(e.currentTarget.querySelectorAll<HTMLElement>('[role="tab"]'));
          const i = tabs.indexOf(e.target as HTMLElement);
          if (i < 0) return;
          let n = -1;
          if (e.key === 'ArrowLeft') n = (i + 1) % TABS.length;
          else if (e.key === 'ArrowRight') n = (i - 1 + TABS.length) % TABS.length;
          else if (e.key === 'Home') n = 0;
          else if (e.key === 'End') n = TABS.length - 1;
          if (n < 0) return;
          e.preventDefault();
          onSelectTab(TABS[n].id);
          tabs[n]?.focus();
        }}
      >
        {TABS.map(({ id, label, question }) => {
          const on = activeTab === id;
          const locked = !stageGate(currentProject, id).open;
          const look = locked ? LOCKED_LOOK : STAGE_LOOK[states[id]];
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`tab-${id}`}
              aria-controls={on ? `tabpanel-${id}` : undefined}
              aria-selected={on}
              aria-disabled={locked || undefined}
              tabIndex={(shownLock ? id === shownLock.tab : on) ? 0 : -1}
              aria-describedby={shownLock?.tab === id ? lockListId : undefined}
              onClick={() => onSelectTab(id)}
              className={`@container relative overflow-hidden rounded-xl px-2 sm:px-3 pt-2.5 pb-1 min-w-0 text-start transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-700 ${
                on ? 'bg-white border border-transparent ring-2 ring-blue-600 shadow-md' : 'bg-slate-50 border border-slate-200 hover:bg-white hover:border-slate-300'
              }`}
            >
              <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${look.bar}`} />
              <span className="flex flex-wrap @min-[10rem]:flex-nowrap items-center gap-1 sm:gap-2 min-w-0">
                <span className={`text-sm font-black leading-tight min-w-0 ${on ? 'text-slate-950' : 'text-slate-800'}`}>{label}</span>
                {id === 'bids' && pendingAudit > 0 && (
                  <span aria-hidden="true" title={itemsWithErrorsText(pendingAudit)} className="shrink-0 bg-amber-500 text-slate-950 text-[10px] font-black rounded-full min-w-[1.25rem] px-1.5 py-0.5 text-center">
                    {pendingAudit}
                  </span>
                )}
                {/* نص الشارة يختفي حسب عرض البطاقة نفسها لا عرض الشاشة، وتبقى العلامة */}
                <span aria-hidden="true" className={`ms-auto shrink-0 inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${look.pill}`}>
                  {locked ? <Lock className="w-3 h-3" /> : look.mark}<span className="hidden @min-[15rem]:inline">{look.text}</span>
                </span>
              </span>
              <span className="hidden @min-[10rem]:block mt-0.5 text-[11px] font-medium text-slate-600 truncate">{question}</span>
              <span className="sr-only">، {look.text}{id === 'bids' && pendingAudit > 0 ? `، ${itemsWithErrorsText(pendingAudit)}` : ''}</span>
            </button>
          );
        })}
      </div>

      {/* موجودة دائماً ويتغير نصها: منطقة تُركَّب مع نصها دفعة واحدة قد لا يعلنها قارئ الشاشة */}
      <div role="status" className="sr-only no-print">{shownLock ? [lockTitle(shownLock), lockGate?.gaps.map(g => g.text).join('؛ ')].filter(Boolean).join(': ') : ''}</div>
      {/* منطقة دائمة لتنبيه النفاذية (نصه الظاهر أعلاه بلا role كي لا يُعلن مرتين) */}
      <div role="status" className="sr-only no-print">{validity?.text ?? ''}</div>

      {shownLock && lockGate && (
        <StageLockPanel
          id={lockPanelId}
          listId={lockListId}
          notice={shownLock}
          gaps={lockGate.gaps}
          onGo={onGo}
          onClose={() => {
            onCloseLockNotice();
            // لا يضيع التركيز بزوال اللوحة
            document.getElementById(`tab-${shownLock.tab}`)?.focus();
          }}
        />
      )}

      {/* التعليمات أولاً تمهّد للخطوة التالية تحتها */}
      <StageGuidance project={currentProject} activeTab={activeTab} />
      {/* واللوحة ظاهرة لا يُكرَّر الكلام نفسه */}
      {!shownLock && <NextStepBar project={currentProject} onGo={onGo} activeTab={activeTab} activeBidderId={activeBidderId} />}

    </div>
  );
};
