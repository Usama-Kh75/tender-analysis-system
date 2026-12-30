import { useCallback, useState } from 'react';
import { performUndo, recordSave, undoableEntry, type UndoEntry } from './utils/undo';
import { UndoBar, type UndoNotice } from './components/UndoBar';
import { unitPriceOutliers } from './utils/unitOutliers';
import { lastBackupTime } from './utils/backupStatus';
import { isSaveBlocked } from './utils/storageService';
import { chosenWinnerName, noBidsStatusPreset } from './utils/statusPreset';
import { localDate } from './utils/localDate';
import { hasBidAmounts, exclusionThresholdOf, offerWinner } from './utils/recommendation';
import { tenderPath, unpricedCount, type NextStepAction } from './utils/tenderPath';
import { reducedOfferDefault, reducedOfferTargets, type ReducedOfferLetter } from './utils/reducedOffer';
import { ReducedOfferCard } from './components/ReducedOfferCard';
import { exportTenderToExcel } from './utils/excelService';
import { isOfferLocked, offerStatus, offerDeviationTotals } from './utils/weightedOffer';

import { Navbar } from './components/Navbar';
import { KPIStatsCards } from './components/KPIStatsCards';
import { BOQTable } from './components/BOQTable';
import { WeightedOfferBar } from './components/WeightedOfferBar';
import { ReadingReliabilityCard } from './components/ReadingReliabilityCard';
import { readingReliability } from './utils/readingReliability';
import { WeightedOfferControl } from './components/WeightedOfferControl';
import { ChartsView } from './components/ChartsView';
import { StatusWindow } from './components/modals/StatusWindow';
import { StudyView } from './components/StudyView';
import { ReportView } from './components/ReportView';
import { StartScreen } from './components/StartScreen';
import { HelpWindow } from './components/modals/HelpWindow';
import { DuplicateManagerAlert } from './components/DuplicateManagerAlert';
import { ProjectHeader, type StageLockNotice } from './components/ProjectHeader';
import { openStage, stageGate } from './utils/stageLock';
import { BidderCards } from './components/BidderCards';
import { NoBidsCard, SingleBidAnalysisNote } from './components/NoBidsCard';
import { singleBidEligible, singleBidFirstAnnouncement, withoutAnalysis } from './utils/tenderDetails';
import { PreferenceBasisModal } from './components/modals/PreferenceBasisModal';
import { BidValidityModal } from './components/modals/BidValidityModal';
import { initialAuditFilter, type AuditFilter } from './utils/tableFilters';
import { AppFooter } from './components/AppFooter';

import { SmartTableImportModal } from './components/modals/SmartTableImportModal';
import { ManualEntryModal } from './components/modals/ManualEntryModal';
import { ImageOcrModal, OcrHandoff } from './components/modals/ImageOcrModal';
import { MultiBidderMatrix } from './components/modals/MultiBidderMatrix';
import { AuditTrailModal } from './components/modals/AuditTrailModal';
import { BidderRecordModal } from './components/modals/BidderRecordModal';
import { CorrectionNoticeModal } from './components/modals/CorrectionNoticeModal';
import { CommitteeNameModal } from './components/modals/CommitteeNameModal';
import { ExclusionReasonsModal } from './components/modals/ExclusionReasonsModal';
import { createExclusionHandlers } from './app/exclusionHandlers';
import { ReadmitModal } from './components/modals/ReadmitModal';
import { createPreferenceHandlers } from './app/preferenceHandlers';
import { createClarificationHandlers } from './app/clarificationHandlers';
import { ClarificationsModal } from './components/modals/ClarificationsModal';
import { createCommitteeRecordHandlers } from './app/committeeRecordHandlers';
import { createReducedOfferHandlers } from './app/reducedOfferHandlers';
import { saveCommitteeName } from './utils/committeeName';
import { StatusSheetModal } from './components/modals/StatusSheetModal';
import { ProjectSettingsModal } from './components/modals/ProjectSettingsModal';
import { PageBreaksModal } from './components/modals/PageBreaksModal';
import { PageSummaryTable } from './components/PageSummaryTable';
import { PrintReportModal } from './components/modals/PrintReportModal';
import { NewProjectModal } from './components/modals/NewProjectModal';
import { ProjectsBrowserModal } from './components/modals/ProjectsBrowserModal';
import { UpdateNotice } from './components/UpdateNotice';
import { RecoveryNotice } from './components/RecoveryNotice';
import { ForeignDomNotice } from './components/ForeignDomNotice';
import { RESUMED_STATE, type MainTab } from './resume';
import type { TenderProject } from './types/tender';

import { useProjectStore } from './app/useProjectStore';
import { createEditContext } from './app/editContext';
import { createItemHandlers } from './app/itemHandlers';
import { createOfferHandlers } from './app/offerHandlers';
import { createImportHandlers } from './app/importHandlers';
import { createBidderHandlers } from './app/bidderHandlers';
import { createProjectHandlers } from './app/projectHandlers';
import { createRecommendationHandlers } from './app/recommendationHandlers';
import { createStatusHandlers } from './app/statusHandlers';
import { createStatusOrderHandlers } from './app/statusOrderHandlers';
import { downloadRecommendationEdits } from './utils/storageService';
import { APP_VERSION } from './changelog';

export function App() {
  const {
    projects, setProjects, statusOrders, setStatusOrders, committeeName, setCommitteeName, activeProjectId, setActiveId, loaded, recovered, backupMarks,
    unsaved, recordBackup, downloadRecovered, dismissRecovered
  } = useProjectStore();
  const [isCommitteeEditOpen, setIsCommitteeEditOpen] = useState(false);
  // «تراجع»: مكدس في الذاكرة وحدها يضيع بإغلاق الصفحة (utils/undo.ts)
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [undoNotice, setUndoNotice] = useState<UndoNotice | null>(null);
  const closeUndoNotice = useCallback(() => setUndoNotice(null), []);
  // بعد «حفظ والتحديث» يُستأنف التبويب الذي كان مفتوحاً (src/resume.ts)
  const [activeTab, setActiveTab] = useState<MainTab>(RESUMED_STATE?.tab ?? 'bids');
  // لوحة نواقص المرحلة المقفلة (utils/stageLock.ts)، والمناقصة التي ضُبط تبويبها
  const [lockNotice, setLockNotice] = useState<StageLockNotice | null>(null);
  const [gatedProjectId, setGatedProjectId] = useState<string | undefined>(undefined);

  // Modals
  const [isSmartImportOpen, setIsSmartImportOpen] = useState(false);
  const [smartImportDocType, setSmartImportDocType] = useState<'bidder' | 'estimated' | 'both'>('bidder');
  const [isOcrOpen, setIsOcrOpen] = useState(false);
  // ملفات PDF/صور سلّمتها نافذة الاستيراد الموحّدة لنافذة القراءة بالذكاء الاصطناعي (مع الوجهة)
  const [ocrHandoff, setOcrHandoff] = useState<OcrHandoff | null>(null);
  const [isMultiBidderOpen, setIsMultiBidderOpen] = useState(false);
  const [isAuditOpen, setIsAuditOpen] = useState(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  // نافذة «سجل العطاء» (المجهز المعني)؛ عرض بلا إدخال: خارج blockingWork
  const [recordBidderId, setRecordBidderId] = useState<string | null>(null);
  // نافذة الموقف (تفتح من زر الموقف في رأس المناقصة)
  const [isStatusOpen, setIsStatusOpen] = useState(false);
  // نموذج الموقف المعبّأ بعد اختيار الترسية؛ يُمسح بإغلاق النافذة
  const [statusPresetSeq, setStatusPresetSeq] = useState(0);
  // نموذج نافذة الموقف فيه إدخال لم يُحفظ (يمنع التحديث)
  const [isStatusDirty, setIsStatusDirty] = useState(false);
  // عنوان المناقصة في الرأس فيه نص لم يُحفظ (يمنع التحديث)
  const [isTitleDirty, setIsTitleDirty] = useState(false);
  const [isStatusSheetOpen, setIsStatusSheetOpen] = useState(false);
  const [isPrintOpen, setIsPrintOpen] = useState(false);
  const [isNewProjectOpen, setIsNewProjectOpen] = useState(false);
  const [isProjectsOpen, setIsProjectsOpen] = useState(false);
  const [isWhatsNewOpen, setIsWhatsNewOpen] = useState(false);
  // «مساعدة»: عرض بلا إدخال، خارج blockingWork
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isPageBreaksOpen, setIsPageBreaksOpen] = useState(false);
  const [isManualOpen, setIsManualOpen] = useState(false);
  // أرقام مكتوبة في «إدخال يدوي» لم تُحفظ بعد (يمنع التحديث)
  const [isManualDirty, setIsManualDirty] = useState(false);
  const [isRecEditing, setIsRecEditing] = useState(false);
  // نوافذ الدراسة (أساس المفاضلة، موانع الترسية) فيها إدخال لم يُحفظ (يمنع التحديث)
  const [isStudyDirty, setIsStudyDirty] = useState(false);
  // تاريخ إيعاز التحقق من المرشحين (الدراسة) وأوجه الخلاف (معاينة المحضر): إدخال لم يُحفظ يمنع التحديث
  const [isCheckDirty, setIsCheckDirty] = useState(false);
  const [isDissentDirty, setIsDissentDirty] = useState(false);
  const [isJustificationDirty, setIsJustificationDirty] = useState(false);
  const [chartsOpen, setChartsOpen] = useState(false);
  // عرض التدقيق على الجدول: يُفتح لمناقصة بعينها (يُغلق بتبديلها)، بمرشح ابتدائي وفقرة يُنزَل إليها
  const [auditProjectId, setAuditProjectId] = useState<string | null>(null);
  // إشعار تصحيح المجهز: مفتاحه مناقصة ومجهز فيُغلق وحده إذا تغيّر أحدهما (نافذة عرض بلا إدخال: خارج blockingWork)
  const [noticeKey, setNoticeKey] = useState<string | null>(null);
  const [auditInitialFilter, setAuditInitialFilter] = useState<AuditFilter>('pending');
  const [revealRequest, setRevealRequest] = useState<{ itemId: string; seq: number } | undefined>(undefined);
  const [auditFocusItemId, setAuditFocusItemId] = useState<string | undefined>(undefined);
  // العطاء الذي تُسجَّل أسباب استبعاده في نافذة «أسباب الاستبعاد»؛ null = مغلقة
  const [exclusionBidderId, setExclusionBidderId] = useState<string | null>(null);
  // نافذة إلغاء استبعاد عطاء (المجهز والحالة المختارة)؛ null = مغلقة
  const [readmit, setReadmit] = useState<{ bidderId: string; status: 'pending' | 'qualified' } | null>(null);
  // نافذة بيانات العطاء (المجهز المعني) وفيها إدخال لم يُحفظ (يمنع التحديث)
  const [validityBidderId, setValidityBidderId] = useState<string | null>(null);
  const [isValidityDirty, setIsValidityDirty] = useState(false);
  // نافذة المبادرات المقدَّمة مع العطاء (المجهز المعني) وفيها إدخال لم يُحفظ
  const [initiativesBidderId, setInitiativesBidderId] = useState<string | null>(null);
  const [isInitiativesDirty, setIsInitiativesDirty] = useState(false);
  // نافذة طلبات التوضيح (المجهز المعني) وفيها إدخال لم يُحفظ
  const [clarificationsBidderId, setClarificationsBidderId] = useState<string | null>(null);
  const [isClarificationsDirty, setIsClarificationsDirty] = useState(false);
  // اسم شركة مكتوب في بطاقة فرق عدد العطاءات ولم يُحفظ (يمنع التحديث)
  const [isGapNameDirty, setIsGapNameDirty] = useState(false);
  // كتاب العرض المخفّض مكتوب في بطاقته (المحضر) ولم يُستلم العرض بعد
  const [isReducedDirty, setIsReducedDirty] = useState(false);

  // نافذة مفتوحة فيها عمل لم يُطبَّق أو يُحفظ بعد: يُمنع التحديث حتى تُكمل أو تُغلق
  const blockingWork = loaded && (committeeName === null || isCommitteeEditOpen) ? 'اسم اللجنة'
    : isOcrOpen ? 'قراءة جدول من PDF / صورة'
    : isSmartImportOpen ? 'استيراد جدول'
    : isManualOpen && isManualDirty ? 'إدخال يدوي'
    : isSettingsOpen ? 'إعدادات المناقصة'
    : isStatusDirty ? 'موقف الطلبية'
    : isTitleDirty ? 'عنوان المناقصة'
    : isStatusSheetOpen ? 'كشف موقف الطلبيات'
    : isNewProjectOpen ? 'مناقصة جديدة'
    : isPageBreaksOpen ? 'فواصل الصفحات'
    : isPrintOpen && isRecEditing ? 'صياغة التوصية'
    : validityBidderId && isValidityDirty ? 'بيانات العطاء'
    : initiativesBidderId && isInitiativesDirty ? 'المبادرات'
    : clarificationsBidderId && isClarificationsDirty ? 'طلبات التوضيح'
    : exclusionBidderId ? 'أسباب الاستبعاد'
    : readmit ? 'إلغاء استبعاد عطاء'
    : isGapNameDirty ? 'اسم الشركة المستبعدة قبل التحليل'
    : isReducedDirty ? 'العرض المخفّض'
    : isCheckDirty ? 'تاريخ إيعاز التحقق من المرشحين'
    : isPrintOpen && isDissentDirty ? 'أوجه الخلاف'
    : isPrintOpen && isJustificationDirty ? 'مبرر اختيار غير الأوطأ'
    : isStudyDirty ? 'أساس المفاضلة أو مبرر الترسية'
    : null;

  const currentProject = projects.find(p => p.id === activeProjectId) || projects[0];
  // ضبط الحالة أثناء العرض: عرض التدقيق وفقرته المقصودة يخصان مناقصة بعينها، فلا يعودان وحدهما إذا رُجع إليها
  const [prevProjectId, setPrevProjectId] = useState(currentProject?.id);
  if (prevProjectId !== currentProject?.id) {
    setPrevProjectId(currentProject?.id);
    setAuditProjectId(null);
    setAuditFocusItemId(undefined);
  }
  // قفل المراحل أثناء العرض: عند تبديل المناقصة أو الاستئناف يُضبط التبويب بصمت، وعند رجوع المناقصة نفسها
  // إلى مرحلة سابقة يُضبط وتُعرض اللوحة. لا دوران: openStage تعيد تبويباً مفتوحاً (العطاءات مفتوح دائماً)
  if (currentProject && gatedProjectId !== currentProject.id) {
    setGatedProjectId(currentProject.id);
    setLockNotice(null);
    setActiveTab(openStage(currentProject, activeTab));
  } else if (currentProject && !stageGate(currentProject, activeTab).open) {
    const back = openStage(currentProject, activeTab);
    setActiveTab(back);
    setLockNotice({ tab: activeTab, returnedTo: back });
  } else if (currentProject && lockNotice && stageGate(currentProject, lockNotice.tab).open) {
    // اكتملت المتطلبات: تختفي اللوحة ولا يقفز التبويب وحده
    setLockNotice(null);
  }
  const auditMode = !!currentProject && auditProjectId === currentProject.id;
  const activeBidder = currentProject?.bidders.find(b => b.id === currentProject.activeBidderId) || currentProject?.bidders[0];

  const { handleBackupAll, handleBackupProject, handleCreateProject, handleImportBackup, handleDeleteProject,
    handleFactoryReset, handleOpenFromBrowser, handleImportAllBackup } = createProjectHandlers({
    projects, setProjects, statusOrders, setStatusOrders, committeeName, setCommitteeName, setActiveId, recordBackup, currentProject,
    closeSettings: () => setIsSettingsOpen(false),
    clearUndo: () => { setUndoStack([]); setUndoNotice(null); },
    closeProjects: () => setIsProjectsOpen(false)
  });

  // اسم اللجنة: إلزامي عند أول فتح بلا اسم محفوظ (في شاشة البداية والواجهة الرئيسية)، ويُعدَّل من الشريط العلوي
  const committeeNameModal = loaded && (committeeName === null || isCommitteeEditOpen) ? (
    <CommitteeNameModal
      mode={committeeName === null ? 'required' : 'edit'}
      initialName={committeeName ?? ''}
      onSave={(name) => {
        // فشل الحفظ لا يُبقي النافذة الإلزامية فوق المناقصات والنسخة الاحتياطية: يُستعمل الاسم لهذه الجلسة وحدها
        try {
          saveCommitteeName(name);
        } catch {
          // في التعديل يبقى المحفوظ هو الاسم السابق، فيعود عند الفتح التالي ولا يُطلب الاسم
          alert(committeeName === null
            ? 'تعذر حفظ اسم اللجنة في المتصفح (قد تكون مساحة التخزين ممتلئة أو ممنوعة). سيُستعمل الاسم في هذه الجلسة فقط، ويُطلب ثانيةً عند الفتح التالي.'
            : 'تعذر حفظ اسم اللجنة الجديد في المتصفح (قد تكون مساحة التخزين ممتلئة أو ممنوعة). سيُستعمل في هذه الجلسة فقط، ويعود الاسم السابق عند الفتح التالي.');
        }
        setCommitteeName(name);
        setIsCommitteeEditOpen(false);
      }}
      onClose={() => setIsCommitteeEditOpen(false)}
    />
  ) : null;

  const recoveryNotice = (
    <RecoveryNotice
      entries={recovered}
      saveBlocked={isSaveBlocked()}
      onDownload={downloadRecovered}
      onDismiss={dismissRecovered}
    />
  );

  // لا مناقصة محفوظة (بعد «إعادة ضبط النظام» أو حذف آخر مناقصة): شاشة بداية بدل مناقصة فارغة تُنشأ تلقائياً
  if (loaded && projects.length === 0) {
    const hasOrders = statusOrders.length > 0;
    // زر الاستيراد هنا يقبل النسختين: الشاملة (ومنها نسخة الطلبيات وحدها) تُستعاد كاملة، وغيرها مناقصة واحدة
    const importAnyBackup = async (file: File) => {
      let full = false;
      // النسخة الشاملة القديمة قائمة مناقصات مجردة بلا __type، ويقرؤها parseAllBackupText أيضاً
      try { const raw = JSON.parse(await file.text()); full = raw?.__type === 'boc-tender-backup-all' || Array.isArray(raw); } catch { /* يُترك لرسالة الاستيراد */ }
      return full ? handleImportAllBackup(file) : handleImportBackup(file);
    };
    return (
      <>
        <StartScreen
          recoveryNotice={recoveryNotice}
          onCreate={handleCreateProject}
          onImportBackup={importAnyBackup}
          onOpenStatusSheet={hasOrders ? () => setIsStatusSheetOpen(true) : undefined}
          onBackupAll={hasOrders ? handleBackupAll : undefined}
          onOpenHelp={() => setIsHelpOpen(true)}
        />
        {isHelpOpen && <HelpWindow onClose={() => setIsHelpOpen(false)} />}
        {/* مركَّب دائماً (يرجع null وهو مغلق): لو رُبط بوجود الطلبيات لأزاله حذف آخر طلبية وهو مفتوح فيبقى isStatusSheetOpen عالقاً */}
        <StatusSheetModal
          key={`status-sheet-${isStatusSheetOpen}`}
          isOpen={isStatusSheetOpen}
          onClose={() => setIsStatusSheetOpen(false)}
          projects={projects}
          orders={statusOrders}
          committeeName={committeeName}
          // بلا مناقصات لا صفوف مناقصة تُعدَّل؛ المعالج يُمرَّر لإرضاء نوع الخاصية فقط
          makeTenderHandlers={(p) => createStatusHandlers(p, up => setProjects(prev => prev.map(x => x.id === up.id ? up : x)))}
          orderHandlers={createStatusOrderHandlers(statusOrders, setStatusOrders)}
        />
        {committeeNameModal}
      </>
    );
  }

  if (!currentProject || !activeBidder) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-900 text-white text-base">
        جاري تحميل نظام تحليل وتقييم العطاءات المتكامل...
      </div>
    );
  }

  // كل حفظ من سياق التعديل (ومنه كشف الموقف لمناقصة غير الحالية) يُعرض على مكدس التراجع
  const recordUndo = (next: TenderProject) => {
    const before = projects.find(p => p.id === next.id);
    if (!before) return;
    setUndoStack(stack => recordSave(stack, before, next));
    const probe = recordSave(undoStack, before, next);
    const entry = probe === undoStack ? null : undoableEntry(probe, next);
    if (entry) setUndoNotice({ key: entry.logId, projectId: next.id, text: `تمّ: ${entry.action}`, canUndo: true });
  };

  // لا تراجع ونافذة فيها عمل لم يُحفظ: قد يُبنى على البيانات التي سيزيلها التراجع
  const undoEntry = blockingWork ? null : undoableEntry(undoStack, currentProject);
  const handleUndo = () => {
    const result = blockingWork ? null : performUndo(undoStack, currentProject);
    if (!result || !undoEntry) return;
    setProjects(prev => prev.map(p => p.id === result.project.id ? result.project : p));
    setUndoStack(result.stack);
    setUndoNotice({ key: result.project.auditLogs[0].id, projectId: result.project.id, text: `تم التراجع عن: ${undoEntry.action}`, canUndo: false });
  };
  const shownNotice = !blockingWork && undoNotice?.projectId === currentProject.id
    && undoNotice.key === (undoNotice.canUndo ? undoEntry?.logId : currentProject.auditLogs?.[0]?.id)
    ? undoNotice : null;

  const ctx = createEditContext(currentProject, activeBidder, setProjects, recordUndo);
  const { handleUpdateItemFields, handleUpdateItem, handleCorrectReading, handleReadingFromPaper, handleAcceptAsReading, handleConfirmReadCheck, handleAdoptTafqeetThousands, handleCancelCommitteeCorrection,
    handleUpdateStatedTotal, handleMarkUnreasonable, handleMarkBidderSigned, handleAddItem, handleDeleteItem,
    handleDuplicateItem, handleClearBidderPrices, handleExportBidderAudit, applyPageBreaks } = createItemHandlers(ctx);
  const { handlePauseOffer, handleAdoptOffer, handleUnadoptOffer, handleEditOfferUnit } = createOfferHandlers(ctx);
  // استئناف العرض الموزون الموقوف للعطاء الفائز من «المحضر» ثم فتح جدول فقراته (لا بدء جديد في الواجهة)؛ السياق مربوط بذلك المجهز لا بالنشط
  const resumeOfferFor = (bidderId: string) => {
    if (offerWinner(currentProject)?.id !== bidderId) { window.alert('العرض الموزون للعطاء الفائز وحده (ضوابط رقم (4) سادساً/5)'); return; }
    const bidder = currentProject.bidders.find(b => b.id === bidderId);
    if (!bidder) return;
    const started = createOfferHandlers(createEditContext(currentProject, bidder, setProjects, recordUndo)).handleStartOffer('resume');
    if (started) handleGo({ label: 'فتح العرض الموزون', target: 'bids', bidderId });
  };
  const { handleApplyExtractedItems, referenceRows } = createImportHandlers(ctx);
  const { handleUpdateBidderName, handleAddNewBidder, handleAddExcludedBeforeAnalysis, handleDeleteBidder, handleUpdateBidderStatus,
    handleSaveSettings, handleSetAnalyseSingleBid, handleRenameProject, handleSaveBidValidity, handleResetAllBidders, selectBidder } = createBidderHandlers(ctx, { closeSettings: () => setIsSettingsOpen(false) });
  const { handleSaveRecommendationEdit } = createRecommendationHandlers(ctx);
  const { handleSaveExclusionReasons, handleReadmitBidder } = createExclusionHandlers(currentProject, ctx.saveProject);
  const readmitBidder = readmit ? currentProject.bidders.find(b => b.id === readmit.bidderId) : undefined;
  const { handleSavePreferenceInitiatives } = createPreferenceHandlers(currentProject, ctx.saveProject);
  const { handleSaveClarifications } = createClarificationHandlers(currentProject, ctx.saveProject);
  const clarificationsBidder = clarificationsBidderId ? currentProject.bidders.find(b => b.id === clarificationsBidderId) : undefined;
  const { handleSaveCandidatesCheck, handleSaveDissent, handleSaveAwardJustification } = createCommitteeRecordHandlers(currentProject, ctx.saveProject);
  const { handleReceiveReducedOffer, handleRestorePreviousOffer } = createReducedOfferHandlers(currentProject, ctx.saveProject);
  const exclusionBidder = exclusionBidderId ? currentProject.bidders.find(b => b.id === exclusionBidderId) : undefined;
  const { handleAddStatus, handleEditStatus, handleDeleteStatus } = createStatusHandlers(currentProject, ctx.saveProject);
  const orderHandlers = createStatusOrderHandlers(statusOrders, setStatusOrders);

  const handleApplyPageBreaks = (pages: (number | undefined)[]) => {
    applyPageBreaks(pages);
    setIsPageBreaksOpen(false);
  };

  // فتح عرض التدقيق وإغلاقه؛ من شارة فقرة يُفتح بالمرشح «الكل» عند الفقرة نفسها
  const handleAuditModeChange = (open: boolean, focusItemId?: string) => {
    setAuditProjectId(open ? currentProject.id : null);
    setAuditFocusItemId(open ? focusItemId : undefined);
    if (open) {
      setAuditInitialFilter(focusItemId ? 'all' : initialAuditFilter(activeBidder.items));
    }
  };

  // اختيار شركة من البطاقات أو الملخص: الفقرة المقصودة بالتدقيق تخص الشركة السابقة (معرّفات الفقرات قد تتكرر بين الشركات)
  const handlePickBidder = (id: string) => {
    if (id !== activeBidder.id) setAuditFocusItemId(undefined);
    selectBidder(id);
  };

  // كل تغيير تبويب يمر من هنا: المقفل لا يُفتح، وتُعرض نواقصه
  const goTab = (tab: MainTab) => {
    if (stageGate(currentProject, tab).open) setActiveTab(tab);
    else setLockNotice({ tab });
  };

  // استبعاد عطاء من بطاقة المجهز: المسار نفسه في «مقارنة المجهزين»
  const excludeBidder = (bidderId: string) => {
    const bidder = currentProject.bidders.find(b => b.id === bidderId);
    if (!bidder || !window.confirm(`يُستبعد عطاء «${bidder.name}» بقرار اللجنة، ثم تُسجَّل أسباب استبعاده. أتستبعده؟`)) return;
    handleUpdateBidderStatus(bidderId, 'disqualified');
    setExclusionBidderId(bidderId);
  };

  // الانتقال من أزرار «الخطوة التالية» إلى أماكنها
  const handleGo = (action: NextStepAction) => {
    const scrollToTable = () => setTimeout(() => {
      document.getElementById('boq-table-container')?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
    if (action.target === 'importEstimate') {
      // استيراد الكلفة التخمينية يغيّر فقرات مشتركة بين المجهزين، فيُرفض قبل فتح النافذة كما في زر «استيراد جدول»
      goTab('bids');
      if (ctx.blockedByOffer({ shared: true })) return;
      setSmartImportDocType('estimated');
      setIsSmartImportOpen(true);
    } else if (action.target === 'bids') {
      goTab('bids');
      if (action.bidderId) handlePickBidder(action.bidderId);
      scrollToTable();
    } else if (action.target === 'audit') {
      const first = action.bidderId;
      goTab('bids');
      if (first) handlePickBidder(first);
      const target = currentProject.bidders.find(b => b.id === first) ?? activeBidder;
      setAuditFocusItemId(undefined);
      setAuditInitialFilter(initialAuditFilter(target.items));
      setAuditProjectId(currentProject.id);
      scrollToTable();
    } else if (action.target === 'status') {
      setIsStatusOpen(true);
    } else if (action.target === 'reducedOffer') {
      // بطاقة «المحضر» إن كانت معروضة فيه، وإلا بطاقة تبويب العطاءات
      goTab(activeTab === 'report' && reducedOfferDefault(currentProject) ? 'report' : 'bids');
      setTimeout(() => {
        const card = document.getElementById('reduced-offer-card');
        card?.scrollIntoView({ behavior: 'smooth' });
        card?.focus({ preventScroll: true });
      }, 50);
    } else {
      goTab(action.target);
    }
  };

  const receiveReducedOffer = (id: string, letter: ReducedOfferLetter): boolean => {
    const error = handleReceiveReducedOffer(id, letter);
    if (error) { window.alert(error); return false; }
    handleGo({ label: 'إدخال العرض المخفّض', target: 'bids', bidderId: id });
    return true;
  };
  // أثناء التفاوض أو بعد الإعادة للتخفيض تظهر البطاقة في تبويب العطاءات أيضاً: استلام عرض الأول يقفل «المحضر»
  // فيتعذّر استلام الثاني منه (المادة (16)/ثانياً/ي: أكثر من مجهز)
  const lastStatus = currentProject.statusLog?.at(-1);
  const reducedInBids = !withoutAnalysis(currentProject) && reducedOfferTargets(currentProject).length > 0
    && ((lastStatus?.stage === 'returnedFromReview' && lastStatus.branch === 'reduction')
      || (lastStatus?.stage === 'reviewCommittee' && lastStatus.branch === 'negotiation'));

  return (
    <div className="min-h-screen flex flex-col bg-slate-100 text-slate-900 font-sans">
      {recoveryNotice}
      <ForeignDomNotice />

      {/* Top Navbar */}
      <Navbar
        projectsCount={projects.length}
        onNewProject={() => setIsNewProjectOpen(true)}
        onOpenProjectsBrowser={() => setIsProjectsOpen(true)}
        onOpenStatusSheet={() => setIsStatusSheetOpen(true)}
        onOpenAuditTrail={() => setIsAuditOpen(true)}
        onOpenWhatsNew={() => setIsWhatsNewOpen(true)}
        onOpenHelp={() => setIsHelpOpen(true)}
        unsavedCount={unsaved.length}
        lastBackupAt={lastBackupTime(backupMarks)}
        onBackupAll={handleBackupAll}
        committeeName={committeeName}
        onEditCommitteeName={() => setIsCommitteeEditOpen(true)}
        orderNumber={currentProject.referenceNumber}
        tenderTitle={currentProject.title}
        undoLabel={undoEntry?.action}
        onUndo={handleUndo}
      />

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4">
        
        {/* Project Header Info Banner */}
        <ProjectHeader
          project={currentProject}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onOpenStatus={() => setIsStatusOpen(true)}
          activeTab={activeTab}
          // النقر على تبويب مفتوح من الشريط يغلق لوحة النواقص، أما أزرارها (handleGo) فتبقى معها
          onSelectTab={(tab) => {
            if (stageGate(currentProject, tab).open) setLockNotice(null);
            goTab(tab);
          }}
          lockNotice={lockNotice}
          onCloseLockNotice={() => setLockNotice(null)}
          pendingAudit={tenderPath(currentProject).audit.pending}
          onGo={handleGo}
          activeBidderId={activeBidder.id}
          onRenameTitle={handleRenameProject}
          onTitleDirtyChange={setIsTitleDirty}
        />

        {/* لوحة التبويب المفتوح (تُرسم لوحة واحدة فقط) مرتبطة بزرها في ProjectHeader */}
        <div role="tabpanel" id={`tabpanel-${activeTab}`} aria-labelledby={`tab-${activeTab}`}>
        {activeTab === 'bids' && withoutAnalysis(currentProject) && <NoBidsCard single={singleBidFirstAnnouncement(currentProject)} onOpenSettings={() => setIsSettingsOpen(true)} onAnalyse={() => handleSetAnalyseSingleBid(true)} />}
        {activeTab === 'bids' && !withoutAnalysis(currentProject) && (
          <>
        {currentProject.analyseSingleBid === true && singleBidEligible(currentProject) && <SingleBidAnalysisNote onRevert={() => handleSetAnalyseSingleBid(false)} />}
        <BidderCards
          project={currentProject}
          activeBidderId={activeBidder.id}
          onSelect={handlePickBidder}
          onRename={handleUpdateBidderName}
          onAdd={handleAddNewBidder}
          onDelete={handleDeleteBidder}
          onOpenRecord={setRecordBidderId}
          onEditValidity={setValidityBidderId}
          onEditInitiatives={setInitiativesBidderId}
          onEditClarifications={setClarificationsBidderId}
          onAddExcluded={(name) => { const id = handleAddExcludedBeforeAnalysis(name); if (id) setExclusionBidderId(id); }}
          onOpenSettings={() => setIsSettingsOpen(true)}
          onGapDirtyChange={setIsGapNameDirty}
          onRestorePreviousOffer={handleRestorePreviousOffer}
          onExclude={excludeBidder}
          onOpenExclusionReasons={setExclusionBidderId}
          onReadmit={(id) => setReadmit({ bidderId: id, status: 'pending' })}
        />
        {reducedInBids && (
          <div className="mb-4">
            <ReducedOfferCard
              key={`${currentProject.id}:${reducedOfferDefault(currentProject)?.id ?? ''}`}
              project={currentProject}
              defaultBidder={reducedOfferDefault(currentProject)}
              onReceive={receiveReducedOffer}
              onDirtyChange={setIsReducedDirty}
            />
          </div>
        )}
        <DuplicateManagerAlert project={currentProject} />

        {/* Dynamic KPI Cards */}
        <KPIStatsCards
          totals={activeBidder.totals}
          currency={currentProject.currency}
          deviationThreshold={currentProject.deviationThreshold}
          exclusionThreshold={exclusionThresholdOf(currentProject)}
          statedTotal={activeBidder.statedTotal}
          pendingAuditCount={activeBidder.items.filter(i => i.hasMathError || i.hasTextDiscrepancy).length}
          onChangeStatedTotal={handleUpdateStatedTotal}
          unpricedItems={unpricedCount(activeBidder)}
          offer={activeBidder.weightedOffer && isOfferLocked(activeBidder) ? {
            status: activeBidder.weightedOffer.status === 'adopted' ? 'adopted' : 'active',
            ...offerDeviationTotals(activeBidder.items, currentProject.deviationThreshold)
          } : undefined}
        />
          </>
        )}

        {/* Content based on Tab */}
        <div id="boq-table-container">
          {activeTab === 'bids' ? (withoutAnalysis(currentProject) ? null : (
            <>
            {hasBidAmounts(activeBidder) && isOfferLocked(activeBidder) && (
              <div className="mb-4">
                <WeightedOfferBar bidder={activeBidder} threshold={currentProject.deviationThreshold} exclusionThreshold={exclusionThresholdOf(currentProject)} />
              </div>
            )}
            {readingReliability(activeBidder) && (
              <div className="mb-4 no-print">
                <ReadingReliabilityCard key={`${currentProject.id}:${activeBidder.id}`} bidder={activeBidder} onConfirm={handleConfirmReadCheck} onReveal={(itemId) => setRevealRequest(r => ({ itemId, seq: (r?.seq ?? 0) + 1 }))} />
              </div>
            )}
            <BOQTable
              auditMode={auditMode}
              onAuditModeChange={handleAuditModeChange}
              auditFocusItemId={auditFocusItemId}
              revealRequest={revealRequest}
              auditInitialFilter={auditInitialFilter}
              bidderId={activeBidder.id}
              auditLogs={currentProject.auditLogs}
              items={activeBidder.items}
              unitOutliers={unitPriceOutliers(currentProject).filter(row => row.bidderId === activeBidder.id)}
              totals={activeBidder.totals}
              currency={currentProject.currency}
              deviationThreshold={currentProject.deviationThreshold}
              bidderName={activeBidder.name}
              onUpdateItem={handleUpdateItem}
              onUpdateFields={handleUpdateItemFields}
              onCorrectReading={handleCorrectReading}
              onAcceptAsReading={handleAcceptAsReading}
              onReadingFromPaper={handleReadingFromPaper}
              onConfirmReadCheck={handleConfirmReadCheck}
              onAdoptTafqeetThousands={handleAdoptTafqeetThousands}
              onCancelCorrection={handleCancelCommitteeCorrection}
              onAddItem={handleAddItem}
              onDeleteItem={handleDeleteItem}
              onDuplicateItem={handleDuplicateItem}
              onClearBidderPrices={handleClearBidderPrices}
              onExportAudit={handleExportBidderAudit}
              onOpenCorrectionNotice={() => setNoticeKey(`${currentProject.id}:${activeBidder.id}`)}
              onOpenSmartImport={() => {
                // يُرفض قبل قراءة الملف لا بعدها: الإدراج مشترك فيرفضه قفل عرض أي مجهز، وكانت القراءة تضيع
                if (ctx.blockedByOffer({ shared: true })) return;
                setSmartImportDocType('bidder');
                setIsSmartImportOpen(true);
              }}
              onOpenManualEntry={() => {
                // الإدخال مشترك (الكمية والهوية والكلفة) فيرفضه قفل عرض أي مجهز قبل فتح النافذة، كالاستيراد
                if (ctx.blockedByOffer({ shared: true })) return;
                setIsManualOpen(true);
              }}
              offerMode={activeBidder.weightedOffer?.status === 'active' ? 'active' : activeBidder.weightedOffer?.status === 'adopted' ? 'adopted' : 'none'}
              sharedLocked={currentProject.bidders.some(isOfferLocked)}
              onEditOfferUnit={handleEditOfferUnit}
              onMarkUnreasonable={handleMarkUnreasonable}
              onMarkBidderSigned={handleMarkBidderSigned}
              offerControl={hasBidAmounts(activeBidder) ? (
                <WeightedOfferControl bidder={activeBidder} threshold={currentProject.deviationThreshold} exclusionThreshold={exclusionThresholdOf(currentProject)}
                  onPause={handlePauseOffer} onAdopt={handleAdoptOffer} onUnadopt={handleUnadoptOffer} />
              ) : undefined}
            />
            <div className="mt-4">
              <PageSummaryTable items={activeBidder.items}
                showOffer={!!activeBidder.weightedOffer && activeBidder.weightedOffer.status !== 'paused'}
                offerFinal={activeBidder.weightedOffer?.status === 'adopted' && !offerStatus(activeBidder)?.stale}
                onOpenPageBreaks={() => setIsPageBreaksOpen(true)} />
            </div>
            </>
          )) : activeTab === 'study' ? (
            <>
            <StudyView
              project={currentProject}
              projects={projects}
              onOpenExclusionReasons={setExclusionBidderId}
              onEditReadmission={(id) => setReadmit({ bidderId: id, status: 'qualified' })}
              onSelectBidder={handlePickBidder}
              onUpdateBidderStatus={handleUpdateBidderStatus}
              onOpenStatus={(opts) => { if (opts?.award) setStatusPresetSeq(n => n + 1); setIsStatusOpen(true); }}
              onOpenAudit={(id) => handleGo({ label: 'فتح التدقيق', target: 'audit', bidderId: id ?? tenderPath(currentProject).audit.firstBidderId ?? undefined })}
              onSavePreferenceInitiatives={handleSavePreferenceInitiatives}
              onDirtyChange={setIsStudyDirty}
              onSaveCandidatesCheck={handleSaveCandidatesCheck}
              onCheckDirtyChange={setIsCheckDirty}
              onEnterBid={(id) => handleGo({ label: 'إدخال العطاء', target: 'bids', bidderId: id })}
              onDeleteBidder={handleDeleteBidder}
              onOpenMatrix={() => setIsMultiBidderOpen(true)}
              chartsOpen={chartsOpen}
              onToggleCharts={() => setChartsOpen(o => !o)}
            />
            {chartsOpen && (
              <ChartsView
                bidders={currentProject.bidders.filter(hasBidAmounts)}
                currency={currentProject.currency}
                exclusionThreshold={exclusionThresholdOf(currentProject)}
              />
            )}
            </>
          ) : (
            <ReportView
              project={currentProject}
              onGoStudy={() => goTab('study')}
              onOpenPrint={() => setIsPrintOpen(true)}
              onExportExcel={() => exportTenderToExcel(currentProject, activeBidder)}
              onOpenWeightedOffer={(id) => handleGo({ label: 'فتح العرض الموزون', target: 'bids', bidderId: id })}
              onResumeWeightedOffer={resumeOfferFor}
              onReceiveReducedOffer={receiveReducedOffer}
              onReducedDirtyChange={setIsReducedDirty}
            />
          )}
        </div>
        </div>

      </main>

      {/* Sleek Permanent Footer */}
      <AppFooter onOpenWhatsNew={() => setIsWhatsNewOpen(true)} />
      {/* فسحة تحت آخر المحتوى كي لا يغطيه شريط التراجع على الهاتف */}
      {shownNotice && <div className="no-print h-20" aria-hidden="true" />}
      <UndoBar notice={shownNotice} onUndo={handleUndo} onClose={closeUndoNotice} />

      {/* Modals */}
      {isHelpOpen && <HelpWindow tab={activeTab} onOpenTab={goTab} onClose={() => setIsHelpOpen(false)} />}
      {validityBidderId && currentProject.bidders.some(b => b.id === validityBidderId) && (
        <BidValidityModal
          key={`${currentProject.id}:${validityBidderId}`}
          project={currentProject}
          bidder={currentProject.bidders.find(b => b.id === validityBidderId)!}
          onSave={handleSaveBidValidity}
          onClose={() => { setValidityBidderId(null); setIsValidityDirty(false); }}
          onDirtyChange={setIsValidityDirty}
        />
      )}
      {initiativesBidderId && currentProject.bidders.some(b => b.id === initiativesBidderId) && (
        <PreferenceBasisModal
          key={`${currentProject.id}:${initiativesBidderId}`}
          mode="bid"
          project={currentProject}
          closeBids={currentProject.bidders.filter(b => b.id === initiativesBidderId)}
          equalBids={[]}
          onSave={(records) => handleSavePreferenceInitiatives(records, 'bid')}
          onClose={() => { setInitiativesBidderId(null); setIsInitiativesDirty(false); }}
          onDirtyChange={setIsInitiativesDirty}
        />
      )}
      <StatusWindow
        isOpen={isStatusOpen}
        onClose={() => { setIsStatusOpen(false); setStatusPresetSeq(0); }}
        preset={noBidsStatusPreset(currentProject) ?? (statusPresetSeq > 0 && chosenWinnerName(currentProject) ? { seq: statusPresetSeq, stage: 'referralPending', customText: chosenWinnerName(currentProject)!, memoDate: localDate() } : undefined)}
        project={currentProject}
        onAdd={handleAddStatus}
        onEdit={handleEditStatus}
        onDelete={handleDeleteStatus}
        onOpenSheet={() => setIsStatusSheetOpen(true)}
        onDirtyChange={setIsStatusDirty}
      />
      <SmartTableImportModal
        isOpen={isSmartImportOpen}
        onClose={() => setIsSmartImportOpen(false)}
        onApplyExtractedItems={handleApplyExtractedItems}
        currentBidderName={activeBidder.name}
        currentBidder={activeBidder}
        initialDocType={smartImportDocType}
        tableRows={referenceRows}
        onReadWithAi={(files, docType) => {
          setIsSmartImportOpen(false);
          setOcrHandoff({ id: Date.now(), files, destination: docType === 'estimated' ? 'estimated_only' : 'bidder_only' });
          setIsOcrOpen(true);
        }}
      />

      <ManualEntryModal
        isOpen={isManualOpen}
        onClose={() => setIsManualOpen(false)}
        onApply={(items, mode, name) => handleApplyExtractedItems(items, mode, name, undefined, 'manual')}
        currentBidderName={activeBidder.name}
        tableRows={referenceRows}
        tableUnits={activeBidder.items.map(i => i.unit)}
        onDirtyChange={setIsManualDirty}
      />

      <ImageOcrModal
        isOpen={isOcrOpen}
        onClose={() => setIsOcrOpen(false)}
        onApplyExtractedItems={handleApplyExtractedItems}
        handoff={ocrHandoff}
        tableRows={referenceRows}
      />

      <MultiBidderMatrix
        isOpen={isMultiBidderOpen}
        onClose={() => setIsMultiBidderOpen(false)}
        project={currentProject}
        onSelectBidder={handlePickBidder}
        onAddNewBidder={handleAddNewBidder}
        onUpdateBidderStatus={handleUpdateBidderStatus}
        onOpenExclusionReasons={setExclusionBidderId}
        onReadmit={(bidderId, status) => setReadmit({ bidderId, status })}
        onDeleteBidder={handleDeleteBidder}
      />

      {clarificationsBidder && (
        <ClarificationsModal
          key={`${currentProject.id}:${clarificationsBidder.id}`}
          bidder={clarificationsBidder}
          onSave={handleSaveClarifications}
          onDisqualify={(id) => { setClarificationsBidderId(null); handleUpdateBidderStatus(id, 'disqualified'); setExclusionBidderId(id); }}
          onClose={() => setClarificationsBidderId(null)}
          onDirtyChange={setIsClarificationsDirty}
        />
      )}

      {readmit && readmitBidder && (
        <ReadmitModal
          key={readmitBidder.id}
          bidder={readmitBidder}
          status={readmit.status}
          onSave={handleReadmitBidder}
          onClose={() => setReadmit(null)}
        />
      )}

      {exclusionBidder && (
        <ExclusionReasonsModal
          key={exclusionBidder.id}
          project={currentProject}
          bidder={exclusionBidder}
          onSave={(bidderId, reasons, opinion) => { handleSaveExclusionReasons(bidderId, reasons, opinion); setExclusionBidderId(null); }}
          onClose={() => setExclusionBidderId(null)}
        />
      )}

      {recordBidderId && currentProject.bidders.some(b => b.id === recordBidderId) && (
        <BidderRecordModal project={currentProject} bidderId={recordBidderId} onClose={() => setRecordBidderId(null)} />
      )}

      <AuditTrailModal
        isOpen={isAuditOpen}
        onClose={() => setIsAuditOpen(false)}
        logs={currentProject.auditLogs || []}
      />

      <PageBreaksModal
        // يُعاد تهيئة الحقول مع كل فتح ومع كل مجهز، كما في ProjectSettingsModal
        key={`${activeBidder.id}-${isPageBreaksOpen}`}
        isOpen={isPageBreaksOpen}
        onClose={() => setIsPageBreaksOpen(false)}
        items={activeBidder.items}
        bidderName={activeBidder.name}
        onApply={handleApplyPageBreaks}
      />

      <ProjectSettingsModal
        // يُعاد إنشاؤه مع كل فتح ومع كل مناقصة: حقوله تُهيأ من المشروع مرة واحدة عند الإنشاء،
        // وبدون ذلك تظهر بيانات مناقصة سابقة ويُكتب فوق الحالية عند الحفظ
        key={`${currentProject.id}-${isSettingsOpen}`}
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        project={currentProject}
        onSaveSettings={handleSaveSettings}
        onExportBackup={handleBackupProject}
        onImportBackup={handleImportBackup}
        onExportAllBackup={handleBackupAll}
        onImportAllBackup={handleImportAllBackup}
        onDeleteProject={() => handleDeleteProject(currentProject.id)}
        onFactoryReset={handleFactoryReset}
        onResetAllBidders={handleResetAllBidders}
      />

      <UpdateNotice
        manualOpen={isWhatsNewOpen}
        onManualClose={() => setIsWhatsNewOpen(false)}
        blockingWork={blockingWork}
        getResumeState={() => ({ tab: activeTab, scrollY: window.scrollY })}
      />

      <NewProjectModal
        isOpen={isNewProjectOpen}
        onClose={() => setIsNewProjectOpen(false)}
        onCreate={handleCreateProject}
      />

      <ProjectsBrowserModal
        // يُعاد تركيبها مع كل فتح وإغلاق فيُمسح اختيار الورقة الجامعة أياً كان طريق الإغلاق
        key={`projects-${isProjectsOpen}`}
        isOpen={isProjectsOpen}
        onClose={() => setIsProjectsOpen(false)}
        projects={projects}
        activeProjectId={currentProject.id}
        onOpenProject={handleOpenFromBrowser}
        onDeleteProject={handleDeleteProject}
        onExportRecommendationEdits={() => downloadRecommendationEdits(projects, APP_VERSION)}
        committeeName={committeeName}
        onOpenStatusSheet={() => {
          setIsProjectsOpen(false);
          setIsStatusSheetOpen(true);
        }}
        onNewProject={() => {
          setIsProjectsOpen(false);
          setIsNewProjectOpen(true);
        }}
      />

      <CorrectionNoticeModal
        isOpen={noticeKey === `${currentProject.id}:${activeBidder.id}`}
        onClose={() => setNoticeKey(null)}
        project={currentProject}
        bidder={activeBidder}
      />

      <StatusSheetModal
        // تاريخ الكشف يبدأ بتاريخ اليوم مع كل فتح
        key={`status-sheet-${isStatusSheetOpen}`}
        isOpen={isStatusSheetOpen}
        onClose={() => setIsStatusSheetOpen(false)}
        projects={projects}
        orders={statusOrders}
        committeeName={committeeName}
        makeTenderHandlers={(p) => createStatusHandlers(p, ctx.saveProject)}
        orderHandlers={orderHandlers}
      />

      <PrintReportModal
        // خيار جدول الأسعار الموزونة يبدأ بقيمته الافتراضية مع كل فتح، كما في ProjectSettingsModal
        key={`${currentProject.id}-print-${isPrintOpen}`}
        isOpen={isPrintOpen}
        onClose={() => setIsPrintOpen(false)}
        project={currentProject}
        activeBidder={activeBidder}
        committeeName={committeeName}
        onSaveRecommendationEdit={handleSaveRecommendationEdit}
        onEditingChange={setIsRecEditing}
        onSaveDissent={handleSaveDissent}
        onDissentDirtyChange={setIsDissentDirty}
        onSaveAwardJustification={handleSaveAwardJustification}
        onJustificationDirtyChange={setIsJustificationDirty}
      />

      {committeeNameModal}

    </div>
  );
}
