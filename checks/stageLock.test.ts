// قفل المراحل: لا يُفتح تبويب ما لم تكتمل متطلبات ما قبله (stageLock، مستنتج ولا يُخزَّن)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { openStage, stageGate } from '../src/utils/stageLock';
import { nextStep, stageStates, stageStep, tenderPath } from '../src/utils/tenderPath';
import { analysisPath } from '../src/utils/analysisPath';
import type { Bidder, BOQItem, StatusEntry, TenderProject } from '../src/types/tender';

const row = (bidderTotal: number, flags: Partial<BOQItem> = {}): Partial<BOQItem> => ({
  id: '1', itemNo: '1', description: '1', quantity: 1, estimatedTotal: 1000,
  bidderTotal, enteredBidderTotal: bidderTotal, enteredUnitPrice: bidderTotal, ...flags
});

const bidder = (base: Bidder, amount: number, pending = false, extra: Partial<Bidder> = {}): Bidder => {
  const calc = calculateBOQMetrics([row(amount)], 20);
  return { ...base, items: calc.items.map(i => ({ ...i, hasMathError: pending, hasTextDiscrepancy: false })), totals: calc.totals, ...extra };
};

const make = (names: string[]): TenderProject =>
  createNewTenderProject({ title: 'ط', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: names });

const tender = (amounts: number[], opts: { pending?: number[] } = {}): TenderProject => {
  const p = make(amounts.map((_, i) => `مجهز ${i + 1}`));
  return { ...p, bidders: p.bidders.map((b, i) => bidder(b, amounts[i], opts.pending?.includes(i))) };
};
const choose = (p: TenderProject, i = 0): TenderProject => ({ ...p, bidders: p.bidders.map((b, j) => (j === i ? { ...b, status: 'recommended' as const } : b)) });
const status = (p: TenderProject, stage: StatusEntry['stage']): TenderProject => ({ ...p, statusLog: [{ id: 's', stage, recordedAt: '2026-01-01T00:00:00Z' }] });
const texts = (p: TenderProject, tab: 'study' | 'report') => stageGate(p, tab).gaps.map(g => g.text);

test('تبويب العطاءات مفتوح دائماً، وما بعده مقفل قبل الكلفة التخمينية', () => {
  const p = make(['أ', 'ب']);
  assert.deepEqual(stageGate(p, 'bids'), { open: true, gaps: [] });
  assert.equal(stageGate(p, 'study').open, false);
  assert.equal(stageGate(p, 'report').open, false);
});

test('نواقص الأولى كلها بأزرارها: الكلفة، والمجهزون بلا مبالغ، والفقرات المعلّقة', () => {
  const p = tender([900, 950, 0], { pending: [1] });
  const noEstimate: TenderProject = { ...p, bidders: p.bidders.map(b => ({ ...b, totals: { ...b.totals, totalEstimatedAmount: 0 } })) };
  const gaps = stageGate(noEstimate, 'study').gaps;
  assert.deepEqual(gaps.map(g => [g.text, g.action?.target, g.action?.bidderId]), [
    ['استيراد كشف الكلف التخمينية', 'importEstimate', undefined],
    ['إدخال عطاء «مجهز 3»، أو استبعاده إن استُبعد قبل التحليل التجاري', 'bids', p.bidders[2].id],
    ['عطاء «مجهز 2»: فقرة واحدة فيها أخطاء لم تُعالج', 'audit', p.bidders[1].id]
  ]);
  assert.deepEqual(gaps.map(g => g.action?.label), ['استيراد كشف الكلف التخمينية', 'إدخال العطاء', 'فتح التدقيق']);
});

test('المستبعد بلا مبالغ لا يُطلب إدخاله', () => {
  const p = tender([900, 0]);
  const x = { ...p, bidders: [p.bidders[0], { ...p.bidders[1], status: 'disqualified' as const }] };
  assert.equal(stageGate(x, 'study').open, true);
});

test('الدراسة تُفتح باكتمال الأولى، والمحضر لا يُفتح قبل اختيار الفائز', () => {
  const p = tender([900, 950]);
  assert.equal(stageGate(p, 'study').open, true);
  assert.equal(stageGate(p, 'report').open, false);
  assert.deepEqual(texts(p, 'report'), ['اختيار العطاء الفائز بزر «اختيار للترسية»']);
  assert.equal(stageGate(p, 'report').gaps[0].action?.target, 'study');
  assert.equal(stageGate(choose(p), 'report').open, true);
});

test('المحضر والأولى ناقصة: نواقص الأولى ثم سطر الثانية بلا زر', () => {
  const gaps = stageGate(tender([900, 0]), 'report').gaps;
  assert.equal(gaps.length, 2);
  assert.equal(gaps[0].action?.target, 'bids');
  assert.deepEqual(gaps[1], { text: 'ثم اختيار العطاء الفائز بزر «اختيار للترسية» بعد اكتمال «العطاءات والتدقيق»' });
});

test('تساوٍ لم يُحسم: تسجيل المبادرات قبل اختيار الفائز', () => {
  const p = tender([900, 900]);
  assert.deepEqual(texts(p, 'report'), ['تسجيل المبادرات للعطاءات المتساوية', 'اختيار العطاء الفائز بزر «اختيار للترسية»']);
  assert.equal(stageGate(p, 'report').gaps[0].action?.target, 'study');
});

test('محضر خرج من اللجنة يفتح الكل ولو عادت علامة على فقرة', () => {
  const p = status(choose(tender([900, 950], { pending: [1] })), 'audit');
  // الطلبية القديمة لدى التدقيق: لم يصدر قرار المراجعة ولا يُقفل محضرها
  assert.equal(stageStates(p).report, 'upcoming');
  assert.equal(stageGate(p, 'study').open, true);
  assert.equal(stageGate(p, 'report').open, true);
});

test('الإعادة إلى اللجنة تُسقط الاستثناء فيعود القفل المعتاد', () => {
  for (const stage of ['returnedFromReview', 'returnedFromAudit'] as const) {
    const p = status(choose(tender([900, 950], { pending: [1] })), stage);
    assert.equal(stageGate(p, 'study').open, false, stage);
    assert.equal(stageGate(p, 'report').open, false, stage);
  }
});

test('مناقصة بلا تحليل: الكل مفتوح', () => {
  const p: TenderProject = { ...make([]), receivedBidsCount: 0 };
  assert.equal(stageGate(p, 'study').open, true);
  assert.equal(stageGate(p, 'report').open, true);
});

test('مجهز واحد لاستخراج الأسعار الموزونة: المحضر باكتمال الأولى', () => {
  const p = tender([900]);
  assert.equal(stageGate(p, 'report').open, true);
  // بعدد مستلم مُدخل ليس استثناءً
  assert.equal(stageGate({ ...p, receivedBidsCount: 2 }, 'report').open, false);
});

test('openStage: التبويب نفسه إن كان مفتوحاً، وإلا أقرب مرحلة سابقة مفتوحة', () => {
  const p = tender([900, 950]);
  assert.equal(openStage(p, 'study'), 'study');
  assert.equal(openStage(p, 'report'), 'study');
  assert.equal(openStage(tender([900, 0]), 'report'), 'bids');
  assert.equal(openStage(choose(p), 'report'), 'report');
});

const allExcluded = (): TenderProject => {
  const p = tender([0, 0, 0]);
  return { ...p, bidders: p.bidders.map(b => ({ ...b, status: 'disqualified' as const })) };
};

test('كل العطاءات مستبعدة قبل التحليل: الأولى مكتملة والمحضر مفتوح بإعادة الإعلان', () => {
  const p = allExcluded();
  assert.equal(stageStates(p).bids, 'done');
  assert.equal(stageStates(p).study, 'done');
  assert.equal(stageStates(p).report, 'current');
  assert.match(tenderPath(p).noWinner ?? '', /^لا عطاء مؤهل/);
  assert.equal(stageGate(p, 'study').open, true);
  assert.equal(stageGate(p, 'report').open, true);
  assert.equal(stageStates(status(p, 'readvertise')).report, 'done');
});

test('كل العطاءات مستبعدة قبل التحليل: نصوص الخطوة التالية ومسار التحليل', () => {
  const p = allExcluded();
  assert.equal(stageStep(p, 'bids')?.text, 'اكتملت مرحلة العطاءات والتدقيق: استُبعدت كل العطاءات قبل التحليل التجاري. المرحلة التالية: الدراسة والتوصية');
  assert.equal(nextStep(p)?.kind, 'report');
  const steps = analysisPath(p).flatMap(s => s.steps);
  assert.ok(steps.some(s => s.text === 'استُبعدت كل العطاءات قبل التحليل التجاري' && s.state === 'done'));
  assert.ok(!steps.some(s => s.text.startsWith('إدخال العطاءات')));
  assert.equal(steps.find(s => s.state === 'current')?.text, 'معاينة المحضر وطباعته');
});

test('كل العطاءات المسجّلة مستبعدة والمستلمة أكثر: العدد وتنبيه غير المسجّلة، والمرحلة مكتملة', () => {
  const p = { ...allExcluded(), receivedBidsCount: 5 };
  const head = 'استُبعدت كل العطاءات المسجّلة قبل التحليل التجاري (3 من 5 مستلمة)';
  const text = stageStep(p, 'bids')?.text ?? '';
  assert.ok(text.startsWith(`اكتملت مرحلة العطاءات والتدقيق: ${head}. المرحلة التالية: الدراسة والتوصية. استُلمت (5) عطاءات، وأُدخل منها (0)`));
  assert.ok(analysisPath(p)[0].steps.some(s => s.text.startsWith(`${head}. استُلمت (5) عطاءات`) && s.state === 'done'));
  assert.equal(stageStates(p).bids, 'done');
});

test('كل العطاءات مستبعدة قبل التحليل: لا خطوات فحص ولا ترتيب، ولا مرحلة بلا خطوات', () => {
  const stages = analysisPath(allExcluded());
  assert.deepEqual(stages.map(s => s.title), ['الاستلام والإدخال', 'الدراسة والتوصية']);
  assert.ok(stages.every(s => s.steps.length > 0));
  assert.ok(!stages.flatMap(s => s.steps).some(s => /الفحص الحسابي|قرارات اللجنة|ترتيب العطاءات/.test(s.text)));
});
