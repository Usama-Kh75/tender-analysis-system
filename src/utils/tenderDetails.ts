import type { InvitationType, TenderProject } from '../types/tender';
import { hasBidAmounts } from './recommendation';
import { isPlaceholderBidder, isUntouchedBidder } from './placeholderBidder';

/**
 * بيانات المناقصة الاختيارية (منذ الإصدار 1.19.0): تُعرض في رأس المحضر وبطاقة المناقصة وملفات Excel، ولا يُطبع منها إلا ما أُدخل.
 * لا تدخل في حساب المبالغ أو الترتيب، لكنها تغذّي أحكام التعليمات المعروضة وتذكيراتها (بعد 1.32.6، لم تُصدر):
 * عدد المستلمة (bidCountGap وملصق العدد)، ورقم الإعلان (إعادة الإعلان في الإعلان الثالث وموافقات الزيادة)، وأسلوب الدعوة
 * (الإعفاء من التأمينات الأولية: bidBondExempt). والعطاء الواحد في الإعلان الأول (غير العرض الوحيد) يُنتج توصية إعادة الإعلان
 * بلا كشف سعره (singleBidFirstAnnouncement، منذ 1.33.5).
 */

/** أساليب التعاقد كما سمّتها المادة (6)؛ المسابقة (خامساً) ليست تحليل أسعار فلا تُدرج. */
export const INVITATION_TYPES: Record<InvitationType, { label: string }> = {
  general: { label: 'مناقصة عامة' },
  limited: { label: 'مناقصة محدودة' },
  twoStage: { label: 'مناقصة بمرحلتين' },
  direct: { label: 'دعوة مباشرة' },
  singleSource: { label: 'عطاء واحد (العرض الوحيد)' }
};

export const INVITATION_TYPE_ORDER: InvitationType[] = ['general', 'limited', 'twoStage', 'direct', 'singleSource'];

/** النوع غير المعروف (من localStorage أو نسخة احتياطية) يُعامل كغير محدد. */
export function invitationTypeInfo(type?: string): { label: string } | undefined {
  return type && Object.hasOwn(INVITATION_TYPES, type) ? INVITATION_TYPES[type as InvitationType] : undefined;
}

// الإعلان للمرة الثالثة والأخيرة في السنة التقويمية، ثم يُلغى ويُعاد في السنة اللاحقة بتسلسل جديد (ضوابط رقم (2) ثالثاً/7)،
// فالمختار من القوائم 1 إلى 3 فقط (أسامة 2026-12-15). الرابع والخامس يبقيان معروفين للعرض فقط: قيمة خُزّنت قبل هذا لا تُمحى ولا تُهمل
const ORDINALS = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس'];
export const MAX_ANNOUNCEMENTS = 3;
export const ANNOUNCEMENT_ORDER = Array.from({ length: MAX_ANNOUNCEMENTS }, (_, i) => i + 1);
export const ANNOUNCEMENT_LIMIT_HINT = 'لا يتجاوز ثلاثة إعلانات في السنة التقويمية (ضوابط رقم (2) ثالثاً/7)';

/** «الإعلان الأول» …؛ undefined لقيمة غير محددة أو خارج القائمة. */
export function announcementLabel(no?: number): string | undefined {
  return no && Number.isInteger(no) && no >= 1 && no <= ORDINALS.length ? `الإعلان ${ORDINALS[no - 1]}` : undefined;
}

/** خيارات قائمة الإعلان: 1 إلى 3، ومعها القيمة الحالية إن كانت مخزَّنة بأعلى من ذلك فلا تسقط بصمت عند فتح النافذة */
export function announcementOptions(current?: number | ''): number[] {
  return typeof current === 'number' && current > MAX_ANNOUNCEMENTS && announcementLabel(current)
    ? [...ANNOUNCEMENT_ORDER, current]
    : ANNOUNCEMENT_ORDER;
}

/**
 * عدد العطاءات المستلمة المُدخل (من الإعدادات أو من كشف الموقف): رسالة الخطأ أو null. مصدر واحد للموضعين.
 * لا يقل عن المحلَّلة تجارياً وإلا تناقض المحضر مع جدول «أولاً»، والصفر لا يُقبل ومعه مجهز له مبالغ أو سجل.
 */
export function receivedBidsCountError(project: TenderProject, received: number | undefined): string | null {
  if (received === undefined) return null;
  const analyzed = analyzedBidsCount(project);
  const blocking = biddersBlockingNoBids(project);
  if (!Number.isInteger(received) || received < 0) return 'أدخل عدداً صحيحاً (0 = لم ترد عطاءات)، أو اتركه فارغاً.';
  if (received < analyzed) return `لا يقل عن عدد العطاءات المحلَّلة تجارياً في هذه المناقصة (${analyzed}).`;
  if (received === 0 && blocking > 0) return `لا يكون صفراً وفي المناقصة (${blocking}) مجهز له مبالغ أو استبعاد أو سجل: ورد منه عطاء. احذفه أولاً إن لم يرد عطاء فعلاً.`;
  return null;
}

/** العدد المستلم كما يُكتب في كشف الموقف: صفر وما فوقه يُعرض (الصفر «لم ترد عطاءات» معلومة)، وغير المُدخل فارغ */
export function receivedBidsText(n: unknown): string {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 ? String(n) : '';
}

/** عدد العطاءات التي حُلِّلت تجارياً: من لها مبالغ فقط، كما في المحضر (hasBidAmounts). */
export const analyzedBidsCount = (project: TenderProject): number => project.bidders.filter(hasBidAmounts).length;

/** عدد العطاءات المستلمة إن أُدخل رقماً صحيحاً موجباً، وإلا undefined. */
export function receivedBidsCountOf(project: TenderProject): number | undefined {
  const n = project.receivedBidsCount;
  return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * لم ترد عطاءات: العدد المستلم صفر صراحةً، ولا مجهز إلا فارغاً لم يُمسّ أياً كان اسمه (المادة (20)/ثانياً).
 * الصفر قول اللجنة الصريح، فمجهز فارغ سمّته «لا توجد عروض» أو غيره لا يمنعه (أسامة 2026-12-15)؛ أما مجهز له مبالغ أو
 * مستبعد قبل التحليل أو عليه أي سجل فيعني أن عطاءً ورد (مراجعة Codex). العدد غير المُدخل لا يعني صفراً.
 * مستنتجة ولا تُخزَّن
 */
export const noBidsReceived = (project: TenderProject): boolean =>
  project.receivedBidsCount === 0 && project.bidders.every(b => isUntouchedBidder(project, b));

/**
 * عطاء واحد في الإعلان الأول (المادة (20)/ثانياً، قرار أسامة 2026-12-15): العدد المستلم واحد صراحةً ورقم الإعلان الأول، في كل أساليب
 * الدعوة عدا العرض الوحيد (المادة (6)/رابعاً/أ: الطبيعة الاحتكارية تبرّر العطاء الواحد). التوصية إعادة الإعلان، ولا يُكشف سعر العطاء
 * (ممارسة اللجان: قد تُعاد الطلبية فلا يُشجَّع كشف السعر بقية المنافسين على تقديم السعر نفسه)، فلا يُعرض له جدول ولا مبلغ ولا يُطبع.
 * أسلوب الدعوة غير المُدخَل يُعامل كغير احتكاري. ولا يشترط مجهزاً: لو سُجّل أكثر من مجهز فالعدد لا يطابق الواقع فلا تُفعَّل.
 * مستنتجة ولا تُخزَّن
 */
export const singleBidFirstAnnouncement = (project: TenderProject): boolean =>
  singleBidEligible(project) && project.analyseSingleBid !== true;

/**
 * شروط العطاء الواحد في الإعلان الأول من غير طلب اللجنة التحليل: الأصل أن لا يُكشف سعره ولا يُحلَّل، فإن طلبت اللجنة
 * إدخال السعر (analyseSingleBid، من بطاقة تبويب العطاءات) حُلِّل كأي عطاء. مستنتجة ولا تُخزَّن
 */
export const singleBidEligible = (project: TenderProject): boolean =>
  project.receivedBidsCount === 1 && project.announcementNo === 1 && project.invitationType !== 'singleSource'
  && project.bidders.filter(b => !isPlaceholderBidder(project, b)).length <= 1;

/** عند التحميل: analyseSingleBid لا يبقى إلا إن كان true تماماً (بلا تغيير updatedAt ولا قيد سجل) */
export const sanitizeAnalyseSingleBid = (project: TenderProject): TenderProject =>
  project.analyseSingleBid === undefined || (project.analyseSingleBid === true && singleBidEligible(project)) ? project : clearAnalyseSingleBid(project);

export const clearAnalyseSingleBid = (project: TenderProject): TenderProject => {
  const { analyseSingleBid: _drop, ...rest } = project;
  void _drop;
  return rest as TenderProject;
};

/** مناقصة بلا تحليل تجاري: لم ترد عطاءات، أو عطاء واحد في الإعلان الأول لا يُكشف سعره. التوصية في الحالتين إعادة الإعلان (المادة (20)/ثانياً) */
export const withoutAnalysis = (project: TenderProject): boolean => noBidsReceived(project) || singleBidFirstAnnouncement(project);

/** ترتيب إعادة الإعلان بحسب رقم الإعلان: « (للمرة الثانية)» بعد الأول، و« (للمرة الثالثة)» بعد الثاني؛ فارغ إن لم يُدخَل الرقم أو بلغ الثالث (لا إعلان بعده في السنة التقويمية) */
export const reannounceTimes = (project: Pick<TenderProject, 'announcementNo'>): string =>
  project.announcementNo === 1 ? ' (للمرة الثانية)' : project.announcementNo === 2 ? ' (للمرة الثالثة)' : '';

/** مجهزون مسجَّلون غير الحامل: يُعدّون في الدراسة والعدّاد، ولا يمنع تسجيلَ الصفر منهم إلا من له مبالغ أو سجل */
export const registeredBiddersCount = (project: TenderProject): number =>
  project.bidders.filter(b => !isPlaceholderBidder(project, b)).length;

/** مجهزون يمنعون تسجيل العدد المستلم صفراً في الإعدادات: كل من ليس فارغاً لم يُمسّ */
export const biddersBlockingNoBids = (project: TenderProject): number =>
  project.bidders.filter(b => !isUntouchedBidder(project, b)).length;

/** الإعلان الثالث فما بعد (ضوابط رقم (2) ثالثاً/5 إلى 7). يُحدَّد رقمه يدوياً فلا يُفترض حين يُترك فارغاً */
export const isThirdOrLaterAnnouncement = (project: Pick<TenderProject, 'announcementNo'>): boolean => {
  const n = project.announcementNo;
  return typeof n === 'number' && Number.isInteger(n) && n >= 3;
};

/**
 * أسلوب الدعوة يُعفي مقدمي العطاءات من التأمينات الأولية: المناقصة المحدودة، والمناقصة بمرحلتين (المرحلة الثانية)،
 * والدعوة المباشرة، والعرض الوحيد (المادة (27)/أولاً/هـ). المناقصة العامة وغير المحدد لا تُعفي.
 */
const BID_BOND_EXEMPT: ReadonlySet<string> = new Set<InvitationType>(['limited', 'twoStage', 'direct', 'singleSource']);
export const bidBondExempt = (project: Pick<TenderProject, 'invitationType'>): boolean =>
  !!project.invitationType && BID_BOND_EXEMPT.has(project.invitationType);

/** مجهزون استُبعدوا قبل التحليل التجاري: مستبعدون بقرار اللجنة بلا مبالغ (لا يُدخَل لهم عطاء) */
export const excludedBeforeAnalysisCount = (project: TenderProject): number =>
  project.bidders.filter(b => b.status === 'disqualified' && !hasBidAmounts(b)).length;

/** أجزاء البيانات المُدخلة بالترتيب، كل جزء نص مستقل. */
export function tenderDetailParts(project: TenderProject, { withCounts = true, withAnnouncement = true }: { withCounts?: boolean; withAnnouncement?: boolean } = {}): string[] {
  const parts: string[] = [];
  const announcement = announcementLabel(project.announcementNo);
  if (announcement && withAnnouncement) parts.push(announcement);
  const invitation = invitationTypeInfo(project.invitationType);
  if (invitation) parts.push(`أسلوب الدعوة: ${invitation.label}`);
  const beneficiary = project.beneficiaryEntity?.trim();
  if (beneficiary) parts.push(`الجهة المستفيدة: ${beneficiary}`);
  // عددٌ صار أقل من المحلَّلة (أُضيف مجهز بعد حفظه) لا يُطبع، والإعدادات تُظهر الخطأ عند فتحها
  const received = withCounts ? receivedBidsCountOf(project) : undefined;
  const analyzed = analyzedBidsCount(project);
  if (withCounts && noBidsReceived(project)) parts.push('عدد العطاءات المستلمة: (0)، لم ترد عطاءات');
  else if (withCounts && singleBidFirstAnnouncement(project)) parts.push('عدد العطاءات المستلمة: (1)، عطاء واحد في الإعلان الأول');
  else if (received && received >= analyzed) parts.push(`عدد العطاءات المستلمة: (${received})، المحلَّلة تجارياً منها: (${analyzed})`);
  return parts;
}

/**
 * ملصق أعداد العطاءات في الرأس: «العطاءات: 5 مستلمة · 4 محلَّلة تجارياً · 1 استُبعدت قبل التحليل»؛ null إن لم يوجد شيء.
 * كل عطاء في جدول التحليل يُحلَّل تجارياً والترسية على أفضلها، فلا «مؤهلة/غير مؤهلة» هنا (أسامة 2026-11-13). العطاء الذي
 * فيه نقص جوهري (كالتأمينات الأولية) تستلمه اللجنة فيُعدّ مستلماً، ولا يدخل جدول التحليل التجاري.
 * الأجزاء من البيانات: «استُبعدت قبل التحليل» من المجهزين المستبعدين بلا مبالغ، وما بقي من الفرق «لم يُسجَّل سببه».
 */
export function bidCountsLabel(project: TenderProject): string | null {
  const analyzed = analyzedBidsCount(project);
  const received = receivedBidsCountOf(project);
  const parts: string[] = [];
  if (noBidsReceived(project)) return 'العطاءات: لم ترد عطاءات';
  if (singleBidFirstAnnouncement(project)) return 'العطاءات: عطاء واحد في الإعلان الأول';
  if (received && received >= analyzed) parts.push(`${received} مستلمة`);
  if (analyzed > 0) parts.push(`${analyzed} محلَّلة تجارياً`);
  if (received && received > analyzed) {
    const excluded = Math.min(excludedBeforeAnalysisCount(project), received - analyzed);
    if (excluded > 0) parts.push(`${excluded} استُبعدت قبل التحليل`);
    // المجهز المسجَّل بلا مبالغ (غير المستبعد والحامل) سببه معروف: لم تُدخل أسعاره بعد
    const waiting = Math.min(
      project.bidders.filter(b => b.status !== 'disqualified' && !hasBidAmounts(b) && !isPlaceholderBidder(project, b)).length,
      received - analyzed - excluded);
    if (waiting > 0) parts.push(`${waiting} لم تُدخل أسعارها بعد`);
    if (received - analyzed - excluded - waiting > 0) parts.push(`${received - analyzed - excluded - waiting} لم يُسجَّل سببه`);
  }
  return parts.length ? `العطاءات: ${parts.join(' · ')}` : null;
}

/** عند التحميل: hiddenAsPrevious لا يبقى إلا إن كان true تماماً (بلا تغيير updatedAt ولا قيد سجل) */
export const sanitizeHiddenAsPrevious = <T extends { hiddenAsPrevious?: true }>(item: T): T => {
  if (item.hiddenAsPrevious === undefined || item.hiddenAsPrevious === true) return item;
  const { hiddenAsPrevious: _drop, ...rest } = item;
  void _drop;
  return rest as T;
};

/** عند التحميل: splitAllowed لا يبقى إلا إن كان true تماماً (بلا تغيير updatedAt ولا قيد سجل) */
export const sanitizeSplitAllowed = (project: TenderProject): TenderProject => {
  if (project.splitAllowed === undefined || project.splitAllowed === true) return project;
  const { splitAllowed: _drop, ...rest } = project;
  void _drop;
  return rest as TenderProject;
};
