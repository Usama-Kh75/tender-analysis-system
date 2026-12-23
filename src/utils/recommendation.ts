import type { Bidder, TenderProject } from '../types/tender';
import { noBidsReceived, singleBidFirstAnnouncement } from './tenderDetails';

/**
 * محرك توصية لجنة التحليل — مصدر واحد تستخدمه خلاصة الترسية والمحضر المطبوع معاً،
 * فلا تختلف التوصية بين الشاشة والورق. كل حالة مسندة إلى نص تعليمات تنفيذ العقود
 * الحكومية رقم (1) لسنة 2025 وضوابطها (منقولة حرفياً من النص الرسمي):
 *
 * - المادة (13)/ثالثاً/أ: استبعاد العطاء الذي يزيد أو يقل عن (20%) من الكلفة التخمينية.
 * - المادة (13)/ثالثاً/ب: للجنة التحليل التوصية للجنة المركزية بالتفاوض لتخفيض الأسعار
 *   إذا كان أقل العطاءات المطابقة يزيد على الحدود المقبولة. التفاوض نفسه ليس من اختصاصها.
 * - ضوابط رقم (5) — معايير المفاضلة: تُطبَّق عند تساوي أسعار العطاءات المستجيبة أو
 *   تقاربها لغاية (1%) من الكلفة التخمينية، وتحوَّل لقيمة مالية لأغراض المفاضلة.
 * - المادة (15)/رابعاً/أ: لجهة التعاقد إرساء المناقصة على أكثر من متقدم إذا تساوت
 *   الأسعار والشروط، على أن يُذكر ذلك في شروط المناقصة.
 * - المادة (20)/أولاً وثالثاً ورابعاً: حالات جواز إعادة الإعلان أو الدعوة.
 * - المادة (10)/أولاً/هـ: جهة التعاقد غير ملزمة بقبول أوطأ العطاءات.
 *
 * النظام لا يقرر: يصوغ التوصية، ويبقى القرار للجنة والجهة المخولة بالمصادقة.
 */

// ضوابط رقم (5): نطاق التقارب الذي تُطبق عنده معايير المفاضلة (نسبة من الكلفة التخمينية)
export const PREFERENCE_BAND_PERCENT = 1;

// المبالغ تُعد متساوية حين يقل فرقها عن أصغر فئة نقدية معتبرة
const SAME_AMOUNT_TOLERANCE = 0.01;

export type RecommendationKind = 'award' | 'tie' | 'referral' | 'retender' | 'no-estimate';

/**
 * العطاءات المتقاربة التي يساوي مبلغها مبلغ عطاء آخر منها لأصغر فئة نقدية: لها وحدها تُستكمل المبادرات إن لم
 * تُقدَّم ابتداءً (ضوابط رقم (5) ثانياً/2 وثالثاً/2 ورابعاً/2). قد تكون بعض المتقاربة لا كلها (اثنان متساويان وثالث
 * ضمن 1%)، فلا يكفي exactTie
 */
export function equalPriceBids(closeBids: Bidder[]): Bidder[] {
  return closeBids.filter(b => closeBids.some(o => o.id !== b.id
    && Math.abs(o.totals.totalBidderAmount - b.totals.totalBidderAmount) < SAME_AMOUNT_TOLERANCE));
}

export interface Recommendation {
  kind: RecommendationKind;
  /** العطاءات المؤهلة (ضمن الحدود وغير مستبعدة من اللجنة)، مرتبة من الأوطأ */
  eligible: Bidder[];
  /** العطاء المعني بالتوصية: الموصى به (award)، أو الأوطأ بين المتقاربة (tie)، أو المحال للتفاوض (referral)، أو أقل العطاءات (retender) */
  primary?: Bidder;
  /** العطاءات المتقاربة ضمن نطاق المفاضلة، ويشمل الأوطأ نفسه (tie فقط، أو تنبيه مرافق لـ award) */
  closeBids: Bidder[];
  /** هل تساوت مبالغ العطاءات المتقاربة تماماً (لا مجرد تقارب ضمن 1%) */
  exactTie: boolean;
  /** العطاء الموصى به جاء باختيار صريح من اللجنة («اختيار للترسية») لا بالترتيب الآلي */
  chosenByCommittee: boolean;
  /** اختارت اللجنة عطاءً مؤهلاً غير الأوطأ — يستلزم تثبيت المسوغات في التقرير */
  chosenNotLowest: boolean;
  /** سبب إعادة الإعلان المقترح (retender فقط) */
  retenderReason?: 'lowest-below' | 'all-rejected' | 'no-bids' | 'single-bid';
}

/**
 * حد استبعاد العطاء بانحرافه الكلي (المادة 13/ثالثاً/أ). منفصل عن حد الفقرة المنحرفة (deviationThreshold)؛
 * والمناقصة المحفوظة قبل الفصل لا حقل لها فيرجع إلى حد الفقرة (20% للجميع)، فلا ترحيل
 */
export const exclusionThresholdOf = (project: Pick<TenderProject, 'deviationThreshold' | 'exclusionThreshold'>): number =>
  project.exclusionThreshold ?? project.deviationThreshold;

export const isCommerciallyExcluded = (bidder: Bidder, threshold: number): boolean =>
  Math.abs(bidder.totals.totalDeviationPercent) > threshold;

/**
 * شركة أُضيفت ولم تُدخل مبالغها بعد ليست عطاءً: لا تدخل الترتيب ولا التوصية ولا المحضر.
 * كانت تظهر «الأفضل سعرياً» بمبلغ صفر، وبعد إدخال الكلفة التخمينية تُعد «أقل العطاءات»
 * بانحراف -100% فتقود التوصية إلى إعادة الإعلان
 */
export const hasBidAmounts = (bidder: Bidder): boolean => bidder.totals.totalBidderAmount > 0;

/** لا كلفة تخمينية بعد: كل الانحرافات صفر، فلا يُحكم بقبول ولا استبعاد */
export const hasNoEstimate = (project: TenderProject): boolean =>
  project.bidders.every(b => !(b.totals.totalEstimatedAmount > 0));

const isRejectedByCommittee = (bidder: Bidder): boolean => bidder.status === 'disqualified';

/**
 * أعداد العطاءات المحلَّلة: غير المؤهلة = مستبعدة اللجنة أو المتجاوزة حد الاستبعاد، والمؤهلة = الباقي.
 * مصدر واحد لبطاقتي «العطاءات المؤهلة» و«المستبعدة» في الملخص ولملصق الرأس؛ null قبل الكلفة التخمينية
 */
export function eligibilityCounts(project: TenderProject): { analyzed: number; eligible: number; excluded: number } | null {
  if (hasNoEstimate(project)) return null;
  const threshold = exclusionThresholdOf(project);
  const analyzed = project.bidders.filter(hasBidAmounts);
  const excluded = analyzed.filter(b => isRejectedByCommittee(b) || isCommerciallyExcluded(b, threshold)).length;
  return { analyzed: analyzed.length, eligible: analyzed.length - excluded, excluded };
}

const byAmount = (a: Bidder, b: Bidder) => a.totals.totalBidderAmount - b.totals.totalBidderAmount;

export function buildRecommendation(project: TenderProject): Recommendation {
  const threshold = exclusionThresholdOf(project);
  const candidates = project.bidders.filter(b => hasBidAmounts(b) && !isRejectedByCommittee(b));
  const eligible = candidates.filter(b => !isCommerciallyExcluded(b, threshold)).sort(byAmount);

  const none = { closeBids: [], exactTie: false, chosenByCommittee: false, chosenNotLowest: false };

  // لم ترد عطاءات (العدد المستلم صفر): إعادة الإعلان لعدم ورود عطاءات (المادة (20)/ثانياً)، ولا حاجة لكلفة تخمينية
  if (noBidsReceived(project)) {
    return { ...none, kind: 'retender', eligible: [], retenderReason: 'no-bids' };
  }
  // عطاء واحد في الإعلان الأول (غير العرض الوحيد): إعادة الإعلان بالمادة نفسها، ولا يدخل العطاء في ترتيب ولا ترسية (سعره لا يُكشف)
  if (singleBidFirstAnnouncement(project)) {
    return { ...none, kind: 'retender', eligible: [], retenderReason: 'single-bid' };
  }

  // بلا كلفة تخمينية تظهر كل الانحرافات صفراً، فلا يمكن تطبيق المادة (13)/ثالثاً/أ ولا صياغة توصية
  if (hasNoEstimate(project)) {
    return { ...none, kind: 'no-estimate', eligible: [] };
  }

  if (eligible.length === 0) {
    // المادة (13)/ثالثاً/ب مشروطة بأن يكون «أقل العطاءات» نفسه زائداً على الحدود؛ فإن كان
    // أقلها ناقصاً عنها لم ينطبق الاستثناء وإن زادت عطاءات أخرى — وينطبق المادة (20)/رابعاً
    const lowestCandidate = [...candidates].sort(byAmount)[0];
    if (lowestCandidate && lowestCandidate.totals.totalDeviationPercent > threshold) {
      return { ...none, kind: 'referral', eligible, primary: lowestCandidate };
    }
    return {
      ...none,
      kind: 'retender',
      eligible,
      primary: lowestCandidate,
      retenderReason: lowestCandidate ? 'lowest-below' : 'all-rejected'
    };
  }

  const lowest = eligible[0];
  const band = lowest.totals.totalEstimatedAmount * PREFERENCE_BAND_PERCENT / 100;
  const closeBids = eligible.filter(
    b => b.totals.totalBidderAmount - lowest.totals.totalBidderAmount <= Math.max(band, SAME_AMOUNT_TOLERANCE)
  );
  const exactTie = closeBids.length > 1 && closeBids.every(
    b => Math.abs(b.totals.totalBidderAmount - lowest.totals.totalBidderAmount) < SAME_AMOUNT_TOLERANCE
  );

  // اختيار اللجنة الصريح («اختيار للترسية») يتقدم على الترتيب الآلي، بشرط أن يكون اختياراً واحداً.
  // تعدد الاختيارات (بيانات قديمة قبل أن يصبح الاختيار حصرياً) يُعد التباساً فيُتجاهل
  const chosenAll = eligible.filter(b => b.status === 'recommended' || b.status === 'awarded');
  const chosen = chosenAll.length === 1 ? chosenAll[0] : undefined;

  if (chosen) {
    return {
      kind: 'award',
      eligible,
      primary: chosen,
      closeBids: closeBids.length > 1 ? closeBids : [],
      exactTie,
      chosenByCommittee: true,
      chosenNotLowest: chosen.id !== lowest.id && !closeBids.some(b => b.id === chosen.id)
    };
  }

  if (closeBids.length > 1) {
    return { ...none, kind: 'tie', eligible, primary: lowest, closeBids, exactTie };
  }

  return { ...none, kind: 'award', eligible, primary: lowest };
}

/** المرشحون الثلاثة (ضوابط رقم (4) أحد عشر/10): الموصى به ثم بقية المؤهلين من الأوطأ؛ للإحالة وحدها ومع مؤهلَين فأكثر */
export function awardCandidates(rec: Recommendation): Bidder[] {
  const first = rec.primary;
  if (rec.kind !== 'award' || !first || rec.eligible.length < 2) return [];
  return [first, ...rec.eligible.filter(b => b.id !== first.id)].slice(0, 3);
}

/** العطاء الفائز الذي يجوز له العرض الموزون (ضوابط (4) سادساً/5: «العطاء المستجيب والأنسب سعراً»،
 *  وتعديل الأسعار «بنفس نسبة مبلغ العطاء الفائز»): الموصى به في توصية ترسية وحدها، أي الأدنى المؤهل
 *  أو مختار اللجنة. لا شيء في التساوي قبل اختيارها، ولا في الإحالة بالتفاوض أو إعادة الطرح */
export function offerWinner(project: TenderProject): Bidder | undefined {
  const rec = buildRecommendation(project);
  return rec.kind === 'award' && rec.primary && hasBidAmounts(rec.primary) ? rec.primary : undefined;
}
