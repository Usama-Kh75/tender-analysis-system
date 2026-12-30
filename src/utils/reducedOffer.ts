import type { Bidder, BOQItem, PreviousOffer, TenderProject } from '../types/tender';
import { withoutBidderPrices } from '../app/itemFields';
import { buildRecommendation, hasBidAmounts } from './recommendation';
import { formatSheetDate } from './orderStatus';
import { formatCurrency } from './calculations';

/**
 * العرض المخفّض بعد التفاوض (المادة (16)/ثانياً/ي): يقدّمه المجهز نفسه وتدقّقه اللجنة كأنه أول تقديم. تُحفظ أسعار
 * العرض السابق وتُصفَّر خانات السعر ليُدخل الجديد بالطرق المعتادة؛ لا تُعدّ اللجنة جدولاً ولا توزّع تخفيضاً.
 */

/** حقول السعر والتدقيق الخاصة بالمجهز: ما يصفّره withoutBidderPrices مع رقم الصفحة */
export const PRICE_FIELDS = [...Object.keys(withoutBidderPrices({} as BOQItem)), 'pageNo'] as (keyof BOQItem)[];

export type ReducedOfferLetter = Pick<PreviousOffer, 'letterNo' | 'letterDate'>;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** من يصح استلام عرض مخفّض منه: ذوو المبالغ غير المستبعدين بقرار اللجنة */
export const reducedOfferTargets = (project: TenderProject): Bidder[] =>
  project.bidders.filter(b => hasBidAmounts(b) && b.status !== 'disqualified');

/** صاحب التوصية: الفائز باختيار اللجنة أو صاحب الإحالة؛ وبغيره لا تظهر البطاقة */
export function reducedOfferDefault(project: TenderProject): Bidder | undefined {
  const rec = buildRecommendation(project);
  const concerned = (rec.kind === 'award' && rec.chosenByCommittee) || rec.kind === 'referral';
  return concerned ? reducedOfferTargets(project).find(b => b.id === rec.primary?.id) : undefined;
}

/** الأخطاء المعلّقة في العرض السابق لا تمنع */
export function reducedOfferError(project: TenderProject, bidderId: string): string | null {
  const bidder = project.bidders.find(b => b.id === bidderId);
  if (!bidder) return 'المجهز غير موجود';
  if (!hasBidAmounts(bidder)) return 'لا مبالغ في هذا العطاء بعد';
  if (bidder.status === 'disqualified') return 'العطاء مستبعد بقرار اللجنة';
  return null;
}

/** لقطة أسعار العرض قبل تصفيرها: الحقول ذات القيمة وحدها */
export function priceSnapshot(items: BOQItem[]): PreviousOffer['prices'] {
  return items.map(item => {
    const row: Record<string, unknown> = { id: item.id };
    for (const f of PRICE_FIELDS) if (item[f] !== undefined) row[f] = item[f];
    return row as PreviousOffer['prices'][number];
  });
}

/** خانات سعر المجهز فارغة (مع رقم الصفحة) */
export const clearedPrices = (item: BOQItem): Partial<BOQItem> => ({ ...withoutBidderPrices(item), pageNo: undefined });

/** أسعار اللقطة على فقرات الجدول الحالي مطابَقةً بالمعرّف؛ فقرة أُضيفت بعدها تبقى بلا سعر */
export function restoredItems(items: BOQItem[], prices: PreviousOffer['prices']): Partial<BOQItem>[] {
  const byId = new Map(prices.map(p => [p.id, p as Record<string, unknown>]));
  return items.map(item => {
    const saved = byId.get(item.id);
    if (!saved) return clearedPrices(item);
    const row: Record<string, unknown> = { ...item };
    for (const f of PRICE_FIELDS) row[f] = saved[f];
    return row as Partial<BOQItem>;
  });
}

/** عدد الفقرات المسعّرة في العرض السابق التي لم تعد في الجدول، فلا تعود أسعارها */
export function lostPreviousRows(bidder: Bidder): { lost: number; matched: number } {
  const last = bidder.previousOffers?.at(-1);
  const ids = new Set(bidder.items.map(i => i.id));
  const rows = last?.prices ?? [];
  return {
    lost: rows.filter(p => !ids.has(p.id) && (p.bidderTotal ?? 0) > 0).length,
    matched: rows.filter(p => ids.has(p.id)).length
  };
}

export interface ReducedOfferSummary {
  round: number;
  previousTotal: number;
  currentTotal: number | null;       // null: لم يُدخل العرض المخفّض بعد
  reduction: number;
  reductionPercent: number;
  notReduced: boolean;
  raised: (number | string)[];       // أرقام الفقرات التي ارتفع مفردها عن العرض السابق
}

export function reducedOfferSummary(bidder: Bidder): ReducedOfferSummary | null {
  const last = bidder.previousOffers?.at(-1);
  if (!last) return null;
  const round = bidder.previousOffers!.length;
  const previousTotal = last.total;
  if (!hasBidAmounts(bidder)) {
    return { round, previousTotal, currentTotal: null, reduction: 0, reductionPercent: 0, notReduced: false, raised: [] };
  }
  const currentTotal = bidder.totals.totalBidderAmount;
  const reduction = round2(previousTotal - currentTotal);
  const before = new Map(last.prices.map(p => [p.id, p.bidderUnitPrice ?? 0]));
  const raised = bidder.items
    .filter(i => {
      const old = before.get(i.id) ?? 0;
      return old > 0 && i.bidderUnitPrice > 0 && i.bidderUnitPrice - old > 0.005;
    })
    .map(i => i.itemNo);
  return {
    round, previousTotal, currentTotal, reduction,
    reductionPercent: previousTotal > 0 ? (reduction / previousTotal) * 100 : 0,
    notReduced: reduction < 0.005,
    raised
  };
}

/** جملة المحضر تحت جدول «أولاً»، لعطاء ذي مبالغ له عرض سابق؛ ما لم يُدخل من الكتاب لا يُذكر */
export function reducedOfferReportLine(project: TenderProject, bidder: Bidder): string | null {
  const last = bidder.previousOffers?.at(-1);
  if (!last || !hasBidAmounts(bidder)) return null;
  const money = (v: number) => formatCurrency(v, project.currency);
  const date = formatSheetDate(last.letterDate);
  const letter = last.letterNo || date
    ? `، بموجب الكتاب${last.letterNo ? ` (${last.letterNo})` : ''}${date ? ` بتاريخ (${date})` : ''}` : '';
  const offered = money(bidder.totals.totalBidderAmount);
  // ما لم ينخفض لا يُسمّى «مخفّضاً»
  const change = reducedOfferSummary(bidder)?.notReduced
    ? `عرضاً بمبلغ (${offered})، ولم ينخفض عن مبلغ عرضه السابق (${money(last.total)})`
    : `عرضاً مخفّضاً بمبلغ (${offered}) بدلاً من مبلغ عرضه السابق (${money(last.total)})`;
  return `قدّم (${bidder.name}) بعد التفاوض ${change}${letter}، ودقّقته لجنة التحليل (المادة (16)/ثانياً/ي).`;
}

const STATUSES: Bidder['status'][] = ['pending', 'qualified', 'disqualified', 'recommended', 'awarded'];
const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim()) ? v.trim() : undefined;

function cleanPreviousOffer(raw: unknown): PreviousOffer | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const o = raw as PreviousOffer;
  if (typeof o.total !== 'number' || !Number.isFinite(o.total) || !(o.total >= 0) || !STATUSES.includes(o.status) || !Array.isArray(o.prices)) return undefined;
  const prices = o.prices
    .filter(p => p && typeof p === 'object' && typeof p.id === 'string')
    .map(p => Object.fromEntries(Object.entries(p).filter(([k]) => k === 'id' || PRICE_FIELDS.includes(k as keyof BOQItem))) as PreviousOffer['prices'][number]);
  const statedTotal = typeof o.statedTotal === 'number' && o.statedTotal > 0 ? o.statedTotal : undefined;
  const letterNo = text(o.letterNo);
  const letterDate = formatSheetDate(o.letterDate) !== '' ? o.letterDate : undefined;
  const awardJustification = text(o.awardJustification);
  const c = o.clearedChoice as PreviousOffer['clearedChoice'] | undefined;
  const clearedText = text(c?.awardJustification);
  const clearedChoice = c && typeof c.bidderId === 'string' && c.bidderId && (c.status === 'recommended' || c.status === 'awarded')
    ? { bidderId: c.bidderId, status: c.status, ...(clearedText ? { awardJustification: clearedText } : {}) }
    : undefined;
  return {
    total: o.total, status: o.status, prices,
    ...(clearedChoice ? { clearedChoice } : {}),
    ...(statedTotal ? { statedTotal } : {}),
    ...(o.weightedOffer && typeof o.weightedOffer === 'object' ? { weightedOffer: o.weightedOffer } : {}),
    ...(awardJustification ? { awardJustification } : {}),
    ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}),
    recordedAt: typeof o.recordedAt === 'string' ? o.recordedAt : ''
  };
}

/** تنظيف عند التحميل: يُسقط الفاسد، بلا تغيير updatedAt ولا قيد */
export function sanitizePreviousOffers(project: TenderProject): TenderProject {
  if (!Array.isArray(project.bidders)) return project;
  const cleanList = (raw: unknown) => (Array.isArray(raw) ? raw : []).map(cleanPreviousOffer).filter((o): o is PreviousOffer => !!o);
  // المقارنة بمفاتيح مرتّبة: ترتيب الحقول وحده لا يعدّ فساداً
  const stable = (v: unknown) => JSON.stringify(v, (_k, x) => x && typeof x === 'object' && !Array.isArray(x)
    ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x);
  const bad = (b: Bidder) => b.previousOffers !== undefined
    && (cleanList(b.previousOffers).length === 0 || stable(cleanList(b.previousOffers)) !== stable(b.previousOffers));
  if (!project.bidders.some(b => b && bad(b))) return project;
  return {
    ...project,
    bidders: project.bidders.map(b => {
      if (!b || !bad(b)) return b;
      const { previousOffers, ...rest } = b;
      const clean = cleanList(previousOffers);
      return clean.length ? { ...rest, previousOffers: clean } : rest;
    })
  };
}
