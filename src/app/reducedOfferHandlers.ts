import { addAuditLog } from '../utils/storageService';
import { calculateBOQMetrics } from '../utils/calculations';
import { liveLogs, RECEIVE_REDUCED_ACTION } from '../utils/bidderAuditEngine';
import { formatSheetDate } from '../utils/orderStatus';
import { buildRecommendation, hasBidAmounts } from '../utils/recommendation';
import { clearedPrices, lostPreviousRows, priceSnapshot, reducedOfferError, restoredItems, type ReducedOfferLetter } from '../utils/reducedOffer';
import type { Bidder, PreviousOffer, TenderProject } from '../types/tender';

export const RESTORE_OFFER_ACTION = 'العودة إلى العرض السابق';

const chosen = (b: Bidder) => b.status === 'recommended' || b.status === 'awarded';

/** استلام عرض مخفّض بعد التفاوض والعودة إلى السابق: حفظ واحد وقيد واحد. تعيدان رسالة خطأ عربية أو null. */
export function createReducedOfferHandlers(project: TenderProject, saveProject: (p: TenderProject) => void) {
  const money = (v: number) => v.toLocaleString('en-US', { maximumFractionDigits: 2 });

  const handleReceiveReducedOffer = (bidderId: string, letter: ReducedOfferLetter): string | null => {
    const error = reducedOfferError(project, bidderId);
    if (error) return error;
    const bidder = project.bidders.find(b => b.id === bidderId)!;
    const letterNo = letter.letterNo?.trim() || undefined;
    const letterDate = letter.letterDate || undefined;
    if (letterDate && formatSheetDate(letterDate) === '') return 'اكتب تاريخاً صحيحاً';
    const justification = project.awardJustification?.bidderId === bidderId ? project.awardJustification.text : undefined;
    // أي اختيار قائم بُني على المبالغ السابقة، ولو لغير المستلم منه (الفائز السابق)
    const others = project.bidders.filter(b => b.id !== bidderId && chosen(b));
    const primary = buildRecommendation(project).primary?.id;
    const winner = others.find(b => b.id === primary) ?? others[0];
    const winnerText = winner && project.awardJustification?.bidderId === winner.id ? project.awardJustification.text : undefined;
    const previous: PreviousOffer = {
      total: bidder.totals.totalBidderAmount,
      ...(bidder.statedTotal !== undefined ? { statedTotal: bidder.statedTotal } : {}),
      status: bidder.status,
      ...(bidder.weightedOffer ? { weightedOffer: bidder.weightedOffer } : {}),
      ...(justification ? { awardJustification: justification } : {}),
      ...(winner ? { clearedChoice: { bidderId: winner.id, status: winner.status as 'recommended' | 'awarded', ...(winnerText ? { awardJustification: winnerText } : {}) } } : {}),
      prices: priceSnapshot(bidder.items),
      ...(letterNo ? { letterNo } : {}), ...(letterDate ? { letterDate } : {}),
      recordedAt: new Date().toISOString()
    };
    const recalc = calculateBOQMetrics(bidder.items.map(clearedPrices), project.deviationThreshold);
    const { statedTotal: _stated, weightedOffer: _offer, ...rest } = bidder;
    void _stated; void _offer;
    const next: Bidder = {
      ...rest,
      items: recalc.items,
      totals: recalc.totals,
      // الاختيار بُني على المبلغ السابق فيُعاد
      status: chosen(bidder) ? 'pending' : bidder.status,
      previousOffers: [...(bidder.previousOffers ?? []), previous]
    };
    const updated: TenderProject = {
      ...project,
      bidders: project.bidders.map(b => b.id === bidderId ? next : chosen(b) ? { ...b, status: 'pending' } : b),
      activeBidderId: bidderId,
      updatedAt: new Date().toISOString()
    };
    if (justification || winnerText) delete updated.awardJustification;
    saveProject(addAuditLog(
      updated,
      RECEIVE_REDUCED_ACTION,
      `(${bidder.name}): الجولة ${next.previousOffers!.length}، حُفظ العرض السابق بمبلغ ${money(previous.total)} وصُفّرت خانات السعر لإدخال المخفّض`
        + (winner ? `، وأُلغي اختيار (${winner.name}) للترسية` : '')
        + (letterNo ? `، كتاب ${letterNo}` : '') + (letterDate ? ` بتاريخ ${formatSheetDate(letterDate)}` : ''),
      { bidderId, oldValue: previous.total, newValue: null }
    ));
    return null;
  };

  const handleRestorePreviousOffer = (bidderId: string): string | null => {
    const bidder = project.bidders.find(b => b.id === bidderId);
    const previous = bidder?.previousOffers?.at(-1);
    if (!bidder || !previous) return 'لا عرض سابق لهذا المجهز';
    // استُبدل الجدول كله بعد الاستلام: لا تُطابق فقرة، فتبقى اللقطة ولا تُفقد
    if (previous.prices.length > 0 && lostPreviousRows(bidder).matched === 0) {
      return 'تغيّر جدول الفقرات كله بعد استلام العرض المخفّض، فلا تُطابق أسعار العرض السابق بفقراته';
    }
    const recalc = calculateBOQMetrics(restoredItems(bidder.items, previous.prices), project.deviationThreshold);
    // لا مختاران: إن اختير غيره بعد الاستلام، أو استلم مجهز آخر عرضاً مخفّضاً بعده (تغيّرت المقارنة)، يبقى «قيد التدقيق»
    const laterReceive = project.bidders.some(b => b.id !== bidderId && (b.previousOffers?.at(-1)?.recordedAt ?? '') > previous.recordedAt);
    const otherChosen = project.bidders.some(b => b.id !== bidderId && chosen(b));
    const status = (otherChosen || laterReceive) && (previous.status === 'recommended' || previous.status === 'awarded') ? 'pending' : previous.status;
    const { statedTotal: _stated, weightedOffer: _offer, previousOffers, ...rest } = bidder;
    void _stated; void _offer;
    const older = previousOffers!.slice(0, -1);
    const restored: Bidder = {
      ...rest,
      items: recalc.items,
      totals: recalc.totals,
      status,
      ...(previous.statedTotal !== undefined ? { statedTotal: previous.statedTotal } : {}),
      ...(previous.weightedOffer ? { weightedOffer: previous.weightedOffer } : {}),
      ...(older.length ? { previousOffers: older } : {})
    };
    // اختيار المجهز الآخر الذي ألغاه الاستلام يعود إن لم يُختر غيره، وما دام لم يستلم أي مجهز آخر عرضاً مخفّضاً بعده
    // (تغيّرت المقارنة، فتختار اللجنة من جديد)
    const cleared = previous.clearedChoice;
    const winner = cleared && !otherChosen && !chosen(restored) && !laterReceive
      ? project.bidders.find(b => b.id === cleared.bidderId && b.id !== bidderId && hasBidAmounts(b) && b.status !== 'disqualified')
      : undefined;
    const updated: TenderProject = {
      ...project,
      bidders: project.bidders.map(b => b.id === bidderId ? restored : b.id === winner?.id ? { ...b, status: cleared!.status } : b),
      updatedAt: new Date().toISOString()
    };
    if (winner && cleared!.awardJustification) {
      updated.awardJustification = { bidderId: winner.id, text: cleared!.awardJustification };
    }
    if (previous.awardJustification && status === 'recommended') {
      updated.awardJustification = { bidderId, text: previous.awardJustification };
    } else if (updated.awardJustification?.bidderId === bidderId) {
      delete updated.awardJustification;
    }
    // قيود الجولة الملغاة الخاصة بالمجهز (ومنها الاستلام) لا تعود سارية، فتسري قيود الجولة السابقة
    const logs = project.auditLogs ?? [];
    const receive = liveLogs(logs).find(l => l.action === RECEIVE_REDUCED_ACTION && l.bidderId === bidderId);
    const undone = receive ? logs.slice(0, logs.indexOf(receive) + 1).filter(l => l.bidderId === bidderId).map(l => l.id) : [];
    // فقرة حُذفت بعد الاستلام تجعل المستعاد غير المحفوظ، فيُذكران معاً
    const total = recalc.totals.totalBidderAmount;
    const differs = Math.abs(total - previous.total) >= 0.005;
    saveProject(addAuditLog(
      updated,
      RESTORE_OFFER_ACTION,
      `(${bidder.name}): أُلغيت الجولة ${previousOffers!.length} وأُعيد العرض السابق بمبلغ ${money(total)}`
        + (differs ? ` (مبلغه المحفوظ ${money(previous.total)})` : '')
        + (winner ? `، وأُعيد اختيار (${winner.name}) للترسية` : ''),
      { bidderId, oldValue: bidder.totals.totalBidderAmount, newValue: differs ? `${money(total)} (المحفوظ ${money(previous.total)})` : total, undoneLogIds: undone }
    ));
    return null;
  };

  return { handleReceiveReducedOffer, handleRestorePreviousOffer };
}
