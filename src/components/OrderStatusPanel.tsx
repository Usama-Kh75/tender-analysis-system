import React, { useEffect, useRef, useState } from 'react';
import { Printer } from 'lucide-react';
import type { ReviewCommitteeKind, StatusBranch, StatusStage, TenderProject } from '../types/tender';
import { branchesOf, BRANCH_LABELS, centralHint, centralWithoutSub, COMMITTEE_OPTIONS, COMMITTEE_STAGES, defaultCommittee, MEMO_HINT, MEMO_HINT_STAGES, STAGE_LABELS, STAGE_ORDER, formatSheetDate, statusLine, statusText } from '../utils/orderStatus';
import { localDate } from '../utils/localDate';
import { analysisPath } from '../utils/analysisPath';
import { referralSettlement } from '../utils/referralSettlement';
import { SettlementLine } from './SettlementLine';
import type { StatusInput } from '../app/statusHandlers';
import { chosenWinnerName, WINNER_DETAIL_STAGES, type StatusFormPreset } from '../utils/statusPreset';

interface OrderStatusPanelProps {
  project: TenderProject;
  onAdd: (input: StatusInput) => string | null;
  onEdit: (id: string, input: StatusInput) => string | null;
  onDelete: (id: string) => void;
  onOpenSheet: () => void;
  // نموذج فيه إدخال لم يُحفظ: يمنع «حفظ والتحديث» (blockingWork في App)
  onDirtyChange: (dirty: boolean) => void;
  // قيم ابتدائية للنموذج (بعد اختيار الترسية)؛ لا يُحفظ شيء قبل «إضافة الموقف»
  preset?: StatusFormPreset;
}

const fieldClass = 'w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none';
const labelClass = 'block text-xs font-bold text-slate-700 mb-1';

// تبويب موقف الطلبية: إضافة موقف جديد، وسجل المواقف (الأحدث أولاً) مع تعديل وحذف.
// يُنشأ بـkey=معرّف المناقصة فيبدأ نموذجه فارغاً لكل مناقصة
export const OrderStatusPanel: React.FC<OrderStatusPanelProps> = ({ project, onAdd, onEdit, onDelete, onOpenSheet, onDirtyChange, preset }) => {
  // القيم التي يقارَن بها «لم يُحفظ»: المسبقة إن وُجدت، وبعد إضافة ناجحة الفارغة
  const [base, setBase] = useState(() => ({
    stage: (preset?.stage ?? 'analysis') as StatusStage,
    customText: preset?.customText ?? '',
    memoDate: preset?.memoDate ?? localDate(),
    note: preset?.note ?? ''
  }));
  const [stage, setStage] = useState<StatusStage>(base.stage);
  const [branch, setBranch] = useState<StatusBranch | ''>('');
  // null = لم يختر المستخدم فتتبع الافتراضي، فلا يصير النموذج «غير محفوظ» حين يتغير السجل
  const [committeeChoice, setCommittee] = useState<ReviewCommitteeKind | '' | null>(null);
  const [customText, setCustomText] = useState(base.customText);
  const [memoNo, setMemoNo] = useState('');
  const [memoDate, setMemoDate] = useState(base.memoDate);
  const [note, setNote] = useState(base.note);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const stageRef = useRef<HTMLSelectElement>(null);
  const logTitleRef = useRef<HTMLHeadingElement>(null);
  const fallback = defaultCommittee(project.statusLog, editingId);
  const committee = committeeChoice ?? fallback;
  const centralMissing = centralWithoutSub(project.statusLog ?? [], stage, committee, editingId);

  // النموذج «متسخ» إن اختلف حقل عن قيمته الابتدائية أو كان تعديلاً جارياً
  const dirty = editingId !== null || stage !== base.stage || branch !== '' || committee !== fallback || customText !== base.customText || memoNo !== '' || memoDate !== base.memoDate || note !== base.note;
  useEffect(() => {
    onDirtyChange(dirty);
    return () => onDirtyChange(false);
  }, [dirty, onDirtyChange]);

  const branches = branchesOf(stage);
  const hasCommittee = COMMITTEE_STAGES.includes(stage);
  // الأحدث إدخالاً أولاً: الأخير في المصفوفة هو الموقف الحالي
  const entries = [...(project.statusLog ?? [])].reverse();
  const currentId = project.statusLog?.at(-1)?.id;
  const preview = statusText({ stage, branch: branch || undefined, committee: committee || undefined, customText }, project.entityName);
  // أسماء مقترحة للجهة المحال إليها: مجهزو المناقصة
  const suggestions = project.bidders.map(b => b.name).filter(Boolean);

  const reset = () => {
    setBase({ stage: 'analysis', customText: '', memoDate: localDate(), note: '' });
    setStage('analysis');
    setBranch('');
    setCommittee(null);
    setCustomText('');
    setMemoNo('');
    setMemoDate(localDate());
    setNote('');
    setEditingId(null);
    setError(null);
  };

  // زر الإلغاء يزول بالضغط عليه: يُنقل التركيز إلى أول النموذج
  const cancelEdit = () => {
    reset();
    stageRef.current?.focus();
  };

  const handleStageChange = (next: StatusStage) => {
    setStage(next);
    setError(null);
    if (branch && !branchesOf(next).includes(branch)) setBranch('');
    if (!COMMITTEE_STAGES.includes(next)) setCommittee(null);
    // اسم الفائز يملأ التفصيل الفارغ فقط، ولا يستبدل ما كتبه المستخدم
    if ((WINNER_DETAIL_STAGES as readonly string[]).includes(next) && !customText.trim()) {
      const winner = chosenWinnerName(project);
      if (winner) setCustomText(winner);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const input: StatusInput = { stage, branch: branch || undefined, committee: hasCommittee && committee ? committee : undefined, customText, memoNo, memoDate, note };
    const result = editingId ? onEdit(editingId, input) : onAdd(input);
    if (result) {
      setError(result);
      return;
    }
    reset();
  };

  const startEdit = (id: string) => {
    const entry = project.statusLog?.find(s => s.id === id);
    if (!entry) return;
    setEditingId(id);
    // مرحلة مجهولة (من نسخة أحدث): يبدأ النموذج بإجراء معروف ويبقى الإدخال قابلاً للحذف
    const known = Object.hasOwn(STAGE_LABELS, entry.stage);
    setStage(known ? entry.stage : 'analysis');
    setBranch(known ? entry.branch ?? '' : '');
    setCommittee(COMMITTEE_STAGES.includes(entry.stage) ? entry.committee ?? '' : null);
    setCustomText(entry.customText ?? '');
    setMemoNo(entry.memoNo ?? '');
    setMemoDate(entry.memoDate ?? '');
    setNote(entry.note ?? '');
    setError(null);
    // النموذج في أعلى النافذة والسجل تحته: يُنقل التركيز إليه ليظهر
    stageRef.current?.focus();
  };

  const handleDelete = (id: string) => {
    if (!window.confirm('حذف هذا الموقف من سجل الطلبية؟')) return;
    onDelete(id);
    if (editingId === id) reset();
    // زر الحذف زال مع سطره: يُنقل التركيز إلى عنوان السجل
    logTitleRef.current?.focus();
  };

  return (
    <div className="bg-white rounded-3xl border border-slate-200 shadow-xs overflow-hidden">
      <div className="p-4 border-b border-slate-200 flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-base sm:text-lg font-black text-slate-900">موقف الطلبية</h2>
          <p className="text-xs text-slate-500">أين الطلبية الآن وبأي مذكرة، والأخير في السجل هو الموقف الحالي</p>
        </div>
        <button type="button" onClick={onOpenSheet} className="flex items-center gap-1.5 bg-white hover:bg-slate-100 text-slate-800 text-xs font-black px-3.5 py-2 rounded-xl border border-slate-300 cursor-pointer">
          <Printer className="w-4 h-4" />
          <span>كشف الموقف</span>
        </button>
      </div>
      <div>
        <div className="p-4 sm:p-6 space-y-5">
          <SettlementLine value={referralSettlement(project)} />
          {/* مسار التحليل: مشتق من حالة المناقصة وسجل تدقيقها، لا يُخزَّن ولا يغيّر سجل المواقف أدناه */}
          <section aria-labelledby="analysis-path-title">
            <h3 id="analysis-path-title" className="text-sm font-black text-slate-800">مسار التحليل</h3>
            <p className="text-xs text-slate-500 mb-3">ما أُنجز وما بقي ومن ينفّذه، يتحدّث وحده من بيانات المناقصة</p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
              {analysisPath(project).map(stage => (
                <div key={stage.title} className="rounded-xl border border-slate-200 p-3">
                  <div className="text-xs font-black text-slate-900 mb-2">{stage.title}</div>
                  <ol className="space-y-1.5">
                    {stage.steps.map(step => (
                      <li key={step.text} className={`flex items-start gap-2 text-xs ${step.state === 'pending' ? 'text-slate-500' : 'text-slate-800'}`}>
                        <span aria-hidden="true" className={`mt-0.5 shrink-0 font-black ${step.state === 'done' ? 'text-emerald-600' : step.state === 'current' ? 'text-amber-600' : 'text-slate-300'}`}>
                          {step.state === 'done' ? '✓' : step.state === 'current' ? '◐' : '○'}
                        </span>
                        <span className="min-w-0 grow">
                          <span className={step.state === 'current' ? 'font-black' : 'font-semibold'}>{step.text}</span>
                          <span className="block text-[11px] text-slate-500">
                            {step.actor}
                            {step.state === 'done' ? ' — تم' : step.state === 'current' ? ' — الخطوة الحالية' : ' — لم يحن بعد'}
                            {step.date && <> — <bdi>{formatSheetDate(step.date)}</bdi></>}
                          </span>
                        </span>
                      </li>
                    ))}
                  </ol>
                </div>
              ))}
            </div>
          </section>

          <form onSubmit={handleSubmit} className="space-y-3">
            <h3 className="text-sm font-black text-slate-800">{editingId ? 'تعديل الموقف' : 'إضافة موقف جديد'}</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {/* مع الفرع واللجنة معاً يأخذ الإجراء سطراً كاملاً فلا تبقى خانة فارغة */}
              <div className={(branches.length > 0) === hasCommittee ? 'sm:col-span-2' : undefined}>
                <label htmlFor="status-stage" className={labelClass}>الإجراء</label>
                <select id="status-stage" ref={stageRef} value={stage} onChange={(e) => handleStageChange(e.target.value as StatusStage)} className={fieldClass}>
                  {STAGE_ORDER.map(s => <option key={s} value={s}>{STAGE_LABELS[s]}</option>)}
                </select>
              </div>

              {branches.length > 0 && (
                <div>
                  <label htmlFor="status-branch" className={labelClass}>{stage === 'returnedFromReview' ? <>سبب الإعادة <span className="text-rose-600">*</span></> : 'الفرع (اختياري)'}</label>
                  <select id="status-branch" aria-required={stage === 'returnedFromReview' || undefined} value={branch} onChange={(e) => setBranch(e.target.value as StatusBranch | '')} className={fieldClass}>
                    <option value="">{stage === 'returnedFromReview' ? '— اختر سبب الإعادة —' : '— بلا فرع —'}</option>
                    {branches.map(b => <option key={b} value={b}>{BRANCH_LABELS[b]}</option>)}
                  </select>
                </div>
              )}

              {hasCommittee && (
                <div>
                  <label htmlFor="status-committee" className={labelClass}>اللجنة</label>
                  <select id="status-committee" aria-describedby={centralMissing ? 'status-committee-hint' : undefined} value={committee} onChange={(e) => setCommittee(e.target.value as ReviewCommitteeKind | '')} className={fieldClass}>
                    <option value="sub">{COMMITTEE_OPTIONS.sub}</option>
                    <option value="central">{COMMITTEE_OPTIONS.central}</option>
                    <option value="">غير محددة</option>
                  </select>
                </div>
              )}

              <div className="sm:col-span-2">
                {/* عنصر ثابت الوجود ليعلنه قارئ الشاشة؛ تذكير لا يمنع الحفظ */}
                <p id="status-committee-hint" role="status" className={centralMissing ? 'text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mb-3' : undefined}>{centralMissing ? centralHint(project.entityName) : ''}</p>
                <label htmlFor="status-custom" className={labelClass}>
                  {stage === 'other' ? <>النص <span className="text-rose-600">*</span></>
                    : branch === 'otherReturn' ? <>سبب الإعادة بالتفصيل <span className="text-rose-600">*</span></>
                    : stage === 'referred' ? 'الجهة المحال إليها أو تفصيل الإحالة (اختياري)'
                    : stage === 'audit' || stage === 'returnedFromAudit' || stage === 'reviewCommittee' ? 'سبب عدم الحسم أو تفصيل (اختياري)'
                    : 'تفصيل يُلحق بالإجراء (اختياري)'}
                </label>
                <input
                  id="status-custom" type="text" value={customText} onChange={(e) => setCustomText(e.target.value)} className={fieldClass}
                  list={stage === 'referred' ? 'status-referred-suggestions' : undefined}
                  placeholder={stage === 'awaitingBidders' ? 'مثل: على تقديم الأعمال المماثلة أو المبادرات' : undefined}
                  aria-required={stage === 'other' || branch === 'otherReturn' || undefined}
                />
                {stage === 'referred' && (
                  <datalist id="status-referred-suggestions">
                    {suggestions.map(n => <option key={n} value={n} />)}
                  </datalist>
                )}
                {preview && <p className="text-[11px] text-slate-500 mt-1">يُكتب في الكشف: <span className="font-bold text-slate-700 whitespace-pre-line">{preview}</span></p>}
              </div>

              <div>
                <label htmlFor="status-memo-no" className={labelClass}>رقم المذكرة (اختياري)</label>
                <input id="status-memo-no" type="text" value={memoNo} onChange={(e) => setMemoNo(e.target.value)} className={fieldClass} aria-describedby={MEMO_HINT_STAGES.includes(stage) ? 'status-memo-hint' : undefined} />
                {MEMO_HINT_STAGES.includes(stage) && <p id="status-memo-hint" className="text-[11px] text-slate-500 mt-1">{MEMO_HINT}</p>}
              </div>

              <div>
                <label htmlFor="status-memo-date" className={labelClass}>تاريخ المذكرة أو الإجراء (اختياري)</label>
                <input id="status-memo-date" type="date" value={memoDate} onChange={(e) => setMemoDate(e.target.value)} className={fieldClass} />
              </div>

              <div className="sm:col-span-2">
                <label htmlFor="status-note" className={labelClass}>ملاحظة (اختيارية)</label>
                <textarea id="status-note" rows={3} value={note} onChange={(e) => setNote(e.target.value)} className={`${fieldClass} resize-y`} aria-describedby="status-note-hint" />
                <p id="status-note-hint" className="text-[11px] text-slate-500 mt-1">كل سطر يظهر في سطر مستقل في الكشف</p>
              </div>
            </div>

            {error && <p role="alert" className="text-xs font-bold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-3 py-2">{error}</p>}

            <div className="flex items-center justify-end gap-2">
              {editingId && (
                <button type="button" onClick={cancelEdit} className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-200 rounded-lg font-medium cursor-pointer">
                  إلغاء التعديل
                </button>
              )}
              <button type="submit" className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-lg shadow-sm cursor-pointer">
                {editingId ? 'حفظ التعديل' : 'إضافة الموقف'}
              </button>
            </div>
          </form>

          <section aria-labelledby="status-log-title">
            <h3 id="status-log-title" ref={logTitleRef} tabIndex={-1} className="focus:outline-none text-sm font-black text-slate-800 mb-2">سجل المواقف</h3>
            {entries.length === 0 ? (
              <p className="text-xs text-slate-500 bg-white border border-slate-200 rounded-lg px-3 py-4 text-center">لم يُسجَّل موقف لهذه الطلبية بعد</p>
            ) : (
              <ul className="space-y-2">
                {entries.map(entry => (
                  <li key={entry.id} className="bg-white border border-slate-200 rounded-xl px-3 py-2.5 flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2 sm:gap-3">
                    <div className="text-xs space-y-0.5 min-w-0 flex-1">
                      {(() => {
                        // شارة «الموقف الحالي» بعد سطر الإجراء الأول، والتفصيل (إن وُجد) في السطر التالي
                        const [head, ...rest] = (statusText(entry, project.entityName) || 'غير محدد').split('\n');
                        return (
                          <div className="font-black text-slate-900">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                              <span className="min-w-0 break-words">{head}</span>
                              {entry.id === currentId && <span className="whitespace-nowrap text-[10px] bg-blue-50 text-blue-800 border border-blue-300 rounded-full px-2 py-0.5">الموقف الحالي</span>}
                            </div>
                            {rest.length > 0 && <div className="break-words whitespace-pre-line">{rest.join('\n')}</div>}
                          </div>
                        );
                      })()}
                      <div className="text-slate-600">
                        {entry.memoNo ? <>مذكرة رقم <bdi>{entry.memoNo}</bdi>{entry.memoDate ? ' — ' : ''}</> : ''}{entry.memoDate ? <bdi>{formatSheetDate(entry.memoDate)}</bdi> : (!entry.memoNo && 'بلا تاريخ')}
                      </div>
                      {entry.note && <div className="text-slate-500 break-words whitespace-pre-line">{entry.note}</div>}
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-start">
                      <button type="button" onClick={() => startEdit(entry.id)} aria-label={`تعديل موقف: ${[statusLine(entry, project.entityName) || 'غير محدد', formatSheetDate(entry.memoDate)].filter(Boolean).join(' ')}`} className="px-2.5 py-1 text-xs font-bold text-indigo-700 hover:bg-indigo-50 rounded-lg cursor-pointer">تعديل</button>
                      <button type="button" onClick={() => handleDelete(entry.id)} aria-label={`حذف موقف: ${[statusLine(entry, project.entityName) || 'غير محدد', formatSheetDate(entry.memoDate)].filter(Boolean).join(' ')}`} className="px-2.5 py-1 text-xs font-bold text-rose-700 hover:bg-rose-50 rounded-lg cursor-pointer">حذف</button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
};
