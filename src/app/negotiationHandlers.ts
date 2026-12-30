import { addAuditLog } from '../utils/storageService';
import { NEGOTIATION_BASIS_LABELS, negotiationBasisKey, negotiationError } from '../utils/negotiatedPrices';
import { formatSheetDate } from '../utils/orderStatus';
import type { Bidder, Negotiation, TenderProject } from '../types/tender';

/** تسجيل نتيجة تفاوض لجنة المراجعة وحذفها (تسجيل فقط، لا تمس حساباً ولا ترتيباً). تعيد رسالة خطأ عربية أو null. */
export function createNegotiationHandlers(project: TenderProject, saveProject: (p: TenderProject) => void) {
  const withBidder = (bidderId: string, update: (b: Bidder) => Bidder): TenderProject => ({
    ...project,
    bidders: project.bidders.map(b => b.id === bidderId ? update(b) : b),
    updatedAt: new Date().toISOString()
  });
  const money = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

  /** الأحدث يحل محل السابق، والسابق يبقى في سجل التدقيق؛ بلا تغيير لا يُكتب شيء */
  const handleSaveNegotiation = (bidderId: string, input: Omit<Negotiation, 'fromAmount' | 'basisKey' | 'recordedAt'>): string | null => {
    const bidder = project.bidders.find(b => b.id === bidderId);
    if (!bidder) return 'المجهز غير موجود';
    const amount = Math.round(input.amount * 100) / 100;
    const error = negotiationError(project, bidder, amount);
    if (error) return error;
    const letterNo = input.letterNo?.trim() || undefined;
    const letterDate = input.letterDate || undefined;
    if (letterDate && formatSheetDate(letterDate) === '') return 'اكتب تاريخاً صحيحاً';
    const old = bidder.negotiation;
    const fromAmount = bidder.totals.totalBidderAmount;
    const basisKey = negotiationBasisKey(bidder, input.basis);
    if (old && old.basisKey === basisKey && old.amount === amount && old.basis === input.basis && old.fromAmount === fromAmount
      && old.letterNo === letterNo && old.letterDate === letterDate) return null;
    const negotiation: Negotiation = {
      amount, basis: input.basis, fromAmount,
      ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}),
      basisKey,
      recordedAt: new Date().toISOString()
    };
    saveProject(addAuditLog(
      withBidder(bidderId, b => ({ ...b, negotiation })),
      'تسجيل تخفيض التفاوض',
      `(${bidder.name}): من ${money(fromAmount)} إلى ${money(amount)}، الأساس: ${NEGOTIATION_BASIS_LABELS[input.basis]}`
        + (letterNo ? `، كتاب ${letterNo}` : '') + (letterDate ? ` بتاريخ ${formatSheetDate(letterDate)}` : ''),
      { bidderId, oldValue: old?.amount ?? null, newValue: amount }
    ));
    return null;
  };

  const handleDeleteNegotiation = (bidderId: string): string | null => {
    const bidder = project.bidders.find(b => b.id === bidderId);
    const old = bidder?.negotiation;
    if (!bidder || !old) return null;
    saveProject(addAuditLog(
      withBidder(bidderId, b => {
        const { negotiation: _drop, ...rest } = b;
        void _drop;
        return rest;
      }),
      'حذف تخفيض التفاوض',
      `(${bidder.name}): حُذف تسجيل المبلغ المخفّض ${money(old.amount)}`,
      { bidderId, oldValue: old.amount, newValue: null }
    ));
    return null;
  };

  return { handleSaveNegotiation, handleDeleteNegotiation };
}
