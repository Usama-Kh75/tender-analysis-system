// الجدول الموزون بعد تفاوض لجنة المراجعة (المواصفة 2026-12-30)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx-js-style';
import { calculateBOQMetrics } from '../src/utils/calculations';
import {
  negotiatedRows, negotiationError, negotiationFigures, negotiationBasisKey, negotiationSummary, negotiationTarget, sanitizeNegotiation, suggestedBasis
} from '../src/utils/negotiatedPrices';
import { createNegotiationHandlers } from '../src/app/negotiationHandlers';
import { createEditContext } from '../src/app/editContext';
import { createItemHandlers } from '../src/app/itemHandlers';
import { buildNegotiatedWorkbook, NEGOTIATED_SHEET } from '../src/utils/bidderAuditExcel';
import { xlsxBytes } from '../src/utils/xlsxPrint';
import type { Bidder, TenderProject } from '../src/types/tender';

const item = (itemNo: number, quantity: number, est: number, bid: number) => ({
  id: `r${itemNo}`, itemNo, description: `فقرة ${itemNo}أ`, quantity, estimatedTotal: est, bidderTotal: bid,
  enteredBidderTotal: bid, enteredUnitPrice: quantity > 0 ? bid / quantity : 0
});
const mk = (rows: [number, number, number][], extra: Partial<Bidder> = {}): Bidder => {
  const { items, totals } = calculateBOQMetrics(rows.map(([q, e, b], k) => item(k + 1, q, e, b)), 20);
  return { id: 'a', name: 'الشركة', submissionDate: '2026-12-30', items, totals, status: 'pending', ...extra };
};
const proj = (b: Bidder): TenderProject => ({
  id: 'p', title: 'طلبية', referenceNumber: '29 / 26 / 9005', deviationThreshold: 20, currency: 'IQD',
  bidders: [b], activeBidderId: b.id, auditLogs: [], updatedAt: '2026-01-01T00:00:00.000Z'
} as unknown as TenderProject);

// كميات كبيرة متقاربة وكسرية، وفقرة غير مسعّرة
const big: [number, number, number][] = [[1650, 990000, 1155000], [1651, 1000000, 1200000], [0.5, 75000, 90000], [4800, 1128000, 1344000], [10, 50000, 0]];

test('المجموع يساوي المبلغ المخفّض تماماً للأساسين، وغير المسعّرة في أسعار العطاء شرطة', () => {
  const b = mk(big);
  const target = 3500123;
  for (const basis of ['own', 'weighted'] as const) {
    const t = negotiatedRows(b, target, basis);
    assert.equal(t.residual, 0, basis);
    assert.equal(t.sum, target, basis);
    assert.equal(Math.round(t.rows.reduce((s, r) => s + r.total, 0) * 100) / 100, target, basis);
  }
  assert.equal(negotiatedRows(b, target, 'own').rows[4].dash, true);
  assert.equal(negotiatedRows(b, target, 'own').rows[4].total, 0);
  // الجدول الموزون بالمعادلة يسعّر كل فقرة لها كلفة تخمينية كورقة «الجدول الموزون»
  assert.equal(negotiatedRows(b, target, 'weighted').rows[4].dash, false);
});

test('أساس الموزون يتبع العرض الفعّال، والموقوف يرجع إلى الكلفة التخمينية', () => {
  const offered = (status: 'active' | 'paused') => {
    const b = mk([[2, 1000, 1200], [1, 500, 400]], { weightedOffer: { status, origin: 'corrected', startedAt: '', bidTotal: 1600 } });
    b.items[0] = { ...b.items[0], offerTotal: 1000, offerUnitPrice: 500 };
    b.items[1] = { ...b.items[1], offerTotal: 600, offerUnitPrice: 600 };
    return b;
  };
  const live = negotiatedRows(offered('active'), 800, 'weighted');
  assert.deepEqual(live.rows.map(r => [r.before, r.total]), [[500, 500], [600, 300]]);
  const paused = negotiatedRows(offered('paused'), 800, 'weighted');
  assert.ok(Math.abs(paused.rows[0].total - 800 * 1000 / 1500) < 0.05);
  assert.equal(paused.sum, 800);
});

test('اقتراح الأساس: يقبل كما هو، ويلزم التوزين، والمستبعد بعد الخفض، والعرض الفعّال والموقوف', () => {
  const ok = mk([[1, 1000, 1050], [1, 1000, 1050]]);
  assert.equal(suggestedBasis(proj(ok), ok, 2000), 'own');
  const unbalanced = mk([[1, 1000, 1500], [1, 1000, 700]]);
  assert.equal(suggestedBasis(proj(unbalanced), unbalanced, 2100), 'weighted');
  // مستبعد (+40%)، وبعد الخفض إلى 2200 تبقى فقرة فوق الحد
  const excluded = mk([[1, 1000, 1900], [1, 1000, 900]]);
  assert.equal(suggestedBasis(proj(excluded), excluded, 2200), 'weighted');
  // مستبعد بانتظام: الخفض يعيد كل الفقرات ضمن الحد
  const even = mk([[1, 1000, 1300], [1, 1000, 1300]]);
  assert.equal(suggestedBasis(proj(even), even, 2200), 'own');
  const active = mk([[1, 1000, 1050]], { weightedOffer: { status: 'adopted', origin: 'corrected', startedAt: '', bidTotal: 1050 } });
  assert.equal(suggestedBasis(proj(active), active, 1000), 'weighted');
  const paused = mk([[1, 1000, 1050]], { weightedOffer: { status: 'paused', origin: 'corrected', startedAt: '', bidTotal: 1050 } });
  assert.equal(suggestedBasis(proj(paused), paused, 1000), 'own');
});

test('صاحب التوصية: الفائز المختار أو الإحالة، ولا غيرهما', () => {
  assert.equal(negotiationTarget(proj(mk([[1, 1000, 1050]]))), undefined);
  assert.equal(negotiationTarget(proj(mk([[1, 1000, 1050]], { status: 'recommended' })))?.id, 'a');
  assert.equal(negotiationTarget(proj(mk([[1, 1000, 1500]])))?.id, 'a');
  assert.equal(negotiationTarget(proj(mk([[1, 1000, 500]]))), undefined);
});

test('الرفض: غير الموجب، وما لا يقل عن مبلغ العطاء، والأخطاء المعلّقة', () => {
  const b = mk([[1, 1000, 1050]]);
  assert.ok(negotiationError(proj(b), b, 0));
  assert.ok(negotiationError(proj(b), b, -5));
  assert.ok(negotiationError(proj(b), b, 1050));
  assert.ok(negotiationError(proj(b), b, 2000));
  assert.equal(negotiationError(proj(b), b, 1000), null);
  const bad = { ...b, items: [{ ...b.items[0], hasMathError: true }] };
  assert.match(negotiationError(proj(bad), bad, 1000)!, /قرار اللجنة/);
});

const record = { amount: 1400, basis: 'own' as const, fromAmount: 1500, recordedAt: '2026-12-30T00:00:00.000Z' };

test('الملخص: التخفيض والانحراف الجديد وتغيّر مبلغ العطاء وبقاء التجاوز', () => {
  const b = mk([[1, 1000, 1500]], { negotiation: record });
  const s = negotiationSummary(proj(b), b)!;
  assert.equal(s.reduction, 100);
  assert.equal(s.reductionPercent, 6.666667);
  assert.equal(s.newDeviation, 40);
  assert.equal(s.stillExcluded, true);
  assert.equal(s.belowLimit, false);
  assert.equal(s.stale, false);
  const changed = mk([[1, 1000, 1600]], { negotiation: record });
  assert.equal(negotiationSummary(proj(changed), changed)!.stale, true);
});

test('التنظيف عند التحميل: الفاسد يُهمَل بلا updatedAt ولا قيد، والسليم يبقى بمرجعه', () => {
  const good = proj(mk([[1, 1000, 1500]], { negotiation: record }));
  assert.equal(sanitizeNegotiation(good), good);
  const bad = proj(mk([[1, 1000, 1500]], { negotiation: { ...record, amount: -1 } }));
  const cleaned = sanitizeNegotiation(bad);
  assert.equal('negotiation' in cleaned.bidders[0], false);
  assert.equal(cleaned.updatedAt, bad.updatedAt);
  assert.equal(cleaned.auditLogs.length, 0);
  const date = sanitizeNegotiation(proj(mk([[1, 1000, 1500]], { negotiation: { ...record, letterDate: 'x' } })));
  assert.equal(date.bidders[0].negotiation!.letterDate, undefined);
});

test('الحفظ والحذف بقيد فيه المجهز والقيمتان، والتصفير يُسقط التسجيل', () => {
  let project = proj(mk([[1, 1000, 1500]]));
  const handlers = () => createNegotiationHandlers(project, p => { project = p; });
  assert.ok(handlers().handleSaveNegotiation('a', { amount: 1500, basis: 'own' }));
  assert.equal(project.auditLogs.length, 0);
  assert.equal(handlers().handleSaveNegotiation('a', { amount: 1400, basis: 'own', letterNo: ' 12 ' }), null);
  assert.equal(project.bidders[0].negotiation!.fromAmount, 1500);
  assert.equal(project.bidders[0].negotiation!.letterNo, '12');
  const log = project.auditLogs[0];
  assert.deepEqual([log.action, log.bidderId, log.oldValue, log.newValue], ['تسجيل تخفيض التفاوض', 'a', null, 1400]);
  assert.notEqual(project.updatedAt, '2026-01-01T00:00:00.000Z');
  handlers().handleDeleteNegotiation('a');
  assert.equal(project.bidders[0].negotiation, undefined);
  assert.deepEqual([project.auditLogs[0].action, project.auditLogs[0].oldValue], ['حذف تخفيض التفاوض', 1400]);

  handlers().handleSaveNegotiation('a', { amount: 1400, basis: 'own' });
  (globalThis as any).window = { confirm: () => true, alert: () => {} };
  const ctx = createEditContext(project, project.bidders[0], (fn: any) => { project = fn([project])[0]; });
  createItemHandlers(ctx).handleClearBidderPrices();
  assert.equal(project.bidders[0].negotiation, undefined);
});

test('المصنف: ورقة واحدة، والمجموع معادلة، وأسطر التوقيع، وصف الرأس المكرر، ولا تصدير بعد تغيّر المبلغ', () => {
  const b = mk(big, { negotiation: { amount: 3500123, basis: 'own', fromAmount: 3789000, letterNo: '7', recordedAt: '' } });
  assert.equal(b.totals.totalBidderAmount, 3789000);
  const wb = buildNegotiatedWorkbook(proj(b), b)!;
  assert.deepEqual(wb.SheetNames, [NEGOTIATED_SHEET]);
  const ws = wb.Sheets[NEGOTIATED_SHEET] as any;
  assert.equal(ws.A5.v, 'ت');
  assert.equal(ws['!print'].repeatRow, 4);
  assert.equal(ws['!print'].orientation, 'portrait');
  const cells = Object.values(ws).filter((c: any) => c && c.v !== undefined) as any[];
  const sum = cells.find(c => typeof c.f === 'string');
  assert.equal(sum.f, 'SUM(G6:G10)');
  assert.equal(sum.v, 3500123);
  const texts = cells.map(c => String(c.v));
  for (const t of ['اسم المجهز', 'التوقيع', 'الختم', 'التاريخ', 'كتاب لجنة المراجعة']) assert.ok(texts.some(v => v.includes(t)), t);
  assert.equal((wb.Workbook as any).Views[0].RTL, true);
  assert.ok(xlsxBytes(wb).length > 0);
  assert.ok((wb.Workbook as any).Names[0].Ref.endsWith('$5:$5'));
  assert.ok(XLSX.utils.decode_range(ws['!ref']).e.c === 6);
  const stale = { ...b, negotiation: { ...b.negotiation!, fromAmount: 1 } };
  assert.equal(buildNegotiatedWorkbook(proj(stale), stale), null);
});

test('المبلغ المخفّض تحت حد النقصان يُنبَّه إليه، وعند الحد نفسه لا', () => {
  const p = { deviationThreshold: 20 } as unknown as Parameters<typeof negotiationFigures>[0];
  const b = { totals: { totalBidderAmount: 90, totalEstimatedAmount: 100 } } as unknown as Parameters<typeof negotiationFigures>[1];
  assert.equal(negotiationFigures(p, b, 80).belowLimit, false);
  assert.equal(negotiationFigures(p, b, 79.99).belowLimit, true);
});

test('تغيّر توزيع أسعار الأساس بالمجموع نفسه يجعل التسجيل قديماً، ويُعاد حفظه بالمبلغ نفسه', () => {
  const before = mk([[10, 1000, 1000], [10, 1000, 1100]]);
  const after = mk([[10, 1000, 1100], [10, 1000, 1000]]);
  assert.equal(before.totals.totalBidderAmount, after.totals.totalBidderAmount);
  const negotiation = { amount: 2000, basis: 'own' as const, fromAmount: 2100, basisKey: negotiationBasisKey(before, 'own'), recordedAt: '' };
  assert.equal(negotiationSummary(proj(before), { ...before, negotiation })!.stale, false);
  const changed = { ...after, negotiation };
  assert.equal(negotiationSummary(proj(changed), changed)!.stale, true);
  assert.equal(buildNegotiatedWorkbook(proj(changed), changed), null);
  let saved: TenderProject | undefined;
  assert.equal(createNegotiationHandlers(proj(changed), p => { saved = p; }).handleSaveNegotiation('a', { amount: 2000, basis: 'own' }), null);
  assert.equal(negotiationSummary(saved!, saved!.bidders[0])!.stale, false);
});

test('إيقاف العرض الموزون بعد التسجيل بأساس موزون يُكشف', () => {
  const b = mk([[10, 1000, 1000], [10, 1000, 1100]], { weightedOffer: { status: 'adopted', origin: 'corrected', startedAt: '', bidTotal: 2100 } });
  b.items = b.items.map((i, k) => ({ ...i, offerTotal: k ? 900 : 1200, offerUnitPrice: k ? 90 : 120 }));
  const negotiation = { amount: 2000, basis: 'weighted' as const, fromAmount: 2100, basisKey: negotiationBasisKey(b, 'weighted'), recordedAt: '' };
  const paused: Bidder = { ...b, negotiation, weightedOffer: { ...b.weightedOffer!, status: 'paused' } };
  assert.equal(negotiationSummary(proj(b), { ...b, negotiation })!.stale, false);
  assert.equal(negotiationSummary(proj(paused), paused)!.stale, true);
});

test('عند التحميل يُهمَل تسجيل ليس تخفيضاً، وتبقى البصمة', () => {
  const b = mk([[10, 1000, 1000]]);
  const ok = { amount: 900, basis: 'own' as const, fromAmount: 1000, basisKey: 'abcd1234', recordedAt: '' };
  assert.equal(sanitizeNegotiation(proj({ ...b, negotiation: { ...ok, amount: 1000 } })).bidders[0].negotiation, undefined);
  assert.equal(sanitizeNegotiation(proj({ ...b, negotiation: ok })).bidders[0].negotiation?.basisKey, 'abcd1234');
});
