// «الخطوة التالية» تحت العنوان وحالة كل شركة في بطاقتها.
// كل ما هنا يُستنتج من بيانات المناقصة ولا يُخزَّن، فلا تحويل للمناقصات القديمة،
// وإن رجعت اللجنة عن خطوة (ألغت اختيار الترسية) رجع الشريط إليها.
import { equalTie } from './equalTie';
import type { Bidder, TenderProject } from '../types/tender';
import { isPending, isUnpricedRow } from './tableFilters';
import { itemsWithErrorsText } from './arabicCount';
import { buildRecommendation, hasBidAmounts, hasNoEstimate } from './recommendation';
import { currentStatus } from './orderStatus';
import { excludedBeforeAnalysisCount, isThirdOrLaterAnnouncement, reannounceTimes, singleBidFirstAnnouncement, withoutAnalysis } from './tenderDetails';
import type { StatusStage } from '../types/tender';

/** الموقف يُسجَّل من أول يوم تدخل فيه الطلبية ويتبع عمل اللجنة (أسامة 2026-11-19)، فوجوده لا يعني أن المحضر انتهى.
 *  المحضر منتهٍ حين يكون آخر موقف خروج الطلبية من اللجنة بعد اختيار الفائز. «معادة من التدقيق» رجوع إلى اللجنة،
 *  و«إجراء آخر» مجهول المعنى، فكلاهما يُبقي خطوة المحضر */
const REPORT_DONE_STAGES: ReadonlySet<StatusStage> = new Set<StatusStage>(['audit', 'reviewCommittee', 'referralPending', 'referred', 'sentToContracts']);
export const reportLeftCommittee = (p: TenderProject): boolean => {
  const s = currentStatus(p)?.stage;
  return !!s && REPORT_DONE_STAGES.has(s as StatusStage);
};

/** توصيتها إعادة إعلان (لم ترد عطاءات أو لا عطاء مؤهلاً): محضرها منتهٍ حين يكون آخر موقف «إعادة إعلان» أو أي موقف خروج من اللجنة */
export const noBidsReportDone = (p: TenderProject): boolean => currentStatus(p)?.stage === 'readvertise' || reportLeftCommittee(p);

/** مناقصة بلا فائز بعد التحليل: «إعادة إعلان» ينهي محضرها حين تكون التوصية إعادة إعلان، لا رفع الموضوع للتفاوض */
export const noWinnerReportDone = (p: TenderProject): boolean => buildRecommendation(p).kind === 'retender' ? noBidsReportDone(p) : reportLeftCommittee(p);

export type BidderAuditState = { kind: 'empty' } | { kind: 'pending'; count: number } | { kind: 'done' };

/** فقرات فيها أخطاء لم تُعالج (خطأ ضرب، خلاف تفقيط، اختلاف قراءتين)، والفقرة التي فيها أكثر من واحد تُعدّ مرة */
const pendingCount = (b: Bidder): number => b.items.filter(isPending).length;

/** عدد الفقرات غير المسعّرة للعرض فقط (0 لمن لا مبالغ له)، ولا تدخل في حالة التدقيق */
export const unpricedCount = (b: Bidder): number => (hasBidAmounts(b) ? b.items.filter(isUnpricedRow).length : 0);

export function bidderAuditState(b: Bidder): BidderAuditState {
  if (!hasBidAmounts(b)) return { kind: 'empty' };
  const count = pendingCount(b);
  return count > 0 ? { kind: 'pending', count } : { kind: 'done' };
}

export interface TenderPath {
  hasEstimate: boolean;
  /** entered: الشركات التي لها مبالغ؛ registered: الشركات المسجّلة التي يُنتظر إدخال عطائها، أي ما عدا المستبعد قبل التحليل؛
   *  excludedBefore: الشركات المستبعدة بقرار اللجنة بلا مبالغ (لا عطاء يُدخل لها، فلا تمنع اكتمال المرحلة ولا تُطلب «خطوة إدخال»)؛
   *  expected للعرض: الأكبر من العطاءات المستلمة (إن أُدخلت) وكل المسجّلين، فالمستلمة قد تزيد على المحلَّلة بحق */
  bids: { entered: number; registered: number; excludedBefore: number; expected: number };
  /** pending في الشركات ذوات المبالغ غير المستبعدة بقرار اللجنة؛ firstBidderId أولها بترتيب الشركات */
  audit: { pending: number; firstBidderId: string | null };
  /** من اختارته اللجنة للترسية، وnull قبل اختيارها */
  award: { name: string } | null;
  /** اكتمل الإدخال والتدقيق ولا عطاء يُختار: صياغة التوصية (رفع الموضوع أو إعادة الإعلان)، وإلا null */
  noWinner: string | null;
}

/** التوصية حين لا عطاء مؤهل، بصياغة بطاقة التوصية في «الدراسة والتوصية» */
const noWinnerText = (p: TenderProject, kind: string): string | null =>
  kind === 'referral' ? 'لا عطاء ضمن الحدود المقبولة، والتوصية برفع الموضوع إلى اللجنة المركزية للنظر في التفاوض'
  : kind === 'retender' ? `لا عطاء مؤهل، والتوصية ${isThirdOrLaterAnnouncement(p)
    ? 'بإلغاء المناقصة وإعادة الإعلان عنها في السنة التقويمية اللاحقة'
    : 'بعرض الموضوع على جهة التعاقد للنظر في إعادة الإعلان'}`
  : null;

/** كل العطاءات استُبعدت قبل التحليل: لا عطاء يُنتظر إدخاله، فالمرحلة الأولى تكتمل بالكلفة وتنتهي بإعادة الإعلان */
export const allExcludedBeforeAnalysis = (bids: { registered: number; excludedBefore: number }): boolean =>
  bids.registered === 0 && bids.excludedBefore > 0;

/** تنبيه المستلمة غير المسجّلة، وفارغ حين لا فرق */
export const unregisteredNote = (bids: TenderPath['bids']): string =>
  bids.expected > bids.registered + bids.excludedBefore
    ? `. استُلمت (${bids.expected}) عطاءات، وأُدخل منها (${bids.entered}) للتحليل التجاري. العطاء الذي فيه نقص جوهري (كالتأمينات الأولية) يُعدّ مستلماً ولا يُحلَّل تجارياً، وإن لم يكن فيه نقص فأضفه من «إضافة مجهز».`
    : '';

/** نص «كل العطاءات استُبعدت»: لا يُقال «كل العطاءات» وفي المستلمة ما لم يُسجَّل */
export const excludedAllText = (bids: TenderPath['bids']): string =>
  bids.expected > bids.excludedBefore
    ? `استُبعدت كل العطاءات المسجّلة قبل التحليل التجاري (${bids.excludedBefore} من ${bids.expected} مستلمة)`
    : 'استُبعدت كل العطاءات قبل التحليل التجاري';

export function tenderPath(p: TenderProject): TenderPath {
  // العطاء الواحد في الإعلان الأول لا يُكشف سعره: مبالغه المخزَّنة إن وُجدت لا تُعدّ في الإدخال ولا التدقيق
  const withAmounts = singleBidFirstAnnouncement(p) ? [] : p.bidders.filter(hasBidAmounts);
  // العطاء الذي استبعدته اللجنة لا يُرتَّب ولا يُرسى عليه (كمانع الترسية في awardBlockers)، فأخطاؤه الحسابية لا تُعدّ هنا
  const auditable = withAmounts.filter(b => b.status !== 'disqualified');
  const pendingBidders = auditable.filter(b => pendingCount(b) > 0);
  const rec = buildRecommendation(p);
  const excludedBefore = excludedBeforeAnalysisCount(p);
  const hasEstimate = !hasNoEstimate(p);
  const registered = p.bidders.length - excludedBefore;
  const complete = hasEstimate && pendingBidders.length === 0
    && (allExcludedBeforeAnalysis({ registered, excludedBefore }) || (withAmounts.length > 0 && withAmounts.length === registered));
  return {
    hasEstimate,
    bids: {
      entered: withAmounts.length,
      registered,
      excludedBefore,
      expected: Math.max(p.receivedBidsCount ?? 0, p.bidders.length)
    },
    audit: {
      pending: auditable.reduce((n, b) => n + pendingCount(b), 0),
      firstBidderId: pendingBidders[0]?.id ?? null
    },
    award: rec.chosenByCommittee && rec.primary ? { name: rec.primary.name } : null,
    noWinner: complete ? noWinnerText(p, rec.kind) : null
  };
}

export type StageId = 'bids' | 'study' | 'report';
export type StageState = 'done' | 'current' | 'upcoming';
const STAGE_ORDER: StageId[] = ['bids', 'study', 'report'];

/** حال مراحل التبويبات الثلاثة، مستنتجة ولا تُخزَّن. كل مرحلة مكتملة بشرطها هي:
 *  الأولى بالكلفة التخمينية ومبالغ كل الشركات المسجّلة وبلا فقرات معلّقة (وبعد اختيار الترسية لا يمنع مجهز بلا مبالغ اكتمالها، لأن اللجنة قررت دونه)، والثانية باختيار الترسية (أو بتوصية بلا فائز حين لا عطاء مؤهل)،
 *  والثالثة بخروج الطلبية من اللجنة بعد الاختيار (آخر موقف: التدقيق أو المراجعة أو الإحالة أو العقود). وأول مرحلة غير مكتملة «قيد العمل»، وما بعدها من غير المكتمل «لم تبدأ» */
export function stageStates(p: TenderProject): Record<StageId, StageState> {
  if (withoutAnalysis(p)) {
    // لا كلفة ولا عطاءات ولا مقارنة: المرحلتان الأوليان مكتملتان، والمحضر بخروج الطلبية من اللجنة
    const reportDone = noBidsReportDone(p);
    return { bids: 'done', study: 'done', report: reportDone ? 'done' : 'current' };
  }
  const path = tenderPath(p);
  const done: Record<StageId, boolean> = {
    bids: path.hasEstimate && path.audit.pending === 0
      && (allExcludedBeforeAnalysis(path.bids) || (path.bids.registered > 0 && (path.bids.entered === path.bids.registered || path.award !== null))),
    study: path.award !== null || path.noWinner !== null,
    report: path.award !== null ? reportLeftCommittee(p) : path.noWinner !== null && noWinnerReportDone(p)
  };
  let seenCurrent = false;
  const out = {} as Record<StageId, StageState>;
  for (const id of STAGE_ORDER) {
    if (done[id]) out[id] = 'done';
    else if (!seenCurrent) { out[id] = 'current'; seenCurrent = true; }
    else out[id] = 'upcoming';
  }
  return out;
}

export type NextStepTarget = 'bids' | 'importEstimate' | 'audit' | 'study' | 'report';
export interface NextStepAction { label: string; target: NextStepTarget; bidderId?: string }
export interface NextStep {
  /** stageDone: سطر ختام مرحلة العطاءات والتدقيق في تبويبها، أو مرحلة الدراسة والتوصية بعد اختيار الفائز (stageStep وحده) */
  kind: 'estimate' | 'audit' | 'bids' | 'award' | 'report' | 'stageDone';
  text: string;
  actions: NextStepAction[];
}

/** خطوة التبويب المفتوح وحده (قرار أسامة 2026-11-18: التلميحات والأزرار خاصة بالتبويب الذي يحتويها).
 *  العطاءات والتدقيق: خطوات الكلفة والتدقيق والإدخال، فإذا اكتملت سطر ختام وزر إلى الدراسة، بلا اسم فائز.
 *  والانتقال يدوي: اللجنة قد تراجع الفقرة الأخيرة بعد إدخالها، فلا يُقفز بها وحده.
 *  الدراسة والتوصية: قبل اختيار الفائز نص بلا أزرار (جدول «مقارنة العطاءات وقرار اللجنة» في التبويب نفسه)، وبعده سطر ختام
 *  وزر إلى المحضر (سواء سُجّل الموقف أم لا)، وما لم تكتمل الأولى null.
 *  المحضر: ما لم تكتمل الأولى سطر بلا زر؛ وقبل اختيار الفائز سطر وزر إلى الدراسة والتوصية؛ ثم المحضر والموقف.
 *  activeBidderId (اختياري، لتبويب العطاءات): إن كانت خطوة التدقيق وللمجهز المعروض فقرات معلّقة فالنص بلا زر ويُلحق به الإرشاد إلى شريط الجدول، وإلا زر «الانتقال إلى «اسم المجهز»» */
export function stageStep(p: TenderProject, tab?: string, activeBidderId?: string): NextStep | null {
  if (withoutAnalysis(p)) {
    const single = singleBidFirstAnnouncement(p);
    if (tab === 'study') {
      return {
        kind: 'stageDone',
        text: `التوصية ${isThirdOrLaterAnnouncement(p) ? 'بإلغاء المناقصة وإعادة الإعلان عنها في السنة التقويمية اللاحقة' : `بإعادة الإعلان${reannounceTimes(p)}`} ${single ? 'لورود عطاء واحد في الإعلان الأول' : 'لعدم ورود عطاءات'} (المادة 20/ثانياً). المرحلة التالية: المحضر`,
        actions: [{ label: 'الانتقال إلى المحضر', target: 'report' }]
      };
    }
    if (tab === 'report') return nextStep(p);
    return {
      kind: 'stageDone',
      text: single
        ? 'ورد عطاء واحد في الإعلان الأول (عدد العطاءات المستلمة 1)، ولا يُكشف سعره. المرحلة التالية: الدراسة والتوصية'
        : 'لم ترد عطاءات في هذه المناقصة (عدد العطاءات المستلمة 0). المرحلة التالية: الدراسة والتوصية',
      actions: [{ label: 'الانتقال إلى الدراسة والتوصية', target: 'study' }]
    };
  }
  const step = nextStep(p);
  const firstStage = !!step && (step.kind === 'estimate' || step.kind === 'audit' || step.kind === 'bids');
  if (tab !== 'study' && tab !== 'report' && !firstStage) {
    const { bids } = tenderPath(p);
    if (allExcludedBeforeAnalysis(bids)) {
      return {
        kind: 'stageDone',
        text: `اكتملت مرحلة العطاءات والتدقيق: ${excludedAllText(bids)}. المرحلة التالية: الدراسة والتوصية${unregisteredNote(bids)}`,
        actions: [{ label: 'الانتقال إلى الدراسة والتوصية', target: 'study' }]
      };
    }
    return {
      kind: 'stageDone',
      text: `اكتملت مرحلة العطاءات والتدقيق: أُدخلت العطاءات (${bids.entered} من ${bids.expected}) ودُقّقت. المرحلة التالية: الدراسة والتوصية`
        + unregisteredNote(bids),
      actions: [{ label: 'الانتقال إلى الدراسة والتوصية', target: 'study' }]
    };
  }
  if (tab === 'study' && !firstStage) {
    const { award, noWinner } = tenderPath(p);
    if (award || noWinner) {
      return {
        kind: 'stageDone',
        text: `اكتملت مرحلة الدراسة والتوصية: ${award ? `اختارت اللجنة «${award.name}»` : noWinner}. المرحلة التالية: المحضر`,
        actions: [{ label: 'الانتقال إلى المحضر', target: 'report' }]
      };
    }
  }
  if (!step) return null;
  if (tab === 'report') {
    if (firstStage) {
      return { ...step, text: `لم تكتمل مرحلة العطاءات والتدقيق (${step.text.replace(/^الخطوة التالية: /, '')})، فالمحضر قبل إكمالها غير نهائي`, actions: [] };
    }
    if (step.kind === 'award') {
      return { ...step, text: 'الخطوة التالية: اختيار العطاء الفائز في «الدراسة والتوصية»', actions: [{ label: 'الانتقال إلى الدراسة والتوصية', target: 'study' }] };
    }
    return step;
  }
  if (tab === 'study') {
    // الفائز لم يُختر (وإلا عاد سطر الختام أعلاه). ملاحظة العطاءات المستلمة تخص الإدخال، فمكانها سطر ختام المرحلة الأولى
    const tie = step.kind === 'award' ? equalTie(p) : null;
    if (tie && !tie.settled) {
      return { ...step, text: 'الخطوة التالية: تساوت أسعار العطاءات، فتُطلب المبادرات لحسم المنافسة (زر «تسجيل المبادرات» أعلى جدول المقارنة)', actions: [] };
    }
    return step.kind === 'award'
      ? { ...step, text: 'الخطوة التالية: دراسة العطاءات ومقارنتها، ثم اختيار العطاء الفائز بزر «اختيار للترسية» في جدول «مقارنة العطاءات وقرار اللجنة»', actions: [] }
      : null;
  }
  if (!firstStage) return null;
  // خطوة التدقيق في تبويب العطاءات مع المجهز المعروض: زر «عرض الفقرات» مكرَّر لأن شريط الجدول فيه «التدقيق والتصحيح الحسابي»
  if (step.kind === 'audit' && activeBidderId) {
    const shown = p.bidders.find(b => b.id === activeBidderId);
    if (shown && bidderAuditState(shown).kind === 'pending') {
      return { ...step, text: `${step.text} — افتح «التدقيق والتصحيح الحسابي» من شريط الجدول`, actions: [] };
    }
    // الفقرات المعلّقة في مجهز آخر: زر واحد للانتقال إليه
    const first = step.actions[0]?.bidderId;
    const other = first ? p.bidders.find(b => b.id === first) : undefined;
    if (other) {
      return { ...step, actions: [{ label: `الانتقال إلى «${other.name}»`, target: 'audit', bidderId: other.id }] };
    }
  }
  return step;
}

/** الخطوة الواحدة التالية: أول شرط يتحقق، وnull حين لا شيء ينتظر. مستنتجة ولا تُخزَّن */
export function nextStep(p: TenderProject): NextStep | null {
  if (withoutAnalysis(p)) {
    if (noBidsReportDone(p)) return null;
    return {
      kind: 'report',
      text: `${singleBidFirstAnnouncement(p) ? 'ورد عطاء واحد في الإعلان الأول.' : 'لم ترد عطاءات.'} الخطوة التالية: معاينة المحضر وطباعته من الشريط أدناه، ثم تسجيل الموقف «إعادة إعلان» من شارة الموقف أعلاه أو «كشف الموقف»`,
      actions: []
    };
  }
  const path = tenderPath(p);
  if (!path.hasEstimate) {
    return {
      kind: 'estimate',
      text: 'الخطوة التالية: استيراد كشف الكلف التخمينية',
      actions: [{ label: 'استيراد كشف الكلف التخمينية', target: 'importEstimate' }]
    };
  }
  if (path.audit.pending > 0) {
    const action: NextStepAction = { label: 'عرض الفقرات التي فيها أخطاء', target: 'audit' };
    if (path.audit.firstBidderId) action.bidderId = path.audit.firstBidderId;
    return {
      kind: 'audit',
      text: `الخطوة التالية: ${itemsWithErrorsText(path.audit.pending)} لم تُعالج`,
      actions: [action]
    };
  }
  // المستبعد قبل التحليل (بلا مبالغ) لا ينتظر إدخال عطاء
  const empty = p.bidders.find(b => !hasBidAmounts(b) && b.status !== 'disqualified');
  if (empty && !path.award) {
    const action: NextStepAction = { label: 'إدخال العطاء', target: 'bids', bidderId: empty.id };
    return {
      kind: 'bids',
      text: `الخطوة التالية: إدخال عطاء «${empty.name}»`,
      actions: [action]
    };
  }
  const statusVerb = (p.statusLog?.length ?? 0) > 0 ? 'تحديث' : 'تسجيل';
  if (path.noWinner) {
    if (noWinnerReportDone(p)) return null;
    return {
      kind: 'report',
      text: `${path.noWinner}. الخطوة التالية: معاينة المحضر وطباعته من الشريط أدناه، ثم ${statusVerb} الموقف عند إرساله من شارة الموقف أعلاه أو «كشف الموقف»`,
      actions: []
    };
  }
  if (!path.award) {
    return {
      kind: 'award',
      text: `اكتمل إدخال العطاءات (${path.bids.entered} من ${path.bids.expected}) والكلفة التخمينية. الخطوة التالية: دراسة العطاءات والتوصية بالإحالة`
        + unregisteredNote(path.bids),
      actions: [{ label: 'الانتقال إلى الدراسة والتوصية', target: 'study' }]
    };
  }
  if (!reportLeftCommittee(p)) {
    // لا زر للموقف هنا (أسامة 2026-11-19): أول موقف يُسجَّل عند إنشاء المناقصة، وتحديثه من شارة الموقف أو «كشف الموقف»
    return {
      kind: 'report',
      text: `اختارت اللجنة «${path.award.name}». الخطوة التالية: معاينة المحضر وطباعته من الشريط أدناه، ثم ${statusVerb} الموقف عند إرساله من شارة الموقف أعلاه أو «كشف الموقف»`,
      actions: []
    };
  }
  return null;
}
