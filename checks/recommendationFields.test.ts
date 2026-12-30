// حقل التوصية في المحضر (ضوابط رقم (4) أحد عشر/7 و10، والمادة (10)/أولاً/هـ): بيانات العطاء، ونص الإحالة، والمرشحون، والمبرر
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject, getAllProjects } from '../src/utils/storageService';
import { createEditContext } from '../src/app/editContext';
import { createBidderHandlers } from '../src/app/bidderHandlers';
import { createCommitteeRecordHandlers } from '../src/app/committeeRecordHandlers';
import { recommendationPieces, daysWord } from '../src/utils/recommendationText';
import { awardCandidates, buildRecommendation } from '../src/utils/recommendation';
import { awardJustificationOf, sanitizeAwardJustification } from '../src/utils/committeeRecords';
import { sanitizeBidData } from '../src/utils/bidValidity';
import { isUntouchedBidder } from '../src/utils/placeholderBidder';
import { evaluateBids } from '../src/utils/bidEvaluation';
import type { Bidder, TenderProject } from '../src/types/tender';

const mkBidder = (id: string, name: string, total: number, extra: Partial<Bidder> = {}): Bidder => {
  const each = total / 10;
  const rows = Array.from({ length: 10 }, (_, i) => ({
    itemNo: i + 1, description: `فقرة ${i + 1}`, unit: 'عدد', quantity: 1, estimatedTotal: 100,
    enteredUnitPrice: each, enteredBidderTotal: each, bidderTotal: each
  }));
  const c = calculateBOQMetrics(rows, 20);
  return { id, name, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status: 'pending', ...extra };
};
const mk = (bidders: Bidder[], extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  deviationThreshold: 20,
  currency: 'د.ع',
  bidders,
  activeBidderId: bidders[0].id,
  updatedAt: '2020-01-01T00:00:00.000Z',
  ...extra
});
const textOf = (p: TenderProject) => recommendationPieces(p, p.bidders[0]).systemText;

const run = (p: TenderProject, act: (h: ReturnType<typeof createBidderHandlers>) => void): TenderProject => {
  let saved = p;
  (globalThis as unknown as { window: unknown }).window = { confirm: () => true, alert: () => {} };
  const set = (u: TenderProject[] | ((prev: TenderProject[]) => TenderProject[])) => { saved = (typeof u === 'function' ? u([saved]) : u)[0]; };
  act(createBidderHandlers(createEditContext(p, p.bidders[0], set as never), { closeSettings: () => {} }));
  return saved;
};
const newLogs = (before: TenderProject, after: TenderProject) => (after.auditLogs ?? []).filter(l => !(before.auditLogs ?? []).includes(l));

test('نص الإحالة: بلا الحقلين لا أثر لهما، ومعه عبارة الحدود بالانحراف', () => {
  const t = textOf(mk([mkBidder('A', 'أ', 950), mkBidder('B', 'ب', 1100)]));
  assert.ok(!t.includes('جنسيته') && !t.includes('ومدة') && !t.includes('  '));
  assert.match(t, /\)، لكونه أوطأ العطاءات المؤهلة، ومبلغه ضمن الحدود المقبولة للكلفة التخمينية بانحراف \(-5\.00%\)، مع مراعاة/);
  assert.ok(t.includes('العطاء المقدم من (أ) بمبلغ إجمالي قدره'));
});

test('نص الإحالة: بأحد الحقلين وبهما، أشغال وتجهيز', () => {
  const pair = (extra: Partial<Bidder>, over: Partial<TenderProject> = {}) => textOf(mk([mkBidder('A', 'أ', 950, extra), mkBidder('B', 'ب', 1100)], over));
  const nat = pair({ nationality: 'عراقية' });
  assert.ok(nat.includes('(أ)، جنسيته (عراقية)، بمبلغ إجمالي قدره'));
  assert.ok(!nat.includes('ومدة'));
  const works = pair({ executionDays: 90 });
  assert.ok(works.includes(')، ومدة تنفيذ قدرها (90) يوماً، لكونه أوطأ'));
  assert.ok(!works.includes('جنسيته'));
  const supply = pair({ nationality: 'عراقية', executionDays: 7 }, { contractType: 'supply' });
  assert.ok(supply.includes('جنسيته (عراقية)،') && supply.includes('ومدة تجهيز قدرها (7) أيام،') && !supply.includes('  '));
});

test('تمييز الأيام', () => {
  const cases: [number, string][] = [[1, 'يوم'], [2, 'يوم'], [3, 'أيام'], [10, 'أيام'], [11, 'يوماً'], [90, 'يوماً'], [100, 'يوم'], [102, 'يوم'], [105, 'أيام'], [111, 'يوماً']];
  for (const [n, w] of cases) assert.equal(daysWord(n), w, String(n));
});

test('الناقص من بيانات الموصى به', () => {
  const p = mk([mkBidder('A', 'أ', 950), mkBidder('B', 'ب', 1100)]);
  assert.deepEqual(recommendationPieces(p, p.bidders[0]).missingBidData, ['الجنسية', 'المدير المفوض', 'مدة التنفيذ']);
  const s = mk([mkBidder('A', 'أ', 950, { nationality: 'عراقية', authorizedManager: 'فلان' })], { contractType: 'supply' });
  assert.deepEqual(recommendationPieces(s, s.bidders[0]).missingBidData, ['مدة التجهيز']);
  const tie = mk([mkBidder('A', 'أ', 1000), mkBidder('B', 'ب', 1005)]);
  assert.deepEqual(recommendationPieces(tie, tie.bidders[0]).missingBidData, []);
});

test('المرشحون: مؤهل واحد لا قائمة، واثنان، وأربعة تُقص إلى ثلاثة، ولا شيء في التساوي', () => {
  const ids = (p: TenderProject) => awardCandidates(buildRecommendation(p)).map(b => b.id);
  assert.deepEqual(ids(mk([mkBidder('A', 'أ', 950), mkBidder('Z', 'ز', 2000)])), []);
  assert.deepEqual(ids(mk([mkBidder('B', 'ب', 1100), mkBidder('A', 'أ', 950)])), ['A', 'B']);
  const four = [mkBidder('D', 'د', 1150), mkBidder('C', 'ج', 1100), mkBidder('A', 'أ', 900), mkBidder('B', 'ب', 1000)];
  assert.deepEqual(ids(mk(four)), ['A', 'B', 'C']);
  assert.deepEqual(ids(mk(four.map(b => b.id === 'D' ? { ...b, status: 'recommended' as const } : b))), ['D', 'A', 'B']);
  assert.deepEqual(ids(mk([mkBidder('A', 'أ', 1000), mkBidder('B', 'ب', 1005)])), []);
});

const notLowest = () => mk([mkBidder('A', 'أ', 900), mkBidder('B', 'ب', 1000), mkBidder('C', 'ج', 1100)]);

test('مفتاحا المسوغات والمرشحين في legalKeys عند الشرط وحده', () => {
  const keys = (p: TenderProject) => recommendationPieces(p, p.bidders[0]).legalKeys;
  const chosen = run(notLowest(), h => h.handleUpdateBidderStatus('B', 'recommended', 'سبب'));
  assert.ok(keys(chosen).includes('art10_1_h') && keys(chosen).includes('ann4_11_10'));
  assert.ok(!keys(notLowest()).includes('art10_1_h'));
  assert.ok(!keys(mk([mkBidder('A', 'أ', 950)])).includes('ann4_11_10'));
  // المبرر لا يدخل نص النظام
  assert.ok(!textOf(chosen).includes('سبب'));
});

test('المبرر: يُحفظ مع الاختيار ويبقى بإعادته، ويُمحى بتغيير المختار أو إلغائه أو حذفه أو مسح المجهزين', () => {
  const chosen = run(notLowest(), h => h.handleUpdateBidderStatus('B', 'recommended', '  خبرة سابقة  '));
  assert.deepEqual(chosen.awardJustification, { bidderId: 'B', text: 'خبرة سابقة' });
  assert.equal(recommendationPieces(chosen, chosen.bidders[0]).justification, 'خبرة سابقة');
  const again = run(chosen, h => h.handleUpdateBidderStatus('B', 'recommended'));
  assert.equal(again.awardJustification?.text, 'خبرة سابقة');
  assert.equal(run(chosen, h => h.handleUpdateBidderStatus('B', 'awarded')).awardJustification?.text, 'خبرة سابقة');
  for (const after of [
    run(chosen, h => h.handleUpdateBidderStatus('C', 'recommended')),
    run(chosen, h => h.handleUpdateBidderStatus('B', 'pending')),
    run(chosen, h => h.handleUpdateBidderStatus('B', 'disqualified')),
    run(chosen, h => h.handleDeleteBidder('B')),
    run(chosen, h => h.handleResetAllBidders())
  ]) assert.equal('awardJustification' in after, false);
  assert.equal(run(chosen, h => h.handleDeleteBidder('C')).awardJustification?.bidderId, 'B');
  assert.equal(run(chosen, h => h.handleUpdateBidderStatus('C', 'disqualified')).awardJustification?.bidderId, 'B');
});

test('المبرر لا يُطبع إلا والمختار غير الأوطأ وهو صاحبه', () => {
  const of = (p: TenderProject) => awardJustificationOf(p, buildRecommendation(p));
  const j = { awardJustification: { bidderId: 'B', text: 'سبب' } };
  const pick = (id: string) => notLowest().bidders.map(b => b.id === id ? { ...b, status: 'recommended' as const } : b);
  assert.equal(of(mk(pick('B'), j)), 'سبب');
  assert.equal(of(mk(pick('A'), j)), undefined);
  assert.equal(of(mk(pick('C'), j)), undefined);
  assert.equal(of(mk(notLowest().bidders, j)), undefined);
});

test('معالج المبرر: قيد واحد بمعرّف الموصى به، والفارغ يمسح، ولا يعمل لغير غير الأوطأ', () => {
  const save = (p: TenderProject, text: string) => {
    let saved: TenderProject | undefined;
    const err = createCommitteeRecordHandlers(p, x => { saved = x; }).handleSaveAwardJustification(text);
    return { err, saved };
  };
  const chosen = run(notLowest(), h => h.handleUpdateBidderStatus('B', 'recommended', 'سبب'));
  const r = save(chosen, ' سبب جديد ');
  assert.equal(r.err, null);
  assert.deepEqual(r.saved!.awardJustification, { bidderId: 'B', text: 'سبب جديد' });
  const logs = newLogs(chosen, r.saved!);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].action, 'تسجيل مبرر اختيار غير الأوطأ');
  assert.equal(logs[0].bidderId, 'B');
  assert.ok(r.saved!.updatedAt >= chosen.updatedAt);
  assert.equal(save(chosen, 'سبب').saved, undefined);
  assert.equal('awardJustification' in save(chosen, '  ').saved!, false);
  const lowest = save(notLowest(), 'سبب');
  assert.ok(lowest.err && !lowest.saved);
});

test('بيانات العطاء: قيد واحد «تعديل بيانات العطاء» بما تغيّر وحده، والفارغ يزيل المفتاح', () => {
  const p = mk([mkBidder('A', 'أ', 950)]);
  const a = run(p, h => h.handleSaveBidValidity('A', { nationality: '  عراقية ', executionDays: 90 }));
  assert.equal(a.bidders[0].nationality, 'عراقية');
  assert.equal(a.bidders[0].executionDays, 90);
  const logs = newLogs(p, a);
  assert.equal(logs.length, 1);
  assert.equal(logs[0].action, 'تعديل بيانات العطاء');
  assert.equal(logs[0].bidderId, 'A');
  assert.ok(logs[0].details.includes('عراقية') && logs[0].details.includes('90') && !logs[0].details.includes('النفاذية'));
  const b = run(a, h => h.handleSaveBidValidity('A', { nationality: '  ', executionDays: 90 }));
  assert.equal('nationality' in b.bidders[0], false);
  assert.ok(!newLogs(a, b)[0].details.includes('مدة التنفيذ'));
  const c = run(a, h => h.handleSaveBidValidity('A', { nationality: 'عراقية', executionDays: 90, validityDays: 60 }));
  assert.equal(newLogs(a, c)[0].action, 'تعديل نفاذية العطاء');
  assert.equal(run(a, h => h.handleSaveBidValidity('A', { nationality: 'عراقية', executionDays: 90 })), a);
});

test('تنظيف التحميل للحقول الثلاثة بلا updatedAt ولا قيد', () => {
  const bidders = [
    mkBidder('A', 'أ', 950, { nationality: '  ', executionDays: 0 }),
    mkBidder('B', 'ب', 1000, { nationality: ' عراقية ', executionDays: 4000 }),
    mkBidder('C', 'ج', 1100, { nationality: 5 as never, executionDays: 30 })
  ];
  const p = mk(bidders);
  const out = sanitizeBidData(p);
  assert.equal(out.updatedAt, p.updatedAt);
  assert.equal(out.auditLogs, p.auditLogs);
  assert.deepEqual(out.bidders.map(b => [b.nationality, b.executionDays]), [[undefined, undefined], ['عراقية', undefined], [undefined, 30]]);
  assert.equal('nationality' in out.bidders[0], false);
  const clean = mk([mkBidder('A', 'أ', 950, { nationality: 'عراقية', executionDays: 30 })]);
  assert.equal(sanitizeBidData(clean), clean);

  for (const bad of [{ bidderId: 'Z', text: 'س' }, { bidderId: 'A', text: '  ' }, { bidderId: 'A' }, 'نص', null]) {
    const s = sanitizeAwardJustification({ ...p, awardJustification: bad as never });
    assert.equal('awardJustification' in s, false, JSON.stringify(bad));
    assert.equal(s.updatedAt, p.updatedAt);
  }
  const ok = { ...p, awardJustification: { bidderId: 'A', text: 'س' } };
  assert.equal(sanitizeAwardJustification(ok), ok);

  const store = new Map<string, string>();
  (globalThis as unknown as { localStorage: Storage }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
    clear: () => store.clear(), key: () => null, length: 0
  } as Storage;
  store.set('antigravity_tenders_projects_v2', JSON.stringify([{ ...p, awardJustification: { bidderId: 'Z', text: 'س' } }]));
  const [loaded] = getAllProjects();
  assert.equal(loaded.awardJustification, undefined);
  assert.equal(loaded.bidders[0].executionDays, undefined);
  assert.equal(loaded.bidders[1].nationality, 'عراقية');
});

test('isUntouchedBidder يراعي الجنسية ومدة التنفيذ', () => {
  const empty = mkBidder('A', 'شركة جديدة', 0);
  const p = mk([empty]);
  assert.equal(isUntouchedBidder(p, empty), true);
  assert.equal(isUntouchedBidder(p, { ...empty, nationality: 'عراقية' }), false);
  assert.equal(isUntouchedBidder(p, { ...empty, executionDays: 5 }), false);
});

test('ترتيب جدول «أولاً»: بالمبلغ، والمستبعد آخراً، بلا تعديل قائمة المناقصة', () => {
  const p = mk([mkBidder('X', 'س', 500), mkBidder('C', 'ج', 1100), mkBidder('D', 'د', 800, { status: 'disqualified' }), mkBidder('A', 'أ', 900)]);
  assert.deepEqual(evaluateBids(p).map(b => b.id), ['A', 'C', 'X', 'D']);
  assert.deepEqual(p.bidders.map(b => b.id), ['X', 'C', 'D', 'A']);
  const noEstimate = { ...p, bidders: p.bidders.map(b => ({ ...b, totals: { ...b.totals, totalEstimatedAmount: 0, totalDeviationPercent: 0 } })) };
  assert.deepEqual(evaluateBids(noEstimate).map(b => b.id), ['X', 'A', 'C', 'D']);
});

test('المدير المفوض وتفاصيل العطاء: في نص الإحالة إن أُدخلا، وحفظهما وتنظيفهما', () => {
  const p = mk([mkBidder('A', 'أ', 950), mkBidder('B', 'ب', 1100)]);
  const saved = run(p, h => h.handleSaveBidValidity('A', { authorizedManager: ' فلان ', offerDetails: 'المنشأ: محلي\nالضمان: سنة' }));
  assert.equal(saved.bidders[0].authorizedManager, 'فلان');
  assert.equal(newLogs(p, saved).length, 1);
  assert.match(newLogs(p, saved)[0].details, /المدير المفوض: غير محدد ← فلان/);
  const t = textOf(saved);
  assert.ok(t.includes('(أ)، مديره المفوض (فلان)، بمبلغ إجمالي قدره'), t);
  assert.ok(t.includes('\nتفاصيل العطاء: المنشأ: محلي؛ الضمان: سنة'), t);
  const both = textOf(mk([mkBidder('A', 'أ', 950, { nationality: 'عراقية', authorizedManager: 'فلان' })]));
  assert.ok(both.includes('، جنسيته (عراقية)، مديره المفوض (فلان)، بمبلغ'), both);
  assert.ok(!both.includes('تفاصيل العطاء'));
  assert.equal(isUntouchedBidder(p, { ...mkBidder('e', 'ف', 0), offerDetails: 'س' }), false);
  const clean = sanitizeBidData(mk([mkBidder('A', 'أ', 950, { authorizedManager: ' ', offerDetails: ' س ' })]));
  assert.equal(clean.bidders[0].authorizedManager, undefined);
  assert.equal(clean.bidders[0].offerDetails, 'س');
});
