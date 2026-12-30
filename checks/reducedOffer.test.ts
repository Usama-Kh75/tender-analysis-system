// العرض المخفّض بعد التفاوض (src/utils/reducedOffer.ts و src/app/reducedOfferHandlers.ts)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { addAuditLog } from '../src/utils/storageService';
import { ADOPTION_ACTIONS, findAdoption, liveLogs, readingBeforeCorrection } from '../src/utils/bidderAuditEngine';
import {
  reducedOfferDefault, reducedOfferError, reducedOfferReportLine, reducedOfferSummary, reducedOfferTargets, sanitizePreviousOffers
} from '../src/utils/reducedOffer';
import { createReducedOfferHandlers } from '../src/app/reducedOfferHandlers';
import { applyUndo, recordSave } from '../src/utils/undo';
import { isUntouchedBidder } from '../src/utils/placeholderBidder';
import type { Bidder, BOQItem, TenderProject } from '../src/types/tender';

const rows = (): Partial<BOQItem>[] => [
  // صحّحتها اللجنة
  { id: 'r1', itemNo: 1, quantity: 10, estimatedTotal: 1000, bidderTotal: 1200, enteredBidderTotal: 1300, enteredUnitPrice: 120, bidderUnitPrice: 120, hasMathError: false, hasTextDiscrepancy: false, pageNo: 1, bidderSignedAt: '2026-01-02' },
  // علامتا القراءة، ومفرد أصلي قبل اعتماد التفقيط
  { id: 'r2', itemNo: 2, quantity: 2, estimatedTotal: 500, bidderTotal: 600, enteredBidderTotal: 600, enteredUnitPrice: 300, bidderUnitPrice: 300, originalUnitPrice: 30, originalWrittenText: 'ثلاثون', writtenText: 'ثلاثمائة', readBy: 'ai', readCheck: { fields: ['bidderTotal'], second: '1' }, readCorrected: true },
  { id: 'r3', itemNo: 3, quantity: 1, estimatedTotal: 200, bidderTotal: 0, enteredBidderTotal: 0, enteredUnitPrice: 0, unpriced: true }
];
const mk = (id: string, name: string, extra: Partial<Bidder> = {}, raw = rows()): Bidder => {
  const { items, totals } = calculateBOQMetrics(raw, 20);
  return { id, name, submissionDate: '2026-01-01', items, totals, status: 'pending', ...extra };
};
const offer = { status: 'paused' as const, origin: 'corrected' as const, startedAt: '2026-01-01', bidTotal: 1800 };
const proj = (bidders = [mk('a', 'الشركة أ', { status: 'recommended', statedTotal: 1900, weightedOffer: offer }), mk('b', 'الشركة ب')]): TenderProject => ({
  id: 'p', title: 'طلبية', referenceNumber: '1', deviationThreshold: 20, currency: 'IQD', entityName: '',
  committeeChairman: '', committeeMembers: [], bidders, activeBidderId: bidders[0].id, auditLogs: [],
  awardJustification: { bidderId: 'a', text: 'مسوغ' }, createdAt: '', updatedAt: '2020-01-01T00:00:00.000Z'
});
const json = (v: unknown) => JSON.parse(JSON.stringify(v));

const run = (p: TenderProject, action: 'receive' | 'restore', id = 'a') => {
  let saved: TenderProject | undefined;
  const h = createReducedOfferHandlers(p, x => { saved = x; });
  const error = action === 'receive' ? h.handleReceiveReducedOffer(id, { letterNo: ' 12 ', letterDate: '2026-03-07' }) : h.handleRestorePreviousOffer(id);
  assert.equal(error, null);
  return saved!;
};
/** يملأ أسعار المجهز أ بعرض جديد */
const enter = (p: TenderProject, totals: number[]): TenderProject => ({
  ...p,
  bidders: p.bidders.map(b => {
    if (b.id !== 'a') return b;
    const r = calculateBOQMetrics(b.items.map((i, k) => ({
      ...i, bidderTotal: totals[k], enteredBidderTotal: totals[k], bidderUnitPrice: totals[k] / i.quantity, enteredUnitPrice: totals[k] / i.quantity
    })), 20);
    return { ...b, items: r.items, totals: r.totals };
  })
});

test('الاستلام يحفظ السابق ويصفّر خانات السعر بقيد واحد، ولا يمس غير المجهز', () => {
  const p = proj();
  const s = run(p, 'receive');
  const a = s.bidders[0];
  assert.equal(a.status, 'pending');
  assert.equal(a.statedTotal, undefined);
  assert.equal(a.weightedOffer, undefined);
  assert.equal(a.totals.totalBidderAmount, 0);
  assert.equal(a.totals.totalEstimatedAmount, 1700);
  for (const i of a.items) {
    assert.equal(i.bidderTotal, 0);
    assert.equal(i.pageNo, undefined);
    assert.equal(i.originalUnitPrice, undefined);
    assert.equal(i.originalWrittenText, undefined);
    assert.equal(i.readCheck, undefined);
    assert.equal(i.hasMathError, false);
  }
  assert.equal(a.previousOffers!.length, 1);
  assert.equal(a.previousOffers![0].total, 1800);
  assert.equal(a.previousOffers![0].status, 'recommended');
  assert.equal(a.previousOffers![0].awardJustification, 'مسوغ');
  assert.equal(a.previousOffers![0].letterNo, '12');
  assert.equal(s.awardJustification, undefined);
  assert.equal(s.bidders[1], p.bidders[1]);
  assert.equal(s.auditLogs.length, 1);
  assert.equal(s.auditLogs[0].bidderId, 'a');
  assert.notEqual(s.updatedAt, p.updatedAt);
  assert.equal(isUntouchedBidder(s, a), false);
});

test('استلام ثم عودة = المجهز الأصلي تماماً', () => {
  const p = proj();
  const back = run(enter(run(p, 'receive'), [1000, 500, 0]), 'restore');
  assert.deepEqual(json(back.bidders[0]), json(p.bidders[0]));
  assert.deepEqual(back.awardJustification, p.awardJustification);
  assert.equal(back.auditLogs.length, 2);
  assert.ok(back.auditLogs[0].undoneLogIds!.includes(back.auditLogs[1].id));
});

test('اختيار غيره بعد الاستلام: لا يعود مختاران، وفقرة أُضيفت بعده تبقى بلا سعر', () => {
  const received = run(proj(), 'receive');
  const added = calculateBOQMetrics([...received.bidders[0].items, { id: 'r4', itemNo: 4, quantity: 1, estimatedTotal: 10, bidderTotal: 7 }], 20);
  const p2: TenderProject = {
    ...received,
    bidders: [{ ...received.bidders[0], items: added.items, totals: added.totals }, { ...received.bidders[1], status: 'recommended' }]
  };
  const back = run(p2, 'restore');
  assert.equal(back.bidders[0].status, 'pending');
  assert.equal(back.awardJustification, undefined);
  assert.equal(back.bidders[0].items[3].bidderTotal, 0);
  assert.equal(back.bidders[0].totals.totalBidderAmount, 1800);
});

test('الملخص وجملة المحضر: التخفيض وما ارتفع مفرده، وما لم يُدخل من الكتاب لا يُذكر', () => {
  const received = run(proj(), 'receive');
  const waiting = reducedOfferSummary(received.bidders[0])!;
  assert.deepEqual([waiting.round, waiting.previousTotal, waiting.currentTotal], [1, 1800, null]);
  assert.equal(reducedOfferReportLine(received, received.bidders[0]), null);

  const entered = enter(received, [1000, 700, 0]);
  const s = reducedOfferSummary(entered.bidders[0])!;
  assert.deepEqual([s.currentTotal, s.reduction, s.notReduced], [1700, 100, false]);
  assert.deepEqual(s.raised, [2]);
  assert.equal(reducedOfferSummary(enter(received, [1200, 700, 0]).bidders[0])!.notReduced, true);
  assert.equal(reducedOfferReportLine(entered, entered.bidders[0]),
    'قدّم (الشركة أ) بعد التفاوض عرضاً مخفّضاً بمبلغ (1,700.00 IQD) بدلاً من مبلغ عرضه السابق (1,800.00 IQD)، بموجب الكتاب (12) بتاريخ (07/03/2026)، ودقّقته لجنة التحليل (المادة (16)/ثانياً/ي).');
  const bare: Bidder = { ...entered.bidders[0], previousOffers: [{ ...entered.bidders[0].previousOffers![0], letterNo: undefined, letterDate: undefined }] };
  assert.ok(!reducedOfferReportLine(entered, bare)!.includes('الكتاب'));
});

test('الهدف: غير المستبعدين ذوو المبالغ، والافتراضي صاحب التوصية', () => {
  const p = proj();
  assert.deepEqual(reducedOfferTargets(p).map(b => b.id), ['a', 'b']);
  assert.equal(reducedOfferDefault(p)?.id, 'a');
  const out = { ...p, bidders: [p.bidders[0], { ...p.bidders[1], status: 'disqualified' as const }] };
  assert.deepEqual(reducedOfferTargets(out).map(b => b.id), ['a']);
  assert.ok(reducedOfferError(out, 'b'));
  assert.ok(reducedOfferError(run(p, 'receive'), 'a'));
});

test('نسبة الاعتمادات بين الجولات: لا يُقرأ للمجهز إلا ما بعد آخر استلام، وتعود بالعودة', () => {
  const log = (p: TenderProject, bidderId?: string) => addAuditLog(p, ADOPTION_ACTIONS.math, 'x', { itemNo: 1, bidderId, newValue: 1200 });
  const first = log(log(proj()), 'a');
  const item = first.bidders[0].items[0];
  const firstId = first.auditLogs[0].id;
  assert.equal(findAdoption(item, 'a', first.auditLogs)?.id, firstId);

  const received = run(first, 'receive');
  assert.equal(findAdoption(item, 'a', received.auditLogs), undefined);
  assert.ok(findAdoption(item, 'b', received.auditLogs), 'قيد قديم بلا مجهز يبقى لغيره');

  let second = log(received, 'a');
  second = addAuditLog(second, 'تصحيح قراءة', 'x', { itemNo: 1, bidderId: 'a', fieldName: 'total', oldValue: 5, newValue: 6 });
  assert.equal(findAdoption(item, 'a', second.auditLogs)?.id, second.auditLogs[1].id);

  const back = run(second, 'restore');
  assert.equal(findAdoption(item, 'a', back.auditLogs)?.id, firstId);
  assert.equal(readingBeforeCorrection(item, 'a', back.auditLogs), null);

  // التراجع عن «العودة» يُحيي الجولة الثانية
  const stack = recordSave([], second, back);
  const redone = applyUndo(back, stack[0]);
  assert.equal(findAdoption(item, 'a', redone.auditLogs)?.id, second.auditLogs[1].id);
  assert.ok(liveLogs(redone.auditLogs).some(l => l.id === received.auditLogs[0].id));
});

test('جولتان ثم عودتان', () => {
  const p = proj();
  const one = enter(run(p, 'receive'), [1000, 500, 0]);
  const two = enter(run(one, 'receive'), [900, 400, 0]);
  assert.equal(reducedOfferSummary(two.bidders[0])!.round, 2);
  const back = run(two, 'restore');
  assert.deepEqual(json(back.bidders[0]), json(one.bidders[0]));
  assert.deepEqual(json(run(back, 'restore').bidders[0]), json(p.bidders[0]));
});

test('التنظيف عند التحميل: السليم يبقى كما هو، والفاسد يُسقط بلا قيد', () => {
  const stored = json(run(proj(), 'receive')) as TenderProject;
  assert.equal(sanitizePreviousOffers(stored), stored);
  const bad = { ...stored, bidders: [{ ...stored.bidders[0], previousOffers: [{ total: 'x' }, ...stored.bidders[0].previousOffers!] as never }, { ...stored.bidders[1], previousOffers: 'y' as never }] };
  const clean = sanitizePreviousOffers(bad);
  assert.deepEqual(clean.bidders[0].previousOffers, stored.bidders[0].previousOffers);
  assert.equal(clean.bidders[1].previousOffers, undefined);
  assert.equal(clean.updatedAt, stored.updatedAt);
  assert.equal(clean.auditLogs, stored.auditLogs);
});

test('ما لم ينخفض لا يُسمّى في المحضر «مخفّضاً»', () => {
  const same = enter(run(proj(), 'receive'), [1200, 700, 0]);
  assert.equal(reducedOfferReportLine(same, same.bidders[0]),
    'قدّم (الشركة أ) بعد التفاوض عرضاً بمبلغ (1,900.00 IQD)، ولم ينخفض عن مبلغ عرضه السابق (1,800.00 IQD)، بموجب الكتاب (12) بتاريخ (07/03/2026)، ودقّقته لجنة التحليل (المادة (16)/ثانياً/ي).');
});

test('العودة بعد حذف فقرة: القيد يذكر المبلغ المستعاد والمحفوظ', () => {
  const received = run(proj(), 'receive');
  const cut = calculateBOQMetrics(received.bidders[0].items.slice(1), 20);
  const back = run({ ...received, bidders: [{ ...received.bidders[0], items: cut.items, totals: cut.totals }, received.bidders[1]] }, 'restore');
  const total = back.bidders[0].totals.totalBidderAmount;
  const log = back.auditLogs[0];
  assert.ok(total < 1800);
  assert.ok(log.details.includes(total.toLocaleString('en-US')) && log.details.includes('1,800'), log.details);
  assert.ok(String(log.newValue).includes(total.toLocaleString('en-US')) && String(log.newValue).includes('1,800'), String(log.newValue));
});
