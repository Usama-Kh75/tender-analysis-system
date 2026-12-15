// «ما تقرره التعليمات هنا»: المواد التي تنطبق على حال المناقصة في مرحلة التبويب المفتوح (عرض فقط).
// يُستنتج من البيانات ولا يُخزَّن، ولا يدخل حساباً ولا طباعة ولا Excel. الأحكام تعيد ما يقوله النص الرسمي وحده.
import type { BOQItem, TenderProject } from '../types/tender';
import { uniqueLegalKeys, type LegalKey } from './legalTexts';
import {
  buildRecommendation, equalPriceBids, exclusionThresholdOf, hasBidAmounts, hasNoEstimate, isCommerciallyExcluded
} from './recommendation';
import { assessBalance, correctedBalanceRows } from './weightedOffer';
import { isCommitteeCorrected } from './bidderAuditEngine';
import { preferenceReference } from './contractTypes';
import { isThirdOrLaterAnnouncement, receivedBidsCountOf, singleBidFirstAnnouncement, withoutAnalysis } from './tenderDetails';
import { isPlaceholderBidder } from './placeholderBidder';

export interface GuidanceItem { key: LegalKey; ruling: string }

const weightingRequired = (project: TenderProject, items: BOQItem[]) =>
  assessBalance(correctedBalanceRows(items), project.deviationThreshold, exclusionThresholdOf(project)).verdict === 'weighting-required';

const FINAL_ANNOUNCEMENT_RULING = 'إذا لم يُتوصَّل إلى الإحالة بعد الإعلان للمرة الثالثة والأخيرة في السنة التقويمية تُلغى المناقصة وتُعاد أثمانها للمناقصين ويُعلن عنها مجدداً في السنة التقويمية اللاحقة بإعلان جديد يأخذ تسلسلات جديدة';

export function stageGuidance(project: TenderProject, tab: string): GuidanceItem[] {
  const out: GuidanceItem[] = [];
  const add = (key: LegalKey | undefined, ruling: string) => { if (key) out.push({ key, ruling }); };
  // عطاء واحد في الإعلان الأول لا يُكشف سعره: مبالغه المخزَّنة إن وُجدت لا تُنتج تلميحات
  const withAmounts = withoutAnalysis(project) ? [] : project.bidders.filter(hasBidAmounts);

  if (tab === 'bids') {
    const rows = withAmounts.flatMap(b => b.items);
    const math = rows.some(i => i.hasMathError && !isCommitteeCorrected(i));
    const text = rows.some(i => i.hasTextDiscrepancy && !isCommitteeCorrected(i));
    if (math || text) add('art10_1_n', 'يُعوَّل على السعر المدوّن كتابةً إذا اختلف عن المدوّن رقماً، وعلى سعر الوحدة إذا لم يصحّ مبلغ الفقرة');
    if (text) add('ann4_5_b1', 'عند اختلاف السعر المكتوب بالكلمات عن الأرقام يُعتمد المكتوب بالكلمات');
    if (math) add('ann4_5_b2', 'عند اختلاف مبلغ الفقرة عن حاصل ضرب سعر الوحدة بالكمية يُعتمد سعر الوحدة، إلا إذا رأت اللجنة خطأً فادحاً في العلامة العشرية فتعتمد المبلغ وتصحّح سعر الوحدة');
    if (rows.some(isCommitteeCorrected)) {
      add('ann4_5_b3', 'تُبلِغ اللجنة مقدم العطاء بالتصحيح الحسابي ليحضر ويوقّع ويختم إزاءه');
      add('ann4_5_b5', 'إذا رفض مقدم العطاء التصحيح الحسابي يُستبعد عطاؤه وتُصادر تأميناته الأولية');
    }
    if (rows.some(i => i.unpriced)) add('art10_1_t', 'الفقرة التي لم يُدوَّن سعر إزاءها تُعدّ كلفتها مشمولة بالمبلغ الإجمالي للعطاء');
    // عطاء واحد مستلم في الإعلان الأول: حكم المادة (20)/ثانياً، إرشاد فقط (التوصية المطبوعة للعطاء الواحد لا تتغيّر)
    // العطاء الواحد يُعدّ بالمستلَم لا بالمحلَّل (أسامة 2026-11-28): عطاء مؤهل واحد بجانب عطاءات استُبعدت لنقص في التأهيل
    // ليس «عطاءً واحداً»، فيُعدّ المسجَّلون كلهم (المستبعدون قبل التحليل منهم) إن زادوا على العدد المكتوب
    const received = receivedBidsCountOf(project);
    const offers = received === undefined ? undefined : Math.max(received, project.bidders.filter(b => !isPlaceholderBidder(project, b)).length);
    if (project.announcementNo === 1 && offers === 1) {
      add('art20_2', 'لجهة التعاقد إعادة الإعلان أو الدعوة إذا تسلّمت عطاءً واحداً في الإعلان أو الدعوة الأولى');
    }
    if (withAmounts.length >= 2) add('ann4_5_b6', 'يُحدَّد تسلسل مقدمي العطاءات بعد إجراء التصحيح والتدقيق الحسابي لجميع العطاءات');
  } else if (tab === 'study' && withoutAnalysis(project)) {
    // لم ترد عطاءات أو ورد عطاء واحد في الإعلان الأول: لا كلفة ولا مقارنة، وحكم المادة (20)/ثانياً (وثالثاً/7 في الإعلان الثالث) وحده
    add('art20_2', singleBidFirstAnnouncement(project)
      ? 'لجهة التعاقد إعادة الإعلان أو الدعوة إذا تسلّمت عطاءً واحداً في الإعلان أو الدعوة الأولى'
      : 'لجهة التعاقد إعادة الإعلان أو الدعوة إذا لم يتم تسلم أي عطاء خلال مدة تقديم العطاءات');
    if (isThirdOrLaterAnnouncement(project)) add('ann2_3_7', FINAL_ANNOUNCEMENT_RULING);
  } else if (tab === 'study' && !hasNoEstimate(project)) {
    const rec = buildRecommendation(project);
    const threshold = exclusionThresholdOf(project);
    const pref = preferenceReference(project.contractType).legalKey;
    const close = rec.kind === 'tie' || rec.closeBids.length > 1;
    const equal = equalPriceBids(rec.closeBids).length > 1;
    const prefRuling = 'العطاءات المتساوية أو المتقاربة لغاية (1%) من الكلفة التخمينية يُفاضَل بينها بمعايير المفاضلة المحوّلة لقيمة مالية';

    if (withAmounts.some(b => isCommerciallyExcluded(b, threshold))) {
      add('art13_3a', 'يُستبعد العطاء الذي يزيد أو يقل عن (20%) من الكلفة التخمينية'
        + (threshold !== 20 ? `، والحد المعتمد في هذه المناقصة (${threshold}%)` : ''));
    }
    if (rec.eligible.some(b => weightingRequired(project, b.items))) {
      add('ann4_6_5', 'العطاء الأنسب سعراً الذي تتجاوز فقراته غير المتوازنة بالزيادة (10%) من عدد الفقرات تُقبل إحالته بجدول الكميات المسعّر من جهة التعاقد معدّلاً بنسبة مبلغه');
    }
    if (close) add(pref, prefRuling + (equal ? '، وعند التساوي لأصغر فئة نقدية يجوز استكمال المبادرات إن لم تُقدَّم ابتداءً وتصبح جزءاً من العطاء' : ''));
    if (equal) add('art15_4a', 'يجوز الإرساء على أكثر من متقدم إذا تساوت الأسعار والشروط ونصّت على ذلك شروط المناقصة');
    if (rec.chosenNotLowest) add('art10_1_h', 'جهة التعاقد غير ملزمة بقبول أوطأ العطاءات');
    // الإعلان الثالث فما بعد: لا إحالة بعده في السنة التقويمية تعني الإلغاء وإعادة الإعلان في السنة اللاحقة (ضوابط (2) ثالثاً/7)
    if (rec.kind === 'referral') {
      add('art13_3b', 'للجنة التحليل التوصية بالتفاوض لتخفيض الأسعار إلى الحدود المسموحة للكلفة التخمينية دون المساس بنطاق العمل المعلن، إذا كان أقل العطاءات المطابقة للمواصفات يزيد على الحدود المقبولة');
    } else if (rec.kind === 'retender') {
      if (rec.retenderReason === 'lowest-below') add('art20_4', 'لجهة التعاقد إعادة الإعلان أو الدعوة إذا كان مبلغ العطاء المستجيب أقل من الكلفة التخمينية بنسبة (20%) أو أكثر');
      else add('art20_3', 'لجهة التعاقد إعادة الإعلان أو الدعوة إذا كانت جميع العطاءات المستلمة لا تتطابق مع شروط ومعايير المناقصة');
    }
    if ((rec.kind === 'retender' || rec.kind === 'referral') && isThirdOrLaterAnnouncement(project)) add('ann2_3_7', FINAL_ANNOUNCEMENT_RULING);
  }
  const keys = uniqueLegalKeys(out.map(i => i.key));
  return keys.map(k => out.find(i => i.key === k)!);
}
