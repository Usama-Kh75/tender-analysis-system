import { calculateBOQMetrics } from '../utils/calculations';
import { addAuditLog } from '../utils/storageService';
import { offerLockReason } from '../utils/weightedOffer';
import { correctionSignatures } from '../utils/bidderAuditEngine';
import { formatOrderNumber } from '../utils/orderNumber';
import { localDate } from '../utils/localDate';
import { CONTRACT_TYPES } from '../utils/contractTypes';
import { BUDGET_TYPES } from '../utils/budgetTypes';
import { exclusionThresholdOf } from '../utils/recommendation';
import { formatSheetDate } from '../utils/orderStatus';
import { announcementLabel, invitationTypeInfo, singleBidEligible, clearAnalyseSingleBid, withoutAnalysis } from '../utils/tenderDetails';
import { withDefaultReadvertise } from './statusHandlers';
import { Bidder, BOQItem, TenderProject } from '../types/tender';
import { EditContext } from './editContext';
import { withoutBidderPrices } from './itemFields';
import { addOrReplacePlaceholder } from '../utils/placeholderBidder';
import { daysWord, executionWord } from '../utils/recommendationText';
import { UNDO_LIMIT } from '../utils/undo';

/** العدد المستلم كما أُدخل (الصفر عدد صحيح: لم ترد عطاءات)، وغير الصالح أو الفارغ غير محدد */
const rawCount = (n: number | undefined): string | undefined => (typeof n === 'number' && Number.isInteger(n) && n >= 0 ? String(n) : undefined);

/** جزء سجل التدقيق لحقل اختياري تغيّرت قيمته؛ فارغ إن لم تتغيّر. */
function detailChange(label: string, before: string | undefined, after: string | undefined, paren = false): string {
  if (before === after) return '';
  return ` — ${label}: ${after === undefined ? 'غير محدد' : paren ? `(${after})` : after}`;
}

export function createBidderHandlers(ctx: EditContext, { closeSettings }: { closeSettings: () => void }) {
  const { currentProject, activeBidder, saveProject, blockedByOffer } = ctx;

  // Update Bidder Name
  const handleUpdateBidderName = (newName: string) => {
    const oldName = activeBidder.name;
    const updatedBidders = currentProject.bidders.map(b => b.id === activeBidder.id ? { ...b, name: newName } : b);
    
    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: updatedBidders,
      updatedAt: new Date().toISOString()
    };

    updatedProj = addAuditLog(
      updatedProj,
      'تعديل اسم المجهز',
      `تم تعديل اسم المجهز من (${oldName}) إلى (${newName})`,
      { bidderId: activeBidder.id }
    );

    saveProject(updatedProj);
  };

  // مجهز جديد بفقرات المجهز النشط بلا أي سعر (الكشف التخميني داخل فقرات كل مجهز)
  const blankBidder = (targetName: string): Bidder => {
    // رقم الفقرة في المعرّف: الحروف العشوائية وحدها تتصادم في الطلبيات الكبيرة فيختلط ترتيب الصفوف
    const stamp = Date.now();
    const clonedItems = activeBidder.items.map((item, index) => ({
      ...withoutBidderPrices(item),
      pageNo: undefined,
      id: `item-${stamp}-${index + 1}`
    }));
    const recalc = calculateBOQMetrics(clonedItems, currentProject.deviationThreshold);
    return {
      id: `bidder-${Date.now()}`,
      name: targetName,
      submissionDate: localDate(),
      items: recalc.items,
      totals: recalc.totals,
      status: 'pending'
    };
  };

  // Add New Bidder
  const handleAddNewBidder = (name?: string) => {
    // إلغاء نافذة الاسم أو تركه فارغاً لا يضيف شركة (كان يضيف «شركة جديدة (ن)» فارغة تظهر في المقارنة)
    const targetName = (name || prompt('أدخل اسم الشركة / المجهز الجديد:') || '').trim();
    if (!targetName) return;

    const newBidder = blankBidder(targetName);

    // أول مجهز يحلّ محل الحامل «شركة جديدة» إن لم يُمسّ، فلا يبقى مجهز فارغ يُعدّ عطاءً
    const placed = addOrReplacePlaceholder(currentProject, currentProject.bidders, newBidder);

    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: placed.bidders,
      activeBidderId: newBidder.id,
      updatedAt: new Date().toISOString()
    };

    updatedProj = addAuditLog(
      updatedProj,
      'إضافة مجهز جديد',
      `تمت إضافة المجهز (${targetName}) بنجاح إلى المناقصة`
        + (placed.replaced ? ` في موضع المجهز الفارغ (${placed.replaced}) الذي وضعه النظام عند الإنشاء` : ''),
      { bidderId: newBidder.id }
    );

    saveProject(updatedProj);
  };

  // عطاء مستلم استُبعد قبل التحليل التجاري (بطاقة فرق عدد العطاءات): مجهز بلا مبالغ بحالة «مستبعد» فيُعدّ من المستلمة
  // ولا يُطلب إدخال عطائه. بقية الشأن كإضافة مجهز، ويعيد معرّفه ليُفتح له نافذة أسباب الاستبعاد؛ لا قفل للعرض الموزون
  // لأن الإضافة العادية لا تقفل به أيضاً
  const handleAddExcludedBeforeAnalysis = (name: string): string | undefined => {
    const targetName = name.trim();
    if (!targetName) return undefined;

    const newBidder: Bidder = { ...blankBidder(targetName), status: 'disqualified' };
    const placed = addOrReplacePlaceholder(currentProject, currentProject.bidders, newBidder);
    // المجهز المعروض لا يتبدّل إلى عطاء بلا مبالغ، إلا إن حلّ محل الحامل المعروض نفسه
    const activeStillThere = placed.bidders.some(b => b.id === currentProject.activeBidderId);

    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: placed.bidders,
      activeBidderId: activeStillThere ? currentProject.activeBidderId : newBidder.id,
      updatedAt: new Date().toISOString()
    };

    updatedProj = addAuditLog(
      updatedProj,
      'إضافة مجهز مستبعد قبل التحليل',
      `سُجّل المجهز (${targetName}) عطاءً مستلماً استُبعد قبل التحليل التجاري، بلا مبالغ`
        + (placed.replaced ? ` في موضع المجهز الفارغ (${placed.replaced}) الذي وضعه النظام عند الإنشاء` : ''),
      { bidderId: newBidder.id }
    );

    saveProject(updatedProj);
    return newBidder.id;
  };

  // Delete Bidder
  const handleDeleteBidder = (bidderId: string) => {
    if (currentProject.bidders.length <= 1) {
      alert('لا يمكن حذف آخر مجهز في المناقصة. أضف مجهزاً آخر أولاً إن أردت البدء من جديد، أو أنشئ مناقصة جديدة.');
      return;
    }

    const target = currentProject.bidders.find(b => b.id === bidderId);
    if (!target) return;

    if (!window.confirm(`هل أنت متأكد من حذف المجهز (${target.name}) بعطائه كله؟\n\nيمكن الرجوع عن الحذف بزر «تراجع» ما دامت الصفحة مفتوحة، وهو يحفظ آخر ${UNDO_LIMIT} إجراءً فقط.`)) {
      return;
    }

    const remainingBidders = currentProject.bidders.filter(b => b.id !== bidderId);
    const wasActive = currentProject.activeBidderId === bidderId;

    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: remainingBidders,
      activeBidderId: wasActive ? remainingBidders[0].id : currentProject.activeBidderId,
      updatedAt: new Date().toISOString()
    };
    if (updatedProj.awardJustification?.bidderId === bidderId) delete updatedProj.awardJustification;
    // سجل مبادرات المحذوف كان يبقى يتيماً فيطبع المحضر عنوان «أساس المفاضلة» بلا عطاء تحته
    if (updatedProj.preferenceInitiatives?.some(r => r.bidderId === bidderId)) {
      updatedProj.preferenceInitiatives = updatedProj.preferenceInitiatives.filter(r => r.bidderId !== bidderId);
    }

    updatedProj = addAuditLog(
      updatedProj,
      'حذف مجهز',
      `تم حذف المجهز (${target.name}) من المناقصة`,
      { bidderId }
    );

    saveProject(updatedProj);
  };

  // Reset (Clear) All Bidders in Current Project — Fresh Start Without Deleting the Whole Project
  const handleResetAllBidders = () => {
    if (blockedByOffer({ shared: true })) return;
    if (!window.confirm('⚠️ سيتم حذف جميع المجهزين المدرجين حالياً في هذه المناقصة/الطلبية والبدء بمجهز واحد فارغ. هل أنت متأكد؟')) {
      return;
    }

    const blankItem: Partial<BOQItem> = { itemNo: 1, description: 'فقرة 1', quantity: 1, estimatedTotal: 0, bidderTotal: 0 };
    const recalc = calculateBOQMetrics([blankItem], currentProject.deviationThreshold);

    const freshBidder: Bidder = {
      id: `bidder-${Date.now()}`,
      name: 'شركة جديدة',
      submissionDate: localDate(),
      items: recalc.items,
      totals: recalc.totals,
      status: 'pending'
    };

    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: [freshBidder],
      activeBidderId: freshBidder.id,
      updatedAt: new Date().toISOString()
    };
    delete updatedProj.awardJustification;
    delete updatedProj.preferenceInitiatives;

    updatedProj = addAuditLog(
      updatedProj,
      'مسح جميع المجهزين',
      'تم حذف جميع المجهزين المدرجين والبدء بمجهز واحد فارغ لإعادة الإدخال من جديد'
    );

    saveProject(updatedProj);
    closeSettings();
  };

  // Update Bidder Status
  const handleUpdateBidderStatus = (bidderId: string, status: Bidder['status'], reason?: string) => {
    // التوصية بالإحالة لعطاء واحد: اختيار مجهز للترسية يلغي اختيار أي مجهز سابق،
    // وإلا بقي أكثر من «موصى به» وصارت التوصية في المحضر ملتبسة
    const displaced = status === 'recommended'
      ? currentProject.bidders.filter(b => b.id !== bidderId && (b.status === 'recommended' || b.status === 'awarded'))
      : [];
    const updatedBidders = currentProject.bidders.map(b =>
      b.id === bidderId ? { ...b, status } : displaced.includes(b) ? { ...b, status: 'pending' as const } : b
    );
    const targetBidder = currentProject.bidders.find(b => b.id === bidderId);
    // عند اختياره للترسية تبقى حال التصحيح والتوقيع في السجل (المحضر يطبع عدد التصحيحات فقط)
    const sig = status === 'recommended' && targetBidder ? correctionSignatures(targetBidder.items) : null;
    const selectionSignatureNote = sig && sig.corrected > 0
      ? ` — وعند اختياره للترسية: صحّحت اللجنة (${sig.corrected}) فقرة في عطائه، ووقّع المجهز وختم إزاء (${sig.signed}) منها`
        + (sig.unsigned.length ? `، ولم يُؤشَّر توقيعه إزاء ${sig.unsigned.length > 1 ? 'الفقرات' : 'الفقرة'}: ${sig.unsigned.join('، ')}` : '')
      : '';

    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: updatedBidders,
      updatedAt: new Date().toISOString()
    };

    // مبرر غير الأوطأ يتبع صاحبه: يُحفظ مع اختياره، ويُمحى باختيار غيره أو بخروج صاحبه من الاختيار
    const chosenNow = status === 'recommended' || status === 'awarded';
    const oldJustified = currentProject.awardJustification?.bidderId;
    if (status === 'recommended' && reason?.trim()) updatedProj.awardJustification = { bidderId, text: reason.trim() };
    else if ((status === 'recommended' && oldJustified !== bidderId) || (!chosenNow && oldJustified === bidderId)) delete updatedProj.awardJustification;

    // لكل مزاح سطره بمعرّفه، فيظهر إلغاء اختياره في «سجل العطاء» عنده
    displaced.forEach(b => {
      updatedProj = addAuditLog(updatedProj, 'إلغاء اختيار العطاء للترسية',
        `أُلغي اختيار المجهز (${b.name}) للترسية باختيار (${targetBidder?.name})`, { bidderId: b.id });
    });

    updatedProj = addAuditLog(
      updatedProj,
      'تحديث حالة العطاء',
      `تم تعديل حالة المجهز (${targetBidder?.name}) إلى (${status})`
        + (displaced.length ? ` — وأُلغي اختيار (${displaced.map(b => b.name).join('، ')}) للترسية` : '')
        + selectionSignatureNote
        // مبرر اختيار غير الأوطأ: يُثبت في السجل، ويُطبع في توصية المحضر من awardJustification (المادة 10/أولاً/هـ)
        + (status === 'recommended' && reason?.trim() ? ` — مبرر اختيار غير الأوطأ (المادة 10/أولاً/هـ): ${reason.trim()}` : ''),
      { bidderId }
    );

    saveProject(updatedProj);
  };

  // Save Settings
  const handleSaveSettings = (updated: Partial<TenderProject>) => {
    // الحد يغيّر حكم التوازن (سادساً/5) والاستبعاد، فلا يتغيّر بصمت تحت عرض موزون فعّال أو معتمد؛ باقي الإعدادات تُحفظ
    const requested = updated.deviationThreshold ?? currentProject.deviationThreshold;
    const lockReason = requested !== currentProject.deviationThreshold ? offerLockReason(currentProject, { shared: true }) : null;
    if (lockReason) window.alert(`لم يُغيَّر حد الانحراف (بقي ${currentProject.deviationThreshold}%): تغييره يعيد حكم توازن العطاءات.
${lockReason}`);
    const threshold = lockReason ? currentProject.deviationThreshold : requested;
    // حد استبعاد العطاء قد يستبعد عطاءً له عرض موزون فعّال أو معتمد، فيُقفل مثل حد الفقرة
    const requestedExclusion = updated.exclusionThreshold ?? exclusionThresholdOf(currentProject);
    const exclusionLock = requestedExclusion !== exclusionThresholdOf(currentProject) ? offerLockReason(currentProject, { shared: true }) : null;
    if (exclusionLock) window.alert(`لم يُغيَّر حد استبعاد العطاء (بقي ${exclusionThresholdOf(currentProject)}%): تغييره قد يستبعد عطاءً له عرض موزون.
${exclusionLock}`);
    const exclusion = exclusionLock ? exclusionThresholdOf(currentProject) : requestedExclusion;
    const basis = updated.thresholdBasis?.trim() || undefined;

    const recalculatedBidders = currentProject.bidders.map(b => {
      const recalc = calculateBOQMetrics(b.items, threshold);
      return {
        ...b,
        items: recalc.items,
        totals: recalc.totals
      };
    });

    let updatedProj: TenderProject = {
      ...currentProject,
      ...updated,
      ...(typeof updated.referenceNumber === 'string' ? { referenceNumber: formatOrderNumber(updated.referenceNumber) } : {}),
      deviationThreshold: threshold,
      exclusionThreshold: exclusion,
      thresholdBasis: basis,
      bidders: recalculatedBidders,
      updatedAt: new Date().toISOString()
    };

    updatedProj = addAuditLog(
      updatedProj,
      'تعديل إعدادات المناقصة',
      `تم تحديث إعدادات المناقصة وحد الانحراف إلى (${threshold}%)`
        + (exclusion !== exclusionThresholdOf(currentProject) ? ` — حد استبعاد العطاء: (${exclusion}%)` : '')
        + detailChange('سند الحد المعتمد', currentProject.thresholdBasis?.trim() || undefined, basis)
        + (updated.contractType && updated.contractType !== currentProject.contractType
          ? ` — نوع العقد: ${CONTRACT_TYPES[updated.contractType].label}` : '')
        + (updated.budgetType && updated.budgetType !== currentProject.budgetType
          ? ` — نوع الموازنة: ${BUDGET_TYPES[updated.budgetType].label}` : '')
        // الاختيارية: جزء لكل حقل تغيّرت قيمته، و«غير محدد» عند المسح
        + detailChange('الإعلان', announcementLabel(currentProject.announcementNo), announcementLabel(updated.announcementNo))
        + detailChange('تاريخ الاستلام', formatSheetDate(currentProject.receivedAt) || undefined, formatSheetDate(updated.receivedAt) || undefined)
        + detailChange('تاريخ غلق المناقصة', formatSheetDate(currentProject.closingDate) || undefined, formatSheetDate(updated.closingDate) || undefined)
        + ((currentProject.splitAllowed === true) !== (updated.splitAllowed === true)
          ? ` — الإرساء على أكثر من متقدم أو التجزئة: ${updated.splitAllowed === true ? 'تجيزه شروط المناقصة' : 'غير مسجَّل'}` : '')
        + detailChange('أسلوب الدعوة', invitationTypeInfo(currentProject.invitationType)?.label, invitationTypeInfo(updated.invitationType)?.label)
        + detailChange('الجهة المستفيدة', currentProject.beneficiaryEntity?.trim() || undefined, updated.beneficiaryEntity?.trim() || undefined)
        + detailChange('عدد العطاءات المستلمة', rawCount(currentProject.receivedBidsCount), rawCount(updated.receivedBidsCount), true)
    );

    // طلب تحليل العطاء الواحد لا يبقى إلا ما دامت شروط العطاء الواحد في الإعلان الأول قائمة؛ فإن زالت (عدد أو إعلان أو أسلوب) سقط الطلب
    if (updatedProj.analyseSingleBid && !singleBidEligible(updatedProj)) updatedProj = clearAnalyseSingleBid(updatedProj);

    // تصير بلا تحليل بهذا الحفظ (لم ترد عطاءات، أو عطاء واحد في الإعلان الأول): الموقف الافتراضي «إعادة إعلان»
    saveProject(withDefaultReadvertise(updatedProj, withoutAnalysis(currentProject)));
  };

  // طلب اللجنة تحليل العطاء الواحد في الإعلان الأول بكشف سعره، أو إعادته إلى الأصل (لا يُكشف ولا يُحلَّل): بقيد واحد في السجل
  const handleSetAnalyseSingleBid = (on: boolean) => {
    if (!singleBidEligible(currentProject) || (currentProject.analyseSingleBid === true) === on) return;
    let updatedProj: TenderProject = { ...currentProject, updatedAt: new Date().toISOString() };
    if (on) updatedProj.analyseSingleBid = true; else delete updatedProj.analyseSingleBid;
    updatedProj = addAuditLog(
      updatedProj,
      'تحليل العطاء الواحد',
      on ? 'طلبت اللجنة إدخال سعر العطاء الواحد في الإعلان الأول وتحليله' : 'أُعيد العطاء الواحد في الإعلان الأول إلى الأصل: لا يُكشف سعره ولا يُحلَّل'
    );
    saveProject(withDefaultReadvertise(updatedProj, withoutAnalysis(currentProject)));
  };

  // تعديل عنوان المناقصة من رأسها: تسمية فقط، لا تمسّ أي حساب
  const handleRenameProject = (title: string) => {
    const next = title.trim();
    const old = currentProject.title;
    if (!next || next === old) return;
    let updatedProj: TenderProject = { ...currentProject, title: next, updatedAt: new Date().toISOString() };
    updatedProj = addAuditLog(updatedProj, 'تعديل عنوان المناقصة', `تم تعديل عنوان المناقصة من (${old}) إلى (${next})`);
    saveProject(updatedProj);
  };

  // بيانات عطاء: الجنسية والمدير المفوض ومدة التنفيذ وتفاصيل أخرى (تُذكر في التوصية)، ونفاذيته (المادة 13/أولاً، عرض فقط)، بقيد واحد في السجل
  const handleSaveBidValidity = (bidderId: string, v: { validityDays?: number; validityExtendedTo?: string; nationality?: string; executionDays?: number; authorizedManager?: string; offerDetails?: string }) => {
    const target = currentProject.bidders.find(b => b.id === bidderId);
    if (!target) return;
    const nationality = v.nationality?.trim() || undefined;
    const authorizedManager = v.authorizedManager?.trim() || undefined;
    const offerDetails = v.offerDetails?.trim() || undefined;
    const validityChanged = target.validityDays !== v.validityDays || target.validityExtendedTo !== v.validityExtendedTo;
    const dataChanged = target.nationality !== nationality || target.executionDays !== v.executionDays
      || target.authorizedManager !== authorizedManager || target.offerDetails !== offerDetails;
    if (!validityChanged && !dataChanged) return;
    const show = (d?: number, e?: string) => `${d ? `${d} يوماً` : 'بلا مدة'}${e ? `، ممدَّدة لغاية ${formatSheetDate(e)}` : ''}`;
    const next: Bidder = { ...target, validityDays: v.validityDays, validityExtendedTo: v.validityExtendedTo, nationality, executionDays: v.executionDays, authorizedManager, offerDetails };
    if (nationality === undefined) delete next.nationality;
    if (v.executionDays === undefined) delete next.executionDays;
    if (authorizedManager === undefined) delete next.authorizedManager;
    if (offerDetails === undefined) delete next.offerDetails;
    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: currentProject.bidders.map(b => b.id === bidderId ? next : b),
      updatedAt: new Date().toISOString()
    };
    const validity = `${show(target.validityDays, target.validityExtendedTo)} ← ${show(v.validityDays, v.validityExtendedTo)}`;
    const days = (d?: number) => d ? `${d} ${daysWord(d)}` : 'غير محددة';
    const changes = [
      target.nationality !== nationality && `الجنسية: ${target.nationality ?? 'غير محددة'} ← ${nationality ?? 'غير محددة'}`,
      target.executionDays !== v.executionDays && `مدة ${executionWord(currentProject.contractType)}: ${days(target.executionDays)} ← ${days(v.executionDays)}`,
      target.authorizedManager !== authorizedManager && `المدير المفوض: ${target.authorizedManager ?? 'غير محدد'} ← ${authorizedManager ?? 'غير محدد'}`,
      target.offerDetails !== offerDetails && `تفاصيل العطاء: ${target.offerDetails ?? 'لا شيء'} ← ${offerDetails ?? 'لا شيء'}`,
      validityChanged && `النفاذية: ${validity}`
    ].filter(Boolean);
    updatedProj = dataChanged
      ? addAuditLog(updatedProj, 'تعديل بيانات العطاء', `بيانات عطاء (${target.name}): ${changes.join('؛ ')}`, { bidderId })
      : addAuditLog(updatedProj, 'تعديل نفاذية العطاء', `نفاذية عطاء (${target.name}): ${validity}`, { bidderId });
    saveProject(updatedProj);
  };

  // اختيار المجهز النشط من القائمة أو من الخلاصة أو من المصفوفة (لا يغيّر updatedAt)
  const selectBidder = (id: string) => {
    // على أحدث نسخة لا نسخة الرسم: كان التبديل بعد حفظ في النقرة نفسها يمحوه (استئناف العرض الموزون من «المحضر»)
    ctx.setProjects(prev => prev.map(p => p.id === currentProject.id ? { ...p, activeBidderId: id } : p));
  };

  return {
    handleUpdateBidderName, handleAddNewBidder, handleAddExcludedBeforeAnalysis, handleDeleteBidder, handleResetAllBidders,
    handleUpdateBidderStatus, handleSaveSettings, handleSetAnalyseSingleBid, handleRenameProject, handleSaveBidValidity, selectBidder
  };
}
