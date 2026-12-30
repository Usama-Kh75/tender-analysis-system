import type { Bidder, BOQItem, Negotiation, NegotiationBasis, TenderProject } from '../types/tender';
import { buildRecommendation, exclusionThresholdOf, hasBidAmounts } from './recommendation';
import { assessBalance, correctedBalanceRows } from './weightedOffer';
import { settleWeightedPrices } from './weightedRounding';
import { bidderAuditState } from './tenderPath';
import { formatSheetDate } from './orderStatus';

/**
 * الجدول بعد تفاوض لجنة المراجعة: السعر الجديد = السعر المعتمد حالياً × (المبلغ المخفّض ÷ مجموع الأساس)، ثم تسوية
 * التقريب حتى يساوي المجموع المبلغ المخفّض. التعليمات لا تنص على طريقة توزيع تخفيض التفاوض على الفقرات، فالنسبة
 * الواحدة قياس على ضوابط رقم (4) سادساً/5. لا يمس الترتيب ولا التوصية ولا المحضر.
 */
export const NEGOTIATION_BASIS_LABELS: Record<NegotiationBasis, string> = {
  weighted: 'الجدول الموزون',
  own: 'أسعار العطاء بعد التصحيح'
};

const round2 = (v: number) => Math.round(v * 100) / 100;
const round6 = (v: number) => Math.round(v * 1e6) / 1e6;
const hasLiveOffer = (b: Bidder) => !!b.weightedOffer && b.weightedOffer.status !== 'paused';

/** صاحب التوصية الذي يُسجَّل له التفاوض: الفائز باختيار اللجنة، أو صاحب الإحالة للتفاوض */
export function negotiationTarget(project: TenderProject): Bidder | undefined {
  const rec = buildRecommendation(project);
  const concerned = (rec.kind === 'award' && rec.chosenByCommittee) || rec.kind === 'referral';
  return concerned && rec.primary && hasBidAmounts(rec.primary) ? rec.primary : undefined;
}

export function suggestedBasis(project: TenderProject, bidder: Bidder, amount: number): NegotiationBasis {
  if (hasLiveOffer(bidder)) return 'weighted';
  const threshold = exclusionThresholdOf(project);
  const rows = correctedBalanceRows(bidder.items);
  let verdict = assessBalance(rows, project.deviationThreshold, threshold).verdict;
  // المستبعد بمبلغه الكلي (تفاوض 13/ثالثاً/ب): يُعاد الاختبار على أسعاره بعد خفضها
  const total = bidder.totals.totalBidderAmount;
  if (verdict === 'excluded' && amount > 0 && total > 0) {
    const scaled = rows.map(r => ({ ...r, amount: r.amount * (amount / total) }));
    verdict = assessBalance(scaled, project.deviationThreshold, threshold).verdict;
  }
  return verdict === 'weighting-required' ? 'weighted' : 'own';
}

export interface NegotiatedRow {
  item: BOQItem;
  /** فقرة بلا سعر في الأساس: شرطة بدل المفرد والمبلغ */
  dash: boolean;
  before: number;
  unit: number;
  total: number;
}

function basisRows(bidder: Bidder, basis: NegotiationBasis): { total: number; before: number }[] {
  const offer = basis === 'weighted' && hasLiveOffer(bidder);
  const perUnit = (total: number, quantity: number) => quantity > 0 ? total / quantity : total;
  return bidder.items.map(item => {
    if (offer) {
      const total = item.offerTotal ?? item.bidderTotal;
      return { total, before: item.offerUnitPrice ?? perUnit(total, item.quantity) };
    }
    if (basis === 'weighted') return { total: item.estimatedTotal, before: item.weightedUnitPrice };
    return { total: item.bidderTotal, before: perUnit(item.bidderTotal, item.quantity) };
  });
}

/** بصمة FNV-1a لكميات الأساس ومبالغه: جدول وُقّع لا يتغير توزيعه بصمت (إيقاف عرض موزون، أو تعديل التخمينية) */
export function negotiationBasisKey(bidder: Bidder, basis: NegotiationBasis): string {
  const text = basisRows(bidder, basis)
    .map((b, k) => `${round6(bidder.items[k].quantity)}:${round6(b.total)}:${round6(b.before)}`).join('|');
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h.toString(16).padStart(8, '0');
}

export function negotiatedRows(bidder: Bidder, amount: number, basis: NegotiationBasis):
  { rows: NegotiatedRow[]; sum: number; residual: number } {
  const base = basisRows(bidder, basis);
  const baseSum = base.reduce((s, b) => s + (b.total > 0 ? b.total : 0), 0);
  const settled = settleWeightedPrices(
    bidder.items.map((item, k) => ({ quantity: item.quantity, estimatedTotal: base[k].total })),
    baseSum > 0 ? amount / baseSum : 0,
    amount
  );
  return {
    rows: bidder.items.map((item, k) => ({
      item,
      dash: !(base[k].total > 0),
      before: base[k].before,
      unit: settled.rows[k].unitPrice,
      total: settled.rows[k].amount
    })),
    sum: settled.total,
    // بلا أساس موزَّع لا يُحسب residual في التسوية، فيظهر المبلغ كله فرقاً صراحة
    residual: round2(amount - settled.total)
  };
}

export interface NegotiationFigures {
  reduction: number;
  reductionPercent: number;
  newDeviation: number;
  stillExcluded: boolean;
  /** صار المبلغ أقل من الكلفة التخمينية بأكثر من حد الاستبعاد (ضوابط رقم (4) سادساً/5) */
  belowLimit: boolean;
}

/** أرقام مبلغ مخفَّض قياساً إلى مبلغ العطاء الحالي والكلفة التخمينية */
export function negotiationFigures(project: TenderProject, bidder: Bidder, amount: number): NegotiationFigures {
  const total = bidder.totals.totalBidderAmount;
  const estimate = bidder.totals.totalEstimatedAmount;
  const reduction = round2(total - amount);
  const newDeviation = estimate > 0 ? round6(((amount - estimate) / estimate) * 100) : 0;
  return {
    reduction,
    reductionPercent: total > 0 ? round6((reduction / total) * 100) : 0,
    newDeviation,
    stillExcluded: newDeviation > exclusionThresholdOf(project),
    belowLimit: newDeviation < -exclusionThresholdOf(project)
  };
}

export function negotiationSummary(project: TenderProject, bidder: Bidder): (NegotiationFigures & { stale: boolean }) | null {
  const record = bidder.negotiation;
  if (!record) return null;
  return {
    ...negotiationFigures(project, bidder, record.amount),
    stale: Math.abs(record.fromAmount - bidder.totals.totalBidderAmount) >= 0.005
      || (record.basisKey !== undefined && record.basisKey !== negotiationBasisKey(bidder, record.basis))
  };
}

export function negotiationError(project: TenderProject, bidder: Bidder, amount: number): string | null {
  if (!hasBidAmounts(bidder)) return 'لا مبالغ في هذا العطاء بعد';
  const state = bidderAuditState(project.bidders.find(b => b.id === bidder.id) ?? bidder);
  if (state.kind === 'pending') return `في العطاء أخطاء تنتظر قرار اللجنة (${state.count})، تُحسم قبل تسجيل التخفيض`;
  if (!(amount > 0) || !Number.isFinite(amount)) return 'أدخل مبلغاً موجباً';
  if (amount > bidder.totals.totalBidderAmount - 0.005) return 'المبلغ بعد التخفيض يجب أن يقل عن مبلغ العطاء';
  return null;
}

const positive = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0;

function cleanNegotiation(v: unknown): Negotiation | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const n = v as Negotiation;
  if (!positive(n.amount) || !positive(n.fromAmount) || n.amount >= n.fromAmount || !(n.basis === 'own' || n.basis === 'weighted')) return undefined;
  const letterNo = typeof n.letterNo === 'string' && n.letterNo.trim() ? n.letterNo.trim() : undefined;
  const letterDate = formatSheetDate(n.letterDate) !== '' ? n.letterDate : undefined;
  const recordedAt = typeof n.recordedAt === 'string' ? n.recordedAt : '';
  if (letterNo === n.letterNo && letterDate === n.letterDate && recordedAt === n.recordedAt
    && (n.basisKey === undefined || typeof n.basisKey === 'string')) return n;
  return {
    amount: n.amount, basis: n.basis, fromAmount: n.fromAmount,
    ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}),
    ...(typeof n.basisKey === 'string' ? { basisKey: n.basisKey } : {}), recordedAt
  };
}

/** تنظيف عند التحميل: تسجيل فاسد يُهمَل، بلا تغيير updatedAt ولا قيد */
export function sanitizeNegotiation(project: TenderProject): TenderProject {
  if (!Array.isArray(project.bidders)) return project;
  const bad = (b: Bidder) => b.negotiation !== undefined && cleanNegotiation(b.negotiation) !== b.negotiation;
  if (!project.bidders.some(bad)) return project;
  return {
    ...project,
    bidders: project.bidders.map(b => {
      if (!bad(b)) return b;
      const { negotiation, ...rest } = b;
      const clean = cleanNegotiation(negotiation);
      return clean ? { ...rest, negotiation: clean } : rest;
    })
  };
}
