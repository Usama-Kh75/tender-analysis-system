import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, Printer, PenLine, RotateCcw } from 'lucide-react';
import { TenderProject, Bidder, RecommendationEdit } from '../../types/tender';
import { formatNumber, formatPercent, formatCurrency } from '../../utils/calculations';
import { reducedOfferReportLine, reducedOfferSummary } from '../../utils/reducedOffer';
import { evaluateBids } from '../../utils/bidEvaluation';
import { allExcludedBeforeAnalysis, tenderPath } from '../../utils/tenderPath';
import { itemsCountText, itemsWithErrorsText } from '../../utils/arabicCount';
import { equalPriceBids, hasBidAmounts, isCommerciallyExcluded, PREFERENCE_BAND_PERCENT } from '../../utils/recommendation';
import { contractTypeInfo } from '../../utils/contractTypes';
import { preferenceRecordOf } from '../../utils/preferenceBasis';
import { budgetTypeInfo } from '../../utils/budgetTypes';
import { offerStatus, isOfferEdited, BALANCE_VERDICT_LABEL, UNBALANCED_ITEMS_LIMIT_PERCENT } from '../../utils/weightedOffer';
import { summarizePages } from '../../utils/pageSummary';
import { correctionSignatures } from '../../utils/bidderAuditEngine';
import { singleBidFirstAnnouncement, tenderDetailParts, withoutAnalysis } from '../../utils/tenderDetails';
import { localDate } from '../../utils/localDate';
import { recommendationPieces, recommendationEditChanges, savedRecommendationEdit, type RecommendationBlock } from '../../utils/recommendationText';
import { LegalTextsList, ThresholdBasisSentence } from '../LegalTexts';
import { dissentBlock, cleanDissentNote } from '../../utils/committeeRecords';
import { LEGAL_TEXTS } from '../../utils/legalTexts';
import { useDialogFocus } from '../../app/useDialogFocus';
import { bidBondReasonConflicts, reasonedExclusions, exclusionLegalKeys, exclusionLegalLabels, needsOpinionSource, reasonLine } from '../../utils/exclusionReasons';

interface PrintReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  project: TenderProject;
  activeBidder: Bidder;
  // اسم اللجنة (إعداد النظام)؛ فارغ أو null يطبع كما كان
  committeeName?: string | null;
  // صياغة اللجنة للتوصية، أو null لاستعادة صياغة النظام (recommendationHandlers.ts)
  onSaveRecommendationEdit?: (edit: RecommendationEdit | null, systemText: string) => void;
  // محرر الصياغة مفتوح: يمنع App التحديث حتى يُحفظ أو يُلغى (blockingWork)
  onEditingChange?: (editing: boolean) => void;
  // يحفظ أوجه الخلاف (فارغ = مسح)؛ يعيد رسالة خطأ عربية أو null. لا يدخل حساباً ولا Excel؛ يُطبع في المحضر إن كُتب
  onSaveDissent?: (text: string) => string | null;
  // نص أوجه خلاف مكتوب لم يُحفظ: يمنع App التحديث (blockingWork)
  onDissentDirtyChange?: (dirty: boolean) => void;
  // يحفظ مبرر اختيار غير الأوطأ (فارغ = مسح)؛ يعيد رسالة خطأ عربية أو null. يُطبع في التوصية
  onSaveAwardJustification?: (text: string) => string | null;
  // مبرر مكتوب لم يُحفظ: يمنع App التحديث (blockingWork)
  onJustificationDirtyChange?: (dirty: boolean) => void;
}

// كلمات الشرط: التوصية لا تُقيَّد بشروط (قرار أسامة 2026-10-23)، فيُسأل عنها إن لم تكن في صياغة النظام
const CONDITION_WORDS = ['بشرط', 'شريطة', 'مشروط', 'شرط أن'];

// النسبة ذات الإشارة تُعزل من اليسار إلى اليمين، وإلا طُبعت إشارتها على يمين الرقم أو علامة % على يساره.
// الشرطة بعد رقم أو % مدى («10-20%») لا إشارة، فلا يُقطع
const signedLtr = (text: string): React.ReactNode =>
  text.split(/((?<![\d٠-٩%])[+-]\d[\d,.]*%)/).map((part, i) => i % 2 ? <bdi key={i} dir="ltr">{part}</bdi> : part);

/** نص التوصية كما يصوغه النظام، بمقاطعه العريضة */
const RecommendationBlocks: React.FC<{ blocks: RecommendationBlock[] }> = ({ blocks }) => (
  <>
    {blocks.map((b, i) => b.type === 'p' ? (
      <p key={i}>
        {b.runs.map((r, j) => r.underline ? <span key={j} className="text-slate-800 font-bold underline">{signedLtr(r.text)}</span>
          : r.strong ? <strong key={j}>{signedLtr(r.text)}</strong>
          : <React.Fragment key={j}>{signedLtr(r.text)}</React.Fragment>)}
      </p>
    ) : (
      <ul key={i} className="list-disc pr-6 my-1.5 font-bold">
        {b.items.map((item, j) => <li key={j}>{item}</li>)}
      </ul>
    ))}
  </>
);

// Escape يغلق المحرر إن كان مفتوحاً وإلا المعاينة (كلاهما يسأل إن بقي في المحرر ما لم يُحفظ)
const EscapeCloses: React.FC<{ onEscape: () => void }> = ({ onEscape }) => {
  const latest = useRef(onEscape);
  useEffect(() => { latest.current = onEscape; });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') latest.current(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  return null;
};

export const PrintReportModal: React.FC<PrintReportModalProps> = ({
  isOpen,
  onClose,
  project,
  activeBidder,
  committeeName,
  onSaveRecommendationEdit,
  onEditingChange,
  onSaveDissent,
  onDissentDirtyChange,
  onSaveAwardJustification,
  onJustificationDirtyChange
}) => {
  // تجاوز المستخدم لطباعة جدول الأسعار الموزونة؛ null = القيمة الافتراضية (تتبع نص التوصية)
  const [weightedOverride, setWeightedOverride] = useState<boolean | null>(null);
  // نص محرر الصياغة؛ null = المحرر مغلق
  const [draft, setDraft] = useState<string | null>(null);
  const editing = draft !== null;
  useEffect(() => {
    onEditingChange?.(editing);
    return () => onEditingChange?.(false);
  }, [editing, onEditingChange]);
  // أوجه الخلاف (ضوابط (4) أحد عشر/6): null = لا مسودة؛ المسودة المختلفة عن المحفوظ إدخال لم يُحفظ
  const [dissentDraft, setDissentDraft] = useState<string | null>(null);
  const dissentSaved = cleanDissentNote(project.dissentNote) ?? '';
  const dissentDirty = dissentDraft !== null && (cleanDissentNote(dissentDraft) ?? '') !== dissentSaved;
  useEffect(() => {
    onDissentDirtyChange?.(dissentDirty);
    return () => onDissentDirtyChange?.(false);
  }, [dissentDirty, onDissentDirtyChange]);
  // مبرر غير الأوطأ: مسودة كأوجه الخلاف
  const [justificationDraft, setJustificationDraft] = useState<string | null>(null);
  const justificationSaved = cleanDissentNote(project.awardJustification?.text) ?? '';
  const justificationDirty = justificationDraft !== null && (cleanDissentNote(justificationDraft) ?? '') !== justificationSaved;
  useEffect(() => {
    onJustificationDirtyChange?.(justificationDirty);
    return () => onJustificationDirtyChange?.(false);
  }, [justificationDirty, onJustificationDirtyChange]);
  // التركيز يدخل المعاينة ويدور Tab داخلها ويعود عند الإغلاق؛ وEscape في EscapeCloses أدناه لأن معالجه يُعرَّف بعد الخروج المبكر
  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { active: isOpen });
  if (!isOpen) return null;

  // المحرر لا يُطبع: يُطبع المحفوظ وحده، فيُنبَّه قبل الطباعة إن بقي فيه ما لم يُحفظ
  const handlePrint = () => {
    if (draftDirty && !window.confirm('في محرر الصياغة تعديل لم يُحفظ، فيُطبع المحضر بالصياغة المحفوظة. أتطبع مع ذلك؟')) return;
    if (dissentDirty && !window.confirm('في مربع أوجه الخلاف نص لم يُحفظ، فيُطبع المحضر بالمحفوظ. أتطبع مع ذلك؟')) return;
    if (justificationDirty && !window.confirm('في مربع مبرر اختيار غير الأوطأ نص لم يُحفظ، فيُطبع المحضر بالمحفوظ. أتطبع مع ذلك؟')) return;
    window.print();
  };

  // التوصية وما يتبعها من مصدر واحد (utils/recommendationText.ts)
  const {
    rec, subject, threshold, exclusion, pref, balance, offer, offerFinal, weightingNeeded, showWeighted,
    approval, justification, candidates, missingBidData, legalKeys, blocks, systemText, basis
  } = recommendationPieces(project, activeBidder, weightedOverride);
  const money = (b: Bidder) => formatCurrency(b.totals.totalBidderAmount, project.currency);
  // المبلغ قبل التصحيح الحسابي وبعده: عمودان متى سُجّل المبلغ المدون لأي عطاء. الترتيب والتوصية على
  // المبلغ بعد التصحيح (ضوابط رقم (4) خامساً/ب/6)
  const showStated = project.bidders.filter(hasBidAmounts).some(b => (b.statedTotal ?? 0) > 0);
  // توقيع كل مجهز إزاء تصحيحات اللجنة في عطائه (ضوابط رقم (4) خامساً/ب/3)، للعطاءات التي فيها تصحيح
  const signatures = project.bidders.filter(hasBidAmounts)
    .map(b => ({ bidder: b, ...correctionSignatures(b.items) })).filter(s => s.corrected > 0);
  // العرض الموزون للعطاء موضوع المحضر، وصفحاته
  const offerState = offer ? offerStatus(subject) : null;
  const editedItems = offer ? subject.items.filter(isOfferEdited) : [];
  const pages = summarizePages(subject.items);
  // لم ترد عطاءات: رأس ثم «أولاً» بجملة واحدة ثم التوصية والتواقيع، بلا جداول ولا استبعاد ولا موزون
  // لم ترد عطاءات أو ورد عطاء واحد في الإعلان الأول لا يُكشف سعره: المحضر بلا جداول ولا مبالغ
  const noBids = withoutAnalysis(project);
  // كل العطاءات استُبعدت قبل التحليل: لا مبالغ، فلا جدول ولا «ثانياً: التحليل المالي» لعطاء مبلغه صفر
  const noneAnalysed = !noBids && allExcludedBeforeAnalysis(tenderPath(project).bids);
  const adjustedCount = subject.items.filter(i => i.weightedAdjustment).length;
  const residual = subject.totals.weightedRoundingResidual ?? 0;
  // النسبة السعرية أداة الأسعار الموزونة وحدها: حين تُعتمد أسعار المجهز كما هي لا تُذكر (قرار المستخدم 2026-10-21)
  const ratioShown = !!offer || balance.verdict === 'weighting-required' || showWeighted;
  // بعد اختيار اللجنة للترسية تمّت إجراءات التصحيح بحضور المجهز وتوقيعه، فلا تُطبع فقرة التصحيح أصلاً:
  // تسلسلها في أوليات المناقصة (سجل التدقيق وقيد الاختيار). قرار المستخدم 2026-10-21
  const adopted = rec.kind === 'award' && rec.chosenByCommittee;
  // أسباب استبعاد العطاءات بقرار اللجنة، ونصوصها الرسمية، وتذكيرات ما ينقص
  const excluded = reasonedExclusions(project);
  const withReasons = excluded.filter(b => (b.exclusionReasons?.length ?? 0) > 0);
  const withoutReasons = excluded.filter(b => (b.exclusionReasons?.length ?? 0) === 0);
  const exclusionKeys = exclusionLegalKeys(project);
  const pendingErrors = tenderPath(project).audit.pending;

  // صياغة اللجنة تُطبع بدل صياغة النظام ما دامت هناك توصية (لا قبل الكلفة التخمينية)
  const savedEdit = rec.kind !== 'no-estimate' ? savedRecommendationEdit(project) : undefined;
  const editChanges = savedEdit ? recommendationEditChanges(savedEdit, { basis, systemText }) : [];
  const editable = !!onSaveRecommendationEdit && rec.kind !== 'no-estimate';
  const draftDirty = draft !== null && draft.trim() !== (savedEdit?.text ?? systemText).trim();

  const saveDraft = () => {
    if (draft === null || !onSaveRecommendationEdit) return;
    const text = draft.replace(/\r\n/g, '\n').trim();
    if (!text) {
      window.alert(savedEdit
        ? 'الصياغة فارغة. لطباعة صياغة النظام اضغط «إلغاء» ثم «استعادة صياغة النظام».'
        : 'الصياغة فارغة. لطباعة صياغة النظام اضغط «إلغاء».');
      return;
    }
    const added = CONDITION_WORDS.filter(w => text.includes(w) && !systemText.includes(w));
    if (added.length && !window.confirm(`في الصياغة (${added.join('، ')}). التوصية لا تُقيَّد بشروط، وتعديل الصياغة لا يضيف إليها شرطاً. أتحفظ الصياغة كما هي؟`)) return;
    if (text === systemText.trim()) {
      // مطابقة لصياغة النظام: لا تعديل يُحفظ، ويُستعاد النظام إن كان هناك تعديل سابق
      if (savedEdit) onSaveRecommendationEdit(null, systemText);
    } else if (text !== savedEdit?.text || editChanges.length > 0) {
      // حفظ الصياغة نفسها بعد تغيّر أساسها إقرار بها على الأساس الجديد، فيزول التنبيه
      onSaveRecommendationEdit({ text, systemText, basis, editedAt: new Date().toISOString() }, systemText);
    }
    setDraft(null);
  };

  const restoreSystem = () => {
    if (!onSaveRecommendationEdit || !savedEdit) return;
    if (!window.confirm('تُحذف صياغة اللجنة ويُطبع المحضر بصياغة النظام. تبقى الصياغة المحذوفة في سجل التدقيق. أتستعيد صياغة النظام؟')) return;
    onSaveRecommendationEdit(null, systemText);
    setDraft(null);
  };

  const handleClose = () => {
    if (draftDirty && !window.confirm('في محرر الصياغة تعديل لم يُحفظ. أتغلق المحضر وتتركه؟')) return;
    if (dissentDirty && !window.confirm('في مربع أوجه الخلاف نص لم يُحفظ. أتغلق المحضر وتتركه؟')) return;
    if (justificationDirty && !window.confirm('في مربع مبرر اختيار غير الأوطأ نص لم يُحفظ. أتغلق المحضر وتتركه؟')) return;
    onClose();
  };

  // ترك المسودة («إلغاء») أو استبدالها بصياغة النظام الحالية: بتأكيد إن كان فيها ما لم يُحفظ
  const discardDraft = (next: string | null) => {
    if (draftDirty && !window.confirm('في محرر الصياغة تعديل لم يُحفظ. أتتركه؟')) return;
    setDraft(next);
  };

  // Escape: والمحرر مفتوح يغلق المحرر وحده (كزر «إلغاء»)، وإلا أغلق المعاينة
  const handleEscape = () => (editing ? discardDraft(null) : handleClose());

  const subjectLabel = {
    award: 'للعطاء الموصى به',
    tie: 'لأوطأ العطاءات المتقاربة',
    referral: 'لأقل العطاءات (المقترح عرضه للتفاوض)',
    retender: 'لأقل العطاءات',
    'no-estimate': 'للعطاء المعروض'
  }[rec.kind];

  // توقيعات المحضر: رئيس اللجنة ثابت دائماً، وعدد الأعضاء يتبع حجم اللجنة الفعلي المُدخل في الإعدادات
  const signatories = [
    ...(project.committeeMembers || []).map(name => ({ role: 'عضو لجنة التحليل', name })),
    { role: 'رئيس لجنة التحليل والتقييم', name: project.committeeChairman }
  ];


  // يُعرض في body مباشرة (لا داخل شجرة الواجهة) فتخفي قاعدة الطباعة في index.css بقية النظام،
  // ويُطبع المحضر وحده بطوله الكامل بدل أن يُقص عند حد النافذة ويتكرر فوق الواجهة
  return createPortal(
    <div ref={dialogRef} className="print-report-portal fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4 print:static print:block print:bg-white print:p-0 print:backdrop-blur-none"
      role="dialog" aria-modal="true" aria-label="معاينة وطباعة محضر التحليل">
      <EscapeCloses onEscape={handleEscape} />
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-5xl max-h-[95vh] flex flex-col overflow-hidden print:max-w-none print:max-h-none print:overflow-visible print:rounded-none print:shadow-none print:border-0 print:block">
        
        {/* Controls Bar */}
        <div className="p-4 bg-slate-950 text-white flex items-center justify-between no-print border-b border-amber-500/30">
          <div className="flex items-center gap-2">
            <Printer className="w-5 h-5 text-amber-400" />
            <h2 className="text-base font-bold">معاينة وطباعة محضر التحليل</h2>
          </div>
          
          <div className="flex items-center gap-3">
            {/* بلا عطاءات محلَّلة لا أثر للمربع */}
            {!noBids && !noneAnalysed && (
            <div className="flex flex-col items-start gap-0.5">
              <label className="flex items-center gap-1.5 text-white text-xs font-bold cursor-pointer">
                <input
                  type="checkbox"
                  className="accent-amber-500"
                  aria-describedby={weightingNeeded && !showWeighted ? 'weighted-table-warning' : undefined}
                  checked={showWeighted}
                  onChange={e => setWeightedOverride(e.target.checked)}
                />
                طباعة جدول الأسعار الموزونة
              </label>
              {/* منطقة إعلان ثابتة يتغير نصها، فيقرأ قارئ الشاشة التنبيه لحظة إلغاء المربع والتركيز عليه */}
              <span id="weighted-table-warning" role="status" className="text-[11px] font-bold text-amber-400">
                {weightingNeeded && !showWeighted ? 'نص التوصية يحيل إلى الأسعار الموزونة: أرفق جدولها بالمحضر' : ''}
              </span>
            </div>
            )}
            <button
              onClick={handlePrint}
              className="flex items-center gap-1.5 bg-amber-600 hover:bg-amber-700 text-slate-950 text-xs font-black px-4 py-2 rounded-xl shadow-sm cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              طباعة فورية
            </button>
            <button onClick={handleClose} aria-label="إغلاق" className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable Document */}
        <div className="flex-1 overflow-y-auto p-8 sm:p-12 bg-white text-slate-900 print:p-0 print:m-0 print:overflow-visible">
          
          {/* Official Header */}
          <div className="border-b-2 border-slate-900 pb-4 mb-6 text-center relative">
            <div className="flex items-center justify-between mb-2">
              <div className="text-right text-xs font-bold text-slate-700">
                {/* المحضر محضر اللجنة: باسمها يُكتب الرأس وحده، فاللجنة ليست الجهة المتعاقدة (قرار أسامة 2026-11-09).
                    بلا اسم لجنة يبقى الرأس باسم الجهة كما كان */}
                {committeeName ? (
                  <div className="text-amber-900 font-extrabold text-sm">{committeeName}</div>
                ) : project.entityName && (
                  <div className="text-amber-900 font-extrabold text-sm">{project.entityName}</div>
                )}
              </div>

              <div className="text-left text-xs font-bold text-slate-700">
                {/* العدد رقم محضر لجنة التحليل، والتاريخ يوم توقيعه: يُكتبان باليد (قرار أسامة 2026-10-23) */}
                <div>العدد: <span className="inline-block w-24 border-b border-dotted border-slate-500"></span></div>
                <div>التاريخ: <span className="inline-block w-24 border-b border-dotted border-slate-500"></span></div>
              </div>
            </div>

            {/* لجنة التحليل لا تفتح العطاءات ولا ترسي (لجنة الفتح مستقلة، والتحليل توصية)؛ رقم الطلبية في العنوان */}
            <h2 className="text-lg font-black text-slate-900 mt-3">
              محضر تحليل طلبية{project.referenceNumber?.trim() && <> (<bdi>{project.referenceNumber.trim()}</bdi>)</>}
            </h2>
            <div className="text-xs text-slate-600 mt-1 font-semibold">
              مشروع / طلبية: {project.title}
              {contractTypeInfo(project.contractType) && <> — نوع العقد: {contractTypeInfo(project.contractType)!.label}</>}
              {budgetTypeInfo(project.budgetType) && <> — نوع الموازنة: {budgetTypeInfo(project.budgetType)!.label}</>}
            </div>
            {tenderDetailParts(project).length > 0 && (
              <div className="text-xs text-slate-600 mt-1 font-semibold">
                {tenderDetailParts(project).join(' — ')}
              </div>
            )}
          </div>

          {noBids && (
            <div className="mb-6">
              <h3 className="font-black text-slate-900 text-xs mb-2 bg-slate-100 p-2 rounded border border-slate-300">
                {singleBidFirstAnnouncement(project) ? 'أولاً: ورد عطاء واحد فقط في الإعلان الأول.' : 'أولاً: لم يرد أي عطاء خلال مدة تقديم العطاءات.'}
              </h3>
            </div>
          )}

          {!noBids && (<>
          {/* 1. جدول خلاصة كافة العروض والموقف التجاري */}
          <div className="mb-6">
            <h3 className="font-black text-slate-900 text-xs mb-2 bg-slate-100 p-2 rounded border border-slate-300">
              {noneAnalysed
                ? 'أولاً: استُبعدت العطاءات المقدمة كلها قبل التحليل التجاري، فلم تُحلَّل ولم تُقارن بالكلفة التخمينية.'
                : 'أولاً: خلاصة العروض التجارية المقدمة وموقف الاستبعاد والتوصية:'}
            </h3>
            {pendingErrors > 0 && (
              <div className="no-print mb-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                {pendingErrors === 2
                  ? `بقيت ${itemsCountText(2)} فيهما أخطاء لم تقرر فيهما اللجنة`
                  : `بقيت ${itemsWithErrorsText(pendingErrors)} لم تقرر فيها اللجنة`}، فالمبالغ والترتيب في هذا المحضر قد تتغير بعد التدقيق. (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}

            {!noneAnalysed && (
            <table className="w-full text-xs text-right border-collapse border border-slate-400 mb-4">
              <thead className="bg-slate-200 font-bold border-b border-slate-400">
                <tr>
                  <th className="border border-slate-300 p-2 text-center w-8">ت</th>
                  <th className="border border-slate-300 p-2">اسم الشركة / المجهز</th>
                  {showStated ? (<>
                    <th className="border border-slate-300 p-2 text-center">المبلغ المدون في العطاء</th>
                    <th className="border border-slate-300 p-2 text-center">المبلغ بعد التدقيق الحسابي</th>
                  </>) : (
                    <th className="border border-slate-300 p-2 text-center">مبلغ العطاء المقدم</th>
                  )}
                  <th className="border border-slate-300 p-2 text-center">الانحراف الكلي %</th>
                  <th className="border border-slate-300 p-2 text-center">الانحراف الجزئي %</th>
                  {ratioShown && <th className="border border-slate-300 p-2 text-center">النسبة السعرية</th>}
                  <th className="border border-slate-300 p-2 text-center">الموقف التجاري والرقابي</th>
                </tr>
              </thead>
              <tbody>
                {/* شركة بلا مبالغ ليست عطاءً فلا تُدرج في المحضر (انظر hasBidAmounts) */}
                {/* بالمبلغ بعد التصحيح تصاعدياً والمستبعد آخراً (utils/bidEvaluation.ts) */}
                {evaluateBids(project).map((b, idx) => {
                  // معيار الاستبعاد التجاري وفق الجدول المعتمد: تجاوز الانحراف الكلي للحد المعتمد فقط
                  // (الانحراف الجزئي مؤشر استرشادي في الجدول المعتمد ولا يُستخدم فيه كسبب استبعاد مستقل)
                  const isExcluded = isCommerciallyExcluded(b, exclusion);
                  const isRejected = b.status === 'disqualified';
                  const isRec = rec.kind === 'award' && b.id === rec.primary?.id;
                  const isClose = rec.kind === 'tie' && rec.closeBids.some(c => c.id === b.id);

                  return (
                    <tr key={b.id} className={isRec || isClose ? 'bg-emerald-50 font-bold' : isExcluded || isRejected ? 'bg-rose-50' : ''}>
                      <td className="border border-slate-300 p-2 text-center">{idx + 1}</td>
                      <td className="border border-slate-300 p-2 font-bold">{b.name}</td>
                      {showStated && (
                        <td className="border border-slate-300 p-2 text-center">{b.statedTotal ? formatNumber(b.statedTotal) : '—'}</td>
                      )}
                      <td className="border border-slate-300 p-2 text-center font-bold">{formatNumber(b.totals.totalBidderAmount)}</td>
                      {/* قبل الكلفة التخمينية: «—» بدل أصفار توحي بالمطابقة */}
                      {rec.kind === 'no-estimate' ? (
                        <td colSpan={ratioShown ? 3 : 2} className="border border-slate-300 p-2 text-center text-slate-500">بانتظار الكلفة التخمينية</td>
                      ) : (<>
                        <td className="border border-slate-300 p-2 text-center">{signedLtr(formatPercent(b.totals.totalDeviationPercent, 2, exclusion))}</td>
                        <td className="border border-slate-300 p-2 text-center">{b.totals.partialDeviationPercent.toFixed(2)}%</td>
                        {ratioShown && <td className="border border-slate-300 p-2 text-center font-mono">{b.totals.overallPriceRatio.toFixed(4)}</td>}
                      </>)}
                      <td className="border border-slate-300 p-2 text-center font-bold">
                        {isRejected ? (
                          <span className="text-rose-800">{exclusionLegalLabels(b) ? `مستبعد — ${exclusionLegalLabels(b)}` : 'مستبعد بقرار اللجنة'}</span>
                        ) : isExcluded ? (
                          <span className="text-rose-800">مستبعد تجارياً — المادة (13)/ثالثاً/أ</span>
                        ) : isRec ? (
                          <span className="text-emerald-800">★ موصى بالإحالة</span>
                        ) : isClose ? (
                          <span className="text-emerald-800">متقارب — للمفاضلة</span>
                        ) : rec.kind === 'no-estimate' ? (
                          <span className="text-slate-500">بانتظار الكلفة التخمينية</span>
                        ) : (
                          <span className="text-slate-700">مؤهل تجارياً</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            )}
            {/* العرض المخفّض بعد التفاوض (المادة 16/ثانياً/ي): جملة لكل عطاء ذي مبالغ له عرض سابق */}
            {evaluateBids(project).map(b => {
              const summary = reducedOfferSummary(b);
              const line = reducedOfferReportLine(project, b);
              if (!summary || !line) return null;
              return (
                <React.Fragment key={`reduced-${b.id}`}>
                  <p className="text-xs leading-relaxed mb-2">{line}</p>
                  {summary.notReduced && (
                    <div className="no-print mb-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                      مبلغ عطاء ({b.name}) لم ينخفض عن العرض السابق، فراجِع ما أُدخل قبل الطباعة. (هذه الملاحظة لا تظهر في الطباعة)
                    </div>
                  )}
                </React.Fragment>
              );
            })}
            {signatures.length > 0 && !adopted && (
              <div className="border border-slate-300 rounded-xl p-3 text-xs leading-relaxed bg-white space-y-1">
                <strong>التصحيح الحسابي وتوقيع مقدمي العطاءات (ضوابط رقم (4) خامساً/ب/3):</strong>
                {signatures.map(s => (
                  <p key={s.bidder.id}>
                    صحّحت اللجنة ({s.corrected}) فقرة في عطاء ({s.bidder.name})،
                    {s.signed === s.corrected
                      ? ` وحضر المجهز ووقّع وختم إزاء التصحيح${s.corrected > 1 ? ' فيها جميعاً' : ''}.`
                      : <> {s.signed > 0 ? `ووقّع المجهز وختم إزاء (${s.signed}) منها، وبانتظار توقيعه وختمه` : 'وبانتظار توقيع المجهز وختمه'} إزاء
                        التصحيح في {s.unsigned.length > 1 ? 'الفقرات' : 'الفقرة'}: <bdi>{s.unsigned.join('، ')}</bdi>.</>}
                  </p>
                ))}
              </div>
            )}
            {withReasons.length > 0 && (
              <div className="border border-slate-300 rounded-xl p-3 text-xs leading-relaxed bg-white mt-3">
                <strong>أسباب استبعاد العطاءات:</strong>
                {withReasons.map(b => (
                  <div key={b.id} className="mt-1.5">
                    <p>استُبعد عطاء (<bdi>{b.name}</bdi>){hasBidAmounts(b) ? '' : noneAnalysed ? '' : ' قبل التحليل التجاري، فلم يُحلَّل ولم يُدرج في الجدول أعلاه،'} {b.exclusionReasons!.length > 1 ? 'للأسباب الآتية' : 'للسبب الآتي'}:</p>
                    <ol className="list-decimal pr-6 space-y-0.5">
                      {b.exclusionReasons!.map((r, i) => <li key={i}>{reasonLine(r, project)}</li>)}
                    </ol>
                  </div>
                ))}
                <LegalTextsList keys={exclusionKeys} />
              </div>
            )}
            {withoutReasons.map(b => (
              <div key={b.id} className="no-print mt-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                لم تُذكر أسباب استبعاد عطاء ({b.name})؛ تُسجَّل من «أسباب الاستبعاد». (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            ))}
            {bidBondReasonConflicts(project).map(b => (
              <div key={`bond-${b.id}`} className="no-print mt-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                سبب استبعاد عطاء ({b.name}) يتعلق بالتأمينات الأولية، وأسلوب التعاقد في هذه المناقصة يُعفي منها (المادة (27)/أولاً/هـ): احذف السبب من «أسباب الاستبعاد»، أو صحّح أسلوب التعاقد من «إعدادات المناقصة» إن كُتب خطأً. (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            ))}
            {needsOpinionSource(project) && (
              <div className="no-print mt-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                لم يُذكر مصدر الرأي الفني (الفنيون المستعان بهم وكتابهم). (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}
          </div>

          {/* 2. التحليل التفصيلي للفقرات للعطاء الموصى به */}
          {!noneAnalysed && (
          <div className="mb-6">
            <h3 className="font-black text-slate-900 text-xs mb-2 bg-slate-100 p-2 rounded border border-slate-300">
              {showWeighted
                ? <>ثانياً: جدول التحليل المالي والأسعار الموزونة {subjectLabel} ({subject.name}):</>
                : <>ثانياً: التحليل المالي {subjectLabel} ({subject.name}):</>}
            </h3>

            <div className="bg-slate-50 border border-slate-300 rounded-xl p-3 mb-3 text-xs leading-relaxed">
              <div className={`grid grid-cols-2 ${ratioShown ? 'sm:grid-cols-4' : 'sm:grid-cols-3'} gap-3 font-semibold`}>
                <div><strong>الكلفة التخمينية:</strong> {formatCurrency(subject.totals.totalEstimatedAmount, project.currency)}</div>
                <div><strong>مبلغ العرض:</strong> {formatCurrency(subject.totals.totalBidderAmount, project.currency)}</div>
                {ratioShown && <div><strong>النسبة السعرية:</strong> {subject.totals.overallPriceRatio.toFixed(4)}</div>}
                <div><strong>الانحراف الكلي:</strong> {signedLtr(formatPercent(subject.totals.totalDeviationPercent, 2, exclusion))}</div>
              </div>
            </div>

            {showWeighted && (
            <table className="w-full text-xs text-right border-collapse border border-slate-400 mb-4">
              <thead className="bg-slate-100 font-bold border-b border-slate-400">
                <tr>
                  <th className="border border-slate-300 p-2 text-center w-8">ت</th>
                  <th className="border border-slate-300 p-2 text-center">المبلغ التخميني</th>
                  <th className="border border-slate-300 p-2 text-center">مبلغ المجهز</th>
                  <th className="border border-slate-300 p-2 text-center">نسبة الانحراف</th>
                  <th className="border border-slate-300 p-2 text-center">الفقرة المنحرفة (&gt;{project.deviationThreshold}%)</th>
                  <th className="border border-slate-300 p-2 text-center">النسبة السعرية</th>
                  <th className="border border-slate-300 p-2 text-center">الكمية</th>
                  <th className="border border-slate-300 p-2 text-center">المفرد الموزون</th>
                  <th className="border border-slate-300 p-2 text-center">المبلغ الموزون (المعتمد)</th>
                  <th className="border border-slate-300 p-2 text-center">التقييم</th>
                </tr>
              </thead>
              <tbody>
                {subject.items.map((item) => (
                  <tr key={item.id} className="border-b border-slate-300">
                    <td className="border border-slate-300 p-2 text-center font-bold">{item.itemNo}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold text-blue-900">{formatNumber(item.estimatedTotal)}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold text-indigo-900">{formatNumber(item.bidderTotal)}</td>
                    {/* فقرة بلا مبلغ تخميني لا تُقيَّم: «—» بدل 0.00% و«متوازن» */}
                    <td className="border border-slate-300 p-2 text-center font-bold">
                      {item.estimatedTotal > 0 ? signedLtr(`${item.deviationPercent > 0 ? '+' : ''}${item.deviationPercent.toFixed(2)}%`) : '—'}
                    </td>
                    <td className="border border-slate-300 p-2 text-center font-bold text-rose-800">
                      {item.deviatedAmount > 0 ? formatNumber(item.deviatedAmount) : '-'}
                    </td>
                    <td className="border border-slate-300 p-2 text-center font-mono">{item.estimatedTotal > 0 ? item.priceRatio.toFixed(4) : '—'}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold">{item.estimatedTotal > 0 ? formatNumber(item.quantity) : '—'}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold">{item.estimatedTotal > 0 ? formatNumber(item.weightedUnitPrice, 2) : '—'}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold text-purple-900">{item.estimatedTotal > 0 ? formatNumber(item.newPrice) : '—'}</td>
                    <td className="border border-slate-300 p-2 text-center font-bold">
                      {item.estimatedTotal > 0 ? (item.isDeviated ? 'منحرفة' : 'متوازن') : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="bg-slate-100 font-black border-t-2 border-slate-900">
                <tr>
                  <td className="border border-slate-400 p-2 text-center">المجموع</td>
                  <td className="border border-slate-400 p-2 text-center">{formatNumber(subject.totals.totalEstimatedAmount)}</td>
                  <td className="border border-slate-400 p-2 text-center">{formatNumber(subject.totals.totalBidderAmount)}</td>
                  <td className="border border-slate-400 p-2 text-center">{signedLtr(formatPercent(subject.totals.totalDeviationPercent, 2, exclusion))}</td>
                  <td className="border border-slate-400 p-2 text-center text-rose-800">{formatNumber(subject.totals.deviatedItemsSum)}</td>
                  <td className="border border-slate-400 p-2 text-center font-mono">{subject.totals.overallPriceRatio.toFixed(4)}</td>
                  <td className="border border-slate-400 p-2 text-center">-</td>
                  <td className="border border-slate-400 p-2 text-center">-</td>
                  <td className="border border-slate-400 p-2 text-center">{formatNumber(subject.totals.newPricesTotal)}</td>
                  <td className="border border-slate-400 p-2 text-center">-</td>
                </tr>
              </tfoot>
            </table>
            )}
            {/* حكم التوازن من مرحلة التحليل: بعد اختيار الترسية يبقى في المحضر ما استندت إليه التوصية وحده (عبارة
                التسعير في ثالثاً)، فظهوره معها توصيتان متناقضتان؛ مكانه أوليات المناقصة. قرار المستخدم 2026-10-21.
                ملاحظة تقريب الأسعار الموزونة تبقى مع جدولها */}
            {rec.kind !== 'no-estimate' && (!adopted || (showWeighted && (adjustedCount > 0 || Math.abs(residual) >= 0.005))) && (
              <div className="border border-slate-300 rounded-xl p-3 text-xs leading-relaxed bg-white">
                {!adopted && <>
                <strong>توازن العطاء (ضوابط رقم (4) سادساً/5):</strong> عدد الفقرات المنحرفة بالزيادة أكثر من ({threshold}%) هو ({balance.unbalancedCount}) من مجموع ({balance.itemCount}) فقرة، أي ({balance.unbalancedPercent.toFixed(2)}%) مقابل حد ({UNBALANCED_ITEMS_LIMIT_PERCENT}%)
                {balance.belowCount > 0 && <>، وعدد المنحرفة بالنقصان ({balance.belowCount}) للإحاطة</>}.
                {' '}<strong>الحكم: {BALANCE_VERDICT_LABEL[balance.verdict]}.</strong>
                {/* حكم النص وحده يوحي بأن اللجنة قبلت العطاء كما هو، فيُثبت قرارها بعده */}
                {offerFinal && <> <strong>وقرّرت اللجنة{balance.verdict === 'accept-as-is' ? ' مع ذلك' : ''} اعتماد العرض الموزون المثبت في (رابعاً).</strong></>}
                </>}
                {/* بعد الاختيار تبقى جملتا التقريب وحدهما، فلهما عنوان ولا تبدأ الثانية بواو بلا معطوف عليه */}
                {adopted && <strong>تقريب الأسعار الموزونة:</strong>}
                {showWeighted && adjustedCount > 0 && <> سُوّيت فروقات تقريب الأسعار الموزونة بتحميل أجزاء من الفلس على مفرد ({adjustedCount}) فقرة ليساوي مجموعها مبلغ العطاء.</>}
                {showWeighted && Math.abs(residual) >= 0.005 && <> {adjustedCount > 0 || !adopted ? 'وبقي' : 'بقي'} فرق تقريب قدره ({formatNumber(residual)}) تعذّرت تسويته بكميات الفقرات.</>}
              </div>
            )}
          </div>
          )}
          </>)}

          {/* 3. توصية وقرار اللجنة القانوني */}
          <div className="border border-slate-300 rounded-xl p-4 mb-8 text-xs leading-relaxed bg-slate-50">
            <h4 className="font-bold text-slate-900 mb-1 text-sm">{noBids || noneAnalysed ? 'ثانياً' : 'ثالثاً'}: توصية {committeeName || 'لجنة التحليل'}:</h4>

            {/* صياغة اللجنة: إعادة صياغة فقط، لا تضيف شروطاً (قرار أسامة 2026-10-23). أدواتها لا تُطبع */}
            {editable && !editing && (
              <div className="no-print mb-2 flex flex-wrap items-center gap-2 text-[11px] font-bold">
                {savedEdit && (
                  <span className="text-indigo-800">✎ تُطبع التوصية بصياغة اللجنة (عُدّلت في {localDate(new Date(savedEdit.editedAt))})</span>
                )}
                <button
                  type="button"
                  onClick={() => setDraft(savedEdit?.text ?? systemText)}
                  className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 cursor-pointer"
                >
                  <PenLine className="w-3.5 h-3.5" />
                  تعديل صياغة التوصية
                </button>
                {savedEdit && (
                  <button
                    type="button"
                    onClick={restoreSystem}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    استعادة صياغة النظام
                  </button>
                )}
              </div>
            )}
            {/* يبقى ظاهراً أثناء التحرير: فيه ما تغيّر مما تحتاجه الصياغة الجديدة */}
            {savedEdit && editChanges.length > 0 && (
              <div id="basis-change-alert" role="alert" className="no-print mb-2 p-2.5 bg-rose-50 border border-rose-300 rounded-lg text-rose-900 font-bold text-[11px]">
                ⚠️ صاغت اللجنة هذه التوصية ثم تغيّر ما بُنيت عليه: {editChanges.join('؛ ')}. راجع الصياغة أو استعد صياغة النظام قبل الطباعة. (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}
            {editing && (
              <div className="no-print mb-2 p-3 bg-white border border-indigo-300 rounded-lg space-y-2">
                <textarea
                  value={draft}
                  onChange={e => setDraft(e.target.value)}
                  dir="rtl"
                  rows={9}
                  autoFocus
                  aria-label="صياغة التوصية"
                  aria-describedby={editChanges.length > 0 ? 'basis-change-alert recommendation-edit-hint' : 'recommendation-edit-hint'}
                  className="w-full min-h-[8rem] resize-y text-xs leading-relaxed p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400"
                />
                <p id="recommendation-edit-hint" className="text-[11px] text-slate-600 font-semibold">
                  تعديل الصياغة لا يضيف إلى التوصية شروطاً ولا يغيّر سندها. كل سطر فقرة. قائمة النصوص المستند إليها وملاحظات المحضر تبقى كما يصوغها النظام.
                </p>
                <div className="flex flex-wrap gap-2 text-xs font-bold">
                  <button type="button" onClick={saveDraft} className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white cursor-pointer">
                    حفظ الصياغة
                  </button>
                  <button type="button" onClick={() => discardDraft(null)} className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 cursor-pointer">
                    إلغاء
                  </button>
                  {/* يُعطَّل بـ aria-disabled حين يطابق النص صياغة النظام: disabled ولا الإخفاء يُسقطان تركيز لوحة المفاتيح */}
                  {savedEdit && (
                    <button
                      type="button"
                      aria-disabled={draft?.trim() === systemText.trim()}
                      onClick={() => { if (draft?.trim() !== systemText.trim()) discardDraft(systemText); }}
                      className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 cursor-pointer aria-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-slate-100"
                    >
                      البدء من صياغة النظام الحالية
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* أثناء التحرير يبقى النص المحفوظ للطباعة وحدها */}
            <div className={editing ? 'hidden print:block' : undefined}>
              {savedEdit
                ? <p className="whitespace-pre-line">{signedLtr(savedEdit.text)}</p>
                : <RecommendationBlocks blocks={blocks} />}
            </div>

            {/* خارج نص التوصية: لا تحذفهما صياغة اللجنة */}
            {justification && (
              <div className="mt-2">
                <strong>مسوغات اختيار اللجنة (المادة (10)/أولاً/هـ):</strong>
                <p className="whitespace-pre-line">{justification}</p>
              </div>
            )}
            {candidates.length > 0 && (
              <div className="mt-2 break-inside-avoid">
                <strong>المناقصون المرشحون بالتسلسل (ضوابط رقم (4) أحد عشر/10):</strong>
                <ol className="list-decimal pr-6">
                  {candidates.map((b, i) => (
                    <li key={b.id}>
                      <bdi>{b.name}</bdi>
                      {b.nationality && <> — الجنسية: {b.nationality}</>}
                      {' '}— المبلغ: {money(b)} — الانحراف: {signedLtr(formatPercent(b.totals.totalDeviationPercent, 2, exclusion))}
                      {i === 0 && <strong> — الموصى بالإحالة عليه</strong>}
                    </li>
                  ))}
                </ol>
              </div>
            )}

            {missingBidData.length > 0 && rec.primary && (
              <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                💡 لم تُدخل ({missingBidData.join(' و')}) للعطاء الموصى به ({rec.primary.name}){missingBidData.some(v => v !== 'المدير المفوض') && '، وتوجب ضوابط رقم (4) أحد عشر/7 ذكر الجنسية ومدة التنفيذ أو التجهيز في التوصية'}: أدخلها من «بيانات العطاء» في تبويب «العطاءات والتدقيق». (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}

            {approval?.kind === 'missing' && (
              <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                💡 حدّد نوع الموازنة (استثمارية أو تشغيلية) في إعدادات المناقصة لتذكر التوصية صلاحية قبول العطاء الذي يزيد على الكلفة التخمينية والموافقة المطلوبة له (ضوابط رقم (2) رابعاً). (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}

            {rec.kind === 'tie' && (
              <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                💡 {equalPriceBids(rec.closeBids).length > 1 && <>قبل المفاضلة: خاطب مقدمي العطاءات المتساوية ({equalPriceBids(rec.closeBids).map(b => b.name).join('، ')}) لتقديم مبادراتهم إن لم تُقدَّم ابتداءً ({pref.clause})، وإن نصّت شروط المناقصة على جواز إرسائها على أكثر من متقدم وتساوت الشروط أيضاً فللجنة أن توصي بإرسائها عليها مجزّأة (المادة 15/رابعاً/أ). </>}بعد إجراء المفاضلة: اختر العطاء الفائز من «الدراسة والتوصية» بزر «اختيار للترسية»، فتتحول هذه الفقرة إلى توصية بالإحالة عليه. (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}

            {rec.kind === 'no-estimate' && (
              <div className="p-3 bg-rose-50 border border-rose-300 rounded-lg text-rose-900 font-bold">
                ⚠️ لم تُدخل الكلفة التخمينية بعد، فلا يمكن احتساب الانحرافات ولا تطبيق المادة (13)/ثالثاً/أ، ولذلك لا تُصاغ توصية. يرجى إدخال الكلفة التخمينية قبل اعتماد هذا المحضر.
              </div>
            )}

            {/* تذكير للجنة لا أساس للإحالة: يظهر في المعاينة ولا يُطبع (قرار المستخدم 2026-10-21). ملاحظة المفاضلة بعده تُطبع */}
            {rec.kind === 'award' && rec.chosenNotLowest && rec.eligible[0] && (
              <div className="no-print mt-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                📌 <strong>ملاحظة (المادة 10/أولاً/هـ):</strong> العطاء الموصى به ليس أوطأ العطاءات المؤهلة (الأوطأ: {rec.eligible[0].name} بمبلغ {money(rec.eligible[0])}). جهة التعاقد غير ملزمة بقبول أوطأ العطاءات، ويجب تثبيت مسوغات اختيار اللجنة في التقرير النهائي: ما يُحفظ في المربع أدناه يُطبع بعد نص التوصية. (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}
            {rec.chosenNotLowest && onSaveAwardJustification && (
              <div className="no-print mt-2 p-3 bg-white border border-indigo-300 rounded-xl space-y-2">
                <label htmlFor="award-justification" className="block font-black text-slate-900">مسوغات اختيار اللجنة عطاءً غير الأوطأ</label>
                <textarea id="award-justification" dir="rtl" rows={3}
                  aria-describedby={justification ? undefined : 'award-justification-missing'}
                  value={justificationDraft ?? justification ?? ''}
                  onChange={e => setJustificationDraft(e.target.value)}
                  className="w-full resize-y text-xs leading-relaxed p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400" />
                {!justification && (
                  <p id="award-justification-missing" className="text-[11px] font-bold text-amber-800">لم يُحفظ مبرر، فيُطبع المحضر بلا مسوغات.</p>
                )}
                {/* aria-disabled لا disabled: التعطيل بعد الحفظ كان يُسقط تركيز لوحة المفاتيح */}
                <button type="button" aria-disabled={!justificationDirty}
                  onClick={() => { if (!justificationDirty) return; const err = onSaveAwardJustification(justificationDraft ?? ''); if (err) window.alert(err); else setJustificationDraft(null); }}
                  className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer aria-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-indigo-600">
                  حفظ المبرر
                </button>
              </div>
            )}

            {(exclusion !== 20 || threshold !== 20) && rec.kind !== 'no-estimate' && !noBids && !noneAnalysed && !project.thresholdBasis?.trim() && (
              <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                💡 حد مختلف عن نص التعليمات (20%): اكتب سنده في إعدادات المناقصة (سند الحد المعتمد). (هذه الملاحظة لا تظهر في الطباعة)
              </div>
            )}

            {rec.kind === 'award' && rec.closeBids.length > 1 && (
              <div className="mt-2 p-2.5 bg-amber-50 border border-amber-300 rounded-lg text-amber-900 font-bold text-[11px]">
                📌 <strong>ملاحظة ({pref.clause} — معايير المفاضلة):</strong> العطاءات ({rec.closeBids.map(b => b.name).join('، ')}) {rec.exactTie ? 'متساوية في مبالغها' : `متقاربة لغاية (${PREFERENCE_BAND_PERCENT}%) من الكلفة التخمينية`}، فيجب أن تستند المفاضلة بينها إلى معايير المفاضلة المحوّلة لقيمة مالية (مثل: {pref.examples})، وأن تُثبت نتيجتها في التقرير.
              </div>
            )}

            {/* أساس المفاضلة (ضوابط رقم (5)): يُطبع ما سجّلته اللجنة لكل عطاء متقارب، تلقائياً كقائمة النصوص الرسمية.
                لا يرتّب النظام به ولا يحسب مبلغاً مقارناً */}
            {rec.kind !== 'no-estimate' && rec.closeBids.length > 1 && (project.preferenceInitiatives?.length ?? 0) > 0 && (() => {
              const noRecord = rec.closeBids.filter(b => !preferenceRecordOf(project, b.id));
              const noValue = rec.closeBids.flatMap(b => (preferenceRecordOf(project, b.id)?.items ?? [])
                .filter(i => i.value === undefined).map(i => `${i.type} لعطاء (${b.name})`));
              return (
                <>
                  <div className="mt-2 text-[11px] leading-relaxed">
                    <strong>أساس المفاضلة ({pref.clause}):</strong>
                    <ul className="list-disc pr-5">
                      {rec.closeBids.map(b => {
                        const r = preferenceRecordOf(project, b.id);
                        if (!r) return null;
                        return (
                          <li key={b.id}>
                            <bdi>{b.name}</bdi>:{' '}
                            {r.hasInitiative && r.items.length > 0
                              ? r.items.map((i, k) => (
                                <React.Fragment key={k}>
                                  {k > 0 && '؛ '}
                                  {i.type}: {i.description}
                                  {i.value !== undefined && ` — القيمة المالية: ${formatCurrency(i.value, project.currency)}`}
                                  {i.completedOnRequest && ' (بطلب من اللجنة)'}
                                </React.Fragment>
                              ))
                              : r.requestedNoReply ? 'طُلبت منه المبادرات ولم يقدّم' : 'لم يقدّم مبادرات'}
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                  {noRecord.length > 0 && (
                    <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                      💡 {noRecord.map(b => `لم يُسجَّل أساس المفاضلة لعطاء (${b.name})`).join('؛ ')}. (هذه الملاحظة لا تظهر في الطباعة)
                    </div>
                  )}
                  {noValue.length > 0 && (
                    <div className="no-print mt-2 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
                      💡 لم تُذكر القيمة المالية لمبادرة: {noValue.join('؛ ')} — المعايير تُحوَّل لقيمة مالية لأغراض المفاضلة. (هذه الملاحظة لا تظهر في الطباعة)
                    </div>
                  )}
                </>
              );
            })()}

            {rec.kind !== 'no-estimate' && <>
              {!noBids && !noneAnalysed && <ThresholdBasisSentence exclusion={exclusion} item={threshold} basis={project.thresholdBasis} />}
              <LegalTextsList keys={legalKeys} />
            </>}
          </div>

          {/* مربع تسجيل أوجه الخلاف (ضوابط (4) أحد عشر/6): للمعاينة وحدها، لا يُطبع */}
          {onSaveDissent && rec.kind !== 'no-estimate' && (
            <div className="no-print mb-6 p-3 bg-white border border-indigo-300 rounded-xl text-xs space-y-2">
              <label htmlFor="dissent-note" className="block font-black text-slate-900">أوجه الخلاف في الرأي بين أعضاء اللجنة (اختياري)</label>
              <p id="dissent-hint" className="text-[11px] text-slate-600 font-semibold">
                إن اختلف أعضاء اللجنة فتُثبَّت أوجه الخلاف في التقرير النهائي، ويُحسم الخلاف بالتصويت بالأغلبية داخل اللجنة، وعند تساوي الأصوات يرجح الجانب الذي فيه رئيس اللجنة. كل سطر يُطبع على سطر، ولا يُطبع شيء إن تُرك المربع فارغاً.
              </p>
              <textarea id="dissent-note" dir="rtl" rows={4} aria-describedby="dissent-hint"
                value={dissentDraft ?? project.dissentNote ?? ''}
                onChange={e => setDissentDraft(e.target.value)}
                className="w-full resize-y text-xs leading-relaxed p-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-400" />
              <details className="font-normal">
                <summary className="cursor-pointer font-bold text-indigo-800 underline">النص الرسمي</summary>
                <blockquote className="mt-1 rounded-lg border border-indigo-100 bg-white px-3 py-2 leading-relaxed text-slate-700">
                  <span className="font-bold">{LEGAL_TEXTS.ann4_11_6.label}:</span> «{LEGAL_TEXTS.ann4_11_6.text}» (ص {LEGAL_TEXTS.ann4_11_6.page})
                </blockquote>
              </details>
              <button type="button" aria-disabled={!dissentDirty}
                onClick={() => { if (!dissentDirty) return; const err = onSaveDissent(dissentDraft ?? ''); if (err) window.alert(err); else setDissentDraft(null); }}
                className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer aria-disabled:opacity-50 aria-disabled:cursor-not-allowed aria-disabled:hover:bg-indigo-600">
                حفظ أوجه الخلاف
              </button>
            </div>
          )}

          {/* أوجه الخلاف في الرأي: تُطبع إن كُتبت وحدها، وبغيابها لا يتغير المحضر بحرف */}
          {(() => {
            const dissent = dissentBlock(project);
            return dissent && (
              <div className="border border-slate-300 rounded-xl p-4 mb-8 text-xs leading-relaxed break-inside-avoid">
                <h4 className="font-bold text-slate-900 mb-1 text-sm">{dissent.title}:</h4>
                {dissent.lines.map((l, i) => <p key={i}>{l}</p>)}
                <p className="mt-2">
                  وفق <strong>{LEGAL_TEXTS[dissent.legalKey].label}</strong>: «{LEGAL_TEXTS[dissent.legalKey].text}»
                </p>
              </div>
            );
          })()}

          {offer && (
            <div className="mb-6">
              <h3 className="font-black text-slate-900 text-xs mb-2 bg-slate-100 p-2 rounded border border-slate-300">
                رابعاً: العرض الموزون لعطاء ({subject.name}) — {offer.origin === 'formula' ? 'بالمعادلة (التخميني × النسبة السعرية)' : 'جدول المجهز المعدل'}{offerFinal ? '' : ' (غير نهائي)'}:
              </h3>
              <p className="text-xs mb-2">
                مجموع العرض الموزون ({formatNumber(offerState?.offerSum ?? 0)}) {Math.abs(offerState?.diff ?? 0) < 0.005 ? 'مساوٍ لمبلغ العطاء بعد التصحيح' : `يختلف عن مبلغ العطاء بعد التصحيح بمقدار (${formatNumber(offerState?.diff ?? 0)})`}، وعدد الفقرات المعدّلة ({editedItems.length}).
              </p>
              {/* جدول فقرات العرض اختياري كجدول (ثانياً): يتبع مربع الطباعة، ويبقى سطر الخلاصة فتصح إحالة التوصية إلى (رابعاً) */}
              {editedItems.length > 0 && showWeighted && (
                <table className="w-full text-xs text-right border-collapse border border-slate-400">
                  <thead className="bg-slate-100 font-bold">
                    <tr>
                      <th className="border border-slate-300 p-2 text-center">ت</th>
                      <th className="border border-slate-300 p-2">الوصف</th>
                      <th className="border border-slate-300 p-2 text-center">الكمية</th>
                      <th className="border border-slate-300 p-2 text-center">المبلغ بعد التصحيح</th>
                      <th className="border border-slate-300 p-2 text-center">مفرد العرض الموزون</th>
                      <th className="border border-slate-300 p-2 text-center">مبلغ العرض الموزون</th>
                    </tr>
                  </thead>
                  <tbody>
                    {editedItems.map(i => (
                      <tr key={i.id}>
                        <td className="border border-slate-300 p-2 text-center">{i.itemNo}</td>
                        <td className="border border-slate-300 p-2">{i.description}</td>
                        <td className="border border-slate-300 p-2 text-center">{formatNumber(i.quantity)}</td>
                        <td className="border border-slate-300 p-2 text-center">{formatNumber(i.bidderTotal)}</td>
                        <td className="border border-slate-300 p-2 text-center font-bold">{formatNumber(i.offerUnitPrice ?? 0)}</td>
                        <td className="border border-slate-300 p-2 text-center font-bold">{formatNumber(i.offerTotal ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {pages && !noBids && !noneAnalysed && (
            <div className="mb-6">
              <h3 className="font-black text-slate-900 text-xs mb-2 bg-slate-100 p-2 rounded border border-slate-300">
                ملخص صفحات عطاء ({subject.name}):
              </h3>
              <table className="w-full text-xs text-right border-collapse border border-slate-400">
                <thead className="bg-slate-100 font-bold">
                  <tr>
                    <th className="border border-slate-300 p-2 text-center">الصفحة</th>
                    <th className="border border-slate-300 p-2 text-center">عدد الفقرات</th>
                    <th className="border border-slate-300 p-2 text-center">كما دوّنه المجهز</th>
                    <th className="border border-slate-300 p-2 text-center">بعد التصحيح الحسابي</th>
                    {offer && <th className="border border-slate-300 p-2 text-center">العرض الموزون{offerFinal ? '' : ' (غير نهائي)'}</th>}
                  </tr>
                </thead>
                <tbody>
                  {pages.rows.map(r => (
                    <tr key={r.page ?? 'none'}>
                      <td className="border border-slate-300 p-2 text-center">{r.page ?? 'فقرات بلا صفحة'}</td>
                      <td className="border border-slate-300 p-2 text-center">{r.itemCount}</td>
                      <td className="border border-slate-300 p-2 text-center">{formatNumber(r.stated)}</td>
                      <td className="border border-slate-300 p-2 text-center">{formatNumber(r.corrected)}</td>
                      {offer && <td className="border border-slate-300 p-2 text-center font-bold">{formatNumber(r.offer)}</td>}
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-100 font-black">
                  <tr>
                    <td className="border border-slate-400 p-2 text-center">المجموع</td>
                    <td className="border border-slate-400 p-2 text-center">{subject.items.length}</td>
                    <td className="border border-slate-400 p-2 text-center">{formatNumber(pages.totals.stated)}</td>
                    <td className="border border-slate-400 p-2 text-center">{formatNumber(pages.totals.corrected)}</td>
                    {offer && <td className="border border-slate-400 p-2 text-center">{formatNumber(pages.totals.offer)}</td>}
                  </tr>
                </tfoot>
              </table>
            </div>
)}

          {(!project.committeeChairman?.trim() || !project.committeeMembers?.some(m => m.trim())) && (
            <div className="no-print mb-3 p-2.5 bg-sky-50 border border-sky-300 rounded-lg text-sky-900 font-bold text-[11px]">
              💡 {project.committeeChairman?.trim() ? 'أسماء أعضاء اللجنة غير مُدخلة' : project.committeeMembers?.some(m => m.trim()) ? 'اسم رئيس اللجنة غير مُدخل' : 'اسم رئيس اللجنة وأسماء أعضائها غير مُدخلة'}، وتُطبع مع التوقيعات: تُدخل من «إعدادات المناقصة». (هذه الملاحظة لا تظهر في الطباعة)
            </div>
          )}

          {/* 4. توقيعات اللجنة (رئيس اللجنة ثابت + عدد الأعضاء حسب حجم اللجنة الفعلي) */}
          {/* حاوية block تمنع انقسام التواقيع بين صفحتين: break-inside على حاوية grid قد لا يُحترم عند الطباعة.
              break-before-avoid: لا تبدأ التواقيع صفحة وحدها بلا نص معها، فينتقل معها آخر ما قبلها */}
          <div className="break-inside-avoid break-before-avoid">
          <div
            className="grid gap-6 pt-6 text-center text-xs font-bold"
            style={{ gridTemplateColumns: `repeat(${Math.min(signatories.length, 3)}, minmax(0, 1fr))` }}
          >
            {signatories.map((s, idx) => (
              <div key={idx} className="border-t border-slate-400 pt-2">
                <div>{s.role}</div>
                {s.name && <div className="text-slate-900 font-extrabold mt-0.5">{s.name}</div>}
                <div className="mt-6 text-slate-600">التوقيع: .....................</div>
              </div>
            ))}
          </div>
          </div>

        </div>

      </div>
    </div>
  , document.body);
};
