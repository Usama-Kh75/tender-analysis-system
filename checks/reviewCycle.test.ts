// دورة لجنة المصادقة على الإحالة: لا ينتهي المحضر إلا بقرارها (المواصفة 2026-12-30)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { nextStep, reportLeftCommittee, returnedNotice, reviewDecided, stageStates, stageStep } from '../src/utils/tenderPath';
import { stageGate } from '../src/utils/stageLock';
import { analysisPath } from '../src/utils/analysisPath';
import { RECEIVE_REDUCED_ACTION } from '../src/utils/bidderAuditEngine';
import { referralSettlement } from '../src/utils/referralSettlement';
import { buildStatusSheetWorkbook, defaultStatusColumns } from '../src/utils/statusSheetExcel';
import { readdirSync, readFileSync } from 'node:fs';
import { statusLag } from '../src/utils/statusLag';
import { validityAlert } from '../src/utils/bidValidity';
import {
  REFERRAL_FIRST_ORDER, STAGE_ORDER, approvalText, branchesOf, centralHint, centralWithoutSub, defaultCommittee, reviewCommitteeName, sanitizeStatusLog, statusBadgeText, statusLine, withLam, statusSheetRows, statusText, validateStatusEntry
} from '../src/utils/orderStatus';
import { applyStatusAdd, applyStatusEdit } from '../src/app/statusHandlers';
import { createReducedOfferHandlers } from '../src/app/reducedOfferHandlers';
import { sanitizePreviousOffers } from '../src/utils/reducedOffer';
import { normalizeStatusOrders } from '../src/utils/statusOrders';
import type { Bidder, BOQItem, StatusEntry, StatusStage, TenderProject } from '../src/types/tender';

const row = (amount: number): Partial<BOQItem> => ({
  id: '1', itemNo: '1', description: '1', quantity: 1, estimatedTotal: 1000,
  bidderTotal: amount, enteredBidderTotal: amount, enteredUnitPrice: amount, bidderUnitPrice: amount
});
const priced = (b: Bidder, amount: number, extra: Partial<Bidder> = {}): Bidder => {
  const calc = calculateBOQMetrics([row(amount)], 20);
  return { ...b, items: calc.items, totals: calc.totals, ...extra };
};
const tender = (amounts = [900, 950], chosen: number | null = 0): TenderProject => {
  const p = createNewTenderProject({ title: 'ط', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: amounts.map((_, i) => `مجهز ${i + 1}`) });
  return { ...p, auditLogs: [], bidders: p.bidders.map((b, i) => priced(b, amounts[i], i === chosen ? { status: 'recommended' } : {})) };
};
const at = (h: number) => new Date(Date.UTC(2026, 0, 1, h)).toISOString();
const entry = (stage: StatusStage, h = 1, extra: Partial<StatusEntry> = {}): StatusEntry => ({ id: `s${h}`, stage, recordedAt: at(h), ...extra });
const withLog = (p: TenderProject, ...log: StatusEntry[]): TenderProject => ({ ...p, statusLog: log });
const report = (p: TenderProject) => stageStates(p).report;

test('قرار المراجعة: المصادقة وما بعدها، و«قيد الإحالة» بعدها، والإعادة تقطعها', () => {
  const p = tender();
  for (const s of ['audit', 'reviewCommittee', 'referralPending', 'returnedFromReview'] as const) {
    assert.equal(reviewDecided(withLog(p, entry(s))), false, s);
    assert.equal(report(withLog(p, entry(s))), 'current', s);
  }
  for (const s of ['reviewApproved', 'referred', 'sentToContracts'] as const) assert.equal(report(withLog(p, entry(s))), 'done', s);
  const approved = withLog(p, entry('reviewApproved', 1), entry('referralPending', 2), entry('referralPending', 3));
  assert.equal(reviewDecided(approved), true);
  assert.equal(nextStep(approved), null);
  const cut = withLog(p, entry('reviewApproved', 1), entry('returnedFromReview', 2, { branch: 'restudy' }), entry('referralPending', 3));
  assert.equal(reviewDecided(cut), false);
  // رفعها إلى المركزية بعد الفرعية يعيد الانتظار
  assert.equal(report(withLog(p, entry('reviewApproved', 1, { committee: 'sub' }), entry('reviewCommittee', 2, { committee: 'central' }))), 'current');
  assert.equal(reportLeftCommittee(withLog(p, entry('reviewApproved'))), true);
  assert.equal(reportLeftCommittee(withLog(p, entry('returnedFromReview'))), false);
});

test('شريط المحضر: نص كل موقف بعد الإرسال وزره', () => {
  const p = tender();
  const step = (e: StatusEntry) => stageStep(withLog(p, e), 'report')!;
  const rows: [StatusEntry, RegExp][] = [
    [entry('audit'), /قسم الرقابة والتدقيق الداخلي/],
    [entry('reviewCommittee', 1, { committee: 'sub' }), /^بانتظار قرار اللجنة الفرعية للمصادقة على الإحالة\./],
    [entry('reviewCommittee', 1, { branch: 'negotiation', committee: 'central' }), /قيد التفاوض لدى اللجنة المركزية للمصادقة على الإحالة/],
    [entry('referralPending'), /ولم يُسجَّل قرار لجنة المصادقة على الإحالة/],
    [entry('returnedFromAudit'), /أُعيدت الطلبية من التدقيق/],
    [entry('returnedFromReview', 1, { branch: 'otherReturn', customText: 'سبب مخترع' }), /أعادت لجنة المصادقة على الإحالة التوصية \(سبب آخر — سبب مخترع\)/],
    [entry('reviewApproved', 1, { committee: 'sub' }), /صادقت اللجنة الفرعية على التوصية\. تصدر جهة التعاقد كتاب الإحالة خلال سبعة أيام عمل/]
  ];
  for (const [e, says] of rows) {
    const s = step(e);
    assert.match(s.text, says, e.stage);
    assert.deepEqual(s.actions, [{ label: 'عرض الموقف', target: 'status' }], e.stage);
  }
  for (const s of ['referred', 'sentToContracts'] as const) assert.equal(stageStep(withLog(p, entry(s)), 'report'), null);
  // توصية تفاوض: المصادقة بلا ذكر كتاب الإحالة
  const referral = tender([2000, 2100], null);
  assert.match(stageStep(withLog(referral, entry('reviewApproved')), 'report')!.text, /حدّث الموقف عند اتخاذ الإجراء/);
  assert.equal(report(withLog(referral, entry('reviewCommittee'))), 'current');
  assert.equal(report(withLog(referral, entry('reviewApproved'))), 'done');
});

test('سطر الإعادة في تبويبي العطاءات والدراسة لا يحل محل خطوتهما', () => {
  const p = withLog(tender(), entry('returnedFromReview', 1, { branch: 'reduction' }));
  assert.equal(returnedNotice(p), 'أعادت لجنة المصادقة على الإحالة التوصية: التفاوض لتخفيض الأسعار');
  assert.equal(stageStep(p, 'study')!.kind, 'stageDone');
  assert.equal(returnedNotice(withLog(p, entry('reviewCommittee'))), null);
});

const reduce = (p: TenderProject, id: string): TenderProject => {
  let saved: TenderProject | undefined;
  assert.equal(createReducedOfferHandlers(p, x => { saved = x; }).handleReceiveReducedOffer(id, {}), null);
  return saved!;
};
const restore = (p: TenderProject, id: string): TenderProject => {
  let saved: TenderProject | undefined;
  assert.equal(createReducedOfferHandlers(p, x => { saved = x; }).handleRestorePreviousOffer(id), null);
  return saved!;
};

test('دورتان: الإعادة للتخفيض ثم الاستلام ثم الاختيار، ولا يُكرر طلب الاستلام', () => {
  const returned = withLog(tender(), entry('returnedFromReview', 1, { branch: 'reduction' }));
  const first = nextStep(returned)!;
  assert.deepEqual(first.actions, [{ label: 'استلام العرض المخفّض', target: 'reducedOffer' }]);
  const winner = returned.bidders[0].id;
  const received = reduce(returned, winner);
  assert.equal(nextStep(received)!.kind, 'bids');
  const entered = { ...received, bidders: received.bidders.map((b, i) => i === 0 ? priced(b, 800, { status: 'recommended' }) : b) };
  assert.match(nextStep(entered)!.text, /^دُقّق العرض المخفّض واختارت اللجنة «مجهز 1»/);
  assert.deepEqual(nextStep(entered)!.actions.map(a => a.target), ['status']);
  // الدورة الثانية: إعادة أحدث من الاستلام تطلب استلاماً جديداً
  const again = withLog(entered, ...entered.statusLog!, { ...entry('returnedFromReview', 2, { branch: 'reduction' }), recordedAt: new Date(Date.now() + 60000).toISOString() });
  assert.equal(nextStep(again)!.actions[0].target, 'reducedOffer');
});

test('استلام عرض غير الفائز يلغي الاختيار ومبرره، والعودة تعيدهما', () => {
  const base = { ...tender([900, 950], 1), awardJustification: undefined as TenderProject['awardJustification'] };
  base.awardJustification = { bidderId: base.bidders[1].id, text: 'مبرر مخترع' };
  const [a, b] = base.bidders;
  const received = reduce(base, a.id);
  assert.equal(received.bidders[1].status, 'pending');
  assert.equal(received.awardJustification, undefined);
  assert.deepEqual(received.bidders[0].previousOffers![0].clearedChoice, { bidderId: b.id, status: 'recommended', awardJustification: 'مبرر مخترع' });
  assert.equal(received.auditLogs.length, 1);
  assert.match(received.auditLogs[0].details, /وأُلغي اختيار \(مجهز 2\)/);
  // التنظيف عند التحميل يبقي الحقل، ويحذف الفاسد منه بلا قيد
  const stored = JSON.parse(JSON.stringify(received)) as TenderProject;
  assert.equal(sanitizePreviousOffers(stored), stored);
  const bad = JSON.parse(JSON.stringify(received)) as TenderProject;
  bad.bidders[0].previousOffers![0].clearedChoice = { bidderId: b.id, status: 'pending' as never };
  assert.equal(sanitizePreviousOffers(bad).bidders[0].previousOffers![0].clearedChoice, undefined);

  const back = restore(received, a.id);
  assert.equal(back.bidders[1].status, 'recommended');
  assert.deepEqual(back.awardJustification, base.awardJustification);
  // اختير المستلم بعرضه المخفّض ثم عاد إلى السابق: يعود الفائز الأول
  const own = { ...received, bidders: [{ ...received.bidders[0], status: 'recommended' as const }, received.bidders[1]] };
  assert.deepEqual(restore(own, a.id).bidders.map(x => x.status), ['pending', 'recommended']);
  // اختير ثالث بعد الاستلام: لا يعود مختاران
  const three = tender([900, 950, 960], 1);
  const got = reduce(three, three.bidders[0].id);
  const chosenThird = { ...got, bidders: got.bidders.map((x, i) => i === 2 ? { ...x, status: 'recommended' as const } : x) };
  assert.deepEqual(restore(chosenThird, three.bidders[0].id).bidders.map(x => x.status), ['pending', 'pending', 'recommended']);
});

test('تنبيه تغيّر التوصية بعد موقف مرفوع: استلام ثم اختيار لاحقان فقط', () => {
  const choice = (h: number) => ({ id: `l${h}`, timestamp: at(h), userName: 'م', action: 'تحديث حالة العطاء', details: 'x إلى (recommended)' });
  const receive = (h: number) => ({ id: `r${h}`, timestamp: at(h), userName: 'م', action: RECEIVE_REDUCED_ACTION, details: 'x', bidderId: 'x' });
  const p = withLog(tender(), entry('reviewCommittee', 2));
  assert.equal(statusLag({ ...p, auditLogs: [choice(3)] }), null, 'طلبية قديمة اختير فيها بعد الموقف بلا استلام');
  assert.equal(statusLag({ ...p, auditLogs: [choice(4), receive(3)] })?.text, 'تغيّرت التوصية بعد تسجيل هذا الموقف: حدّث الموقف');
  assert.equal(statusLag({ ...p, auditLogs: [receive(3), choice(1)] }), null);
  assert.equal(statusLag({ ...withLog(p, entry('audit', 2)), auditLogs: [choice(4), receive(3)] }), null);
});

test('النفاذية: تختفي بالخروج وتعود بالإعادة', () => {
  const p = { ...tender(), closingDate: '2026-01-01' };
  const q = { ...p, bidders: p.bidders.map(b => ({ ...b, validityDays: 100 })) };
  assert.equal(validityAlert(withLog(q, entry('reviewApproved')), '2026-04-01'), null);
  assert.ok(validityAlert(withLog(q, entry('reviewApproved', 1), entry('returnedFromReview', 2)), '2026-04-01'));
});

test('مسار التحليل بعد الإعادة: المعاينة منجزة وقرار المراجعة حالي', () => {
  const steps = analysisPath(withLog(tender(), entry('returnedFromReview'))).flatMap(s => s.steps);
  assert.deepEqual(steps.slice(-2).map(s => [s.text, s.state]), [['معاينة المحضر وطباعته', 'done'], ['قرار لجنة المصادقة على الإحالة', 'current']]);
});

test('القفل: المصادقة لا تُقفل ولو عادت علامة', () => {
  const p = tender();
  const flagged = { ...p, bidders: p.bidders.map((b, i) => i ? { ...b, items: b.items.map(it => ({ ...it, hasMathError: true })) } : b) };
  assert.equal(stageGate(withLog(flagged, entry('reviewApproved')), 'report').open, true);
});

test('المرحلتان: الترتيبان والفروع واللجنة والنص', () => {
  const i = STAGE_ORDER.indexOf('reviewCommittee');
  assert.deepEqual(STAGE_ORDER.slice(i, i + 4), ['reviewCommittee', 'returnedFromReview', 'reviewApproved', 'referralPending']);
  assert.deepEqual(REFERRAL_FIRST_ORDER.slice(0, 7), ['referred', 'referralPending', 'sentToContracts', 'reviewApproved', 'returnedFromReview', 'reviewCommittee', 'returnedFromAudit']);
  assert.deepEqual(branchesOf('returnedFromReview'), ['reduction', 'restudy', 'completion', 'otherReturn']);
  assert.deepEqual(branchesOf('reviewApproved'), []);
  assert.equal(statusText({ stage: 'reviewCommittee' }), 'لدى لجنة المصادقة على الإحالة');
  assert.equal(statusText({ stage: 'reviewCommittee', committee: 'sub' }), 'لدى اللجنة الفرعية للمصادقة على الإحالة');
  assert.equal(statusText({ stage: 'returnedFromReview', committee: 'central', branch: 'completion' }), 'معادة من اللجنة المركزية للمصادقة على الإحالة: استكمال البيانات أو الوثائق');
  assert.equal(statusText({ stage: 'reviewApproved', committee: 'sub' }), 'صادقت اللجنة الفرعية على التوصية');
  assert.equal(validateStatusEntry({ stage: 'returnedFromReview' }), 'اختر سبب الإعادة');
  assert.equal(validateStatusEntry({ stage: 'returnedFromReview', branch: 'otherReturn' }), 'اكتب سبب الإعادة');
  assert.equal(validateStatusEntry({ stage: 'returnedFromReview', branch: 'reduction' }), null);
});

test('حقل اللجنة: يبقى بعد التحميل، ويُحذف الفاسد وما لا يخص مرحلته', () => {
  const good = [entry('reviewApproved', 1, { committee: 'central' }), entry('returnedFromReview', 2)];
  assert.deepEqual(sanitizeStatusLog(good), good);
  assert.equal(sanitizeStatusLog(good)[0], good[0]);
  const bad = sanitizeStatusLog([entry('audit', 1, { committee: 'sub' }), entry('reviewCommittee', 2, { committee: 'x' as never })]);
  assert.ok(bad.every(e => e.committee === undefined));
  const [order] = normalizeStatusOrders([{ id: 'o', title: 'ط', statusLog: good }]);
  assert.equal(order.statusLog[0].committee, 'central');
  const added = applyStatusAdd([], { stage: 'reviewCommittee', committee: 'sub' });
  assert.ok('log' in added && added.log[0].committee === 'sub');
  const edited = applyStatusEdit((added as { log: StatusEntry[] }).log, (added as { log: StatusEntry[] }).log[0].id, { stage: 'audit', committee: 'sub' });
  assert.ok('log' in edited && !('committee' in edited.log[0]));
  const rows = statusSheetRows([withLog(tender(), entry('returnedFromReview', 1, { branch: 'reduction', committee: 'sub' }))]);
  assert.deepEqual([rows[0].tone, rows[0].action], ['returned', 'معادة من اللجنة الفرعية للمصادقة على الإحالة: التفاوض لتخفيض الأسعار']);
});

const reasonOf = (p: TenderProject): string | null => {
  const v = referralSettlement(p);
  return v === null ? null : v.settled ? 'حُسمت' : v.reason;
};

test('حسم الإحالة: كل مرحلة وسببها، وما لا يُعرض فيه شيء', () => {
  const p = tender();
  const of = (stage: StatusStage, extra: Partial<StatusEntry> = {}) => reasonOf(withLog(p, entry(stage, 1, extra)));
  assert.equal(reasonOf(p), null);
  assert.equal(of('referred'), 'حُسمت');
  assert.equal(of('sentToContracts'), 'حُسمت');
  assert.equal(of('reviewApproved'), 'حُسمت');
  assert.equal(of('analysis', { branch: 'technical' }), 'قيد التحليل: بانتظار نتيجة التحليل الفني من الجهة الطالبة');
  assert.equal(of('awaitingBidders', { customText: 'عن المبادرات' }), 'بانتظار إجابة الشركات — عن المبادرات');
  assert.equal(of('audit'), 'لدى قسم الرقابة والتدقيق الداخلي');
  assert.equal(of('returnedFromAudit'), 'معادة من التدقيق إلى اللجنة');
  assert.equal(of('reviewCommittee', { committee: 'central', customText: 'نقص توقيع' }), 'بانتظار قرار اللجنة المركزية، لتجاوز صلاحية لجنة التشكيل — نقص توقيع');
  assert.equal(of('reviewCommittee', { branch: 'negotiation' }), 'قيد التفاوض');
  assert.equal(of('returnedFromReview', { branch: 'reduction', customText: 'إلى الكلفة' }), 'التفاوض لتخفيض الأسعار — إلى الكلفة');
  assert.equal(of('referralPending'), 'لم يُسجَّل قرار لجنة المصادقة على الإحالة');
  assert.equal(of('readvertise'), null);
  assert.equal(of('other', { customText: 'ملغاة' }), null);
  assert.equal(of('future' as StatusStage), null);
  // المصادقة بلا ترسية مختارة
  assert.equal(reasonOf(withLog(tender([900, 950], null), entry('reviewApproved'))), 'تمت المصادقة على التوصية ولم تتم الإحالة');
  assert.equal(reasonOf(withLog(tender([900, 950], null), entry('reviewApproved'), entry('referralPending', 2))), 'تمت المصادقة على التوصية ولم تتم الإحالة');
});

test('حسم الإحالة: الطلبية بلا تحليل على سجلها وحده، وعمود الكشف وExcel', () => {
  const order = (id: string, n: string, stage: StatusStage) => ({ id, referenceNumber: n, title: 'ط', statusLog: [entry(stage)], updatedAt: at(1) });
  assert.deepEqual(referralSettlement(order('o', '1', 'reviewApproved')), { settled: true });
  assert.deepEqual(referralSettlement(order('o', '1', 'audit')), { settled: false, reason: 'لدى قسم الرقابة والتدقيق الداخلي' });
  const rows = statusSheetRows([], [order('a', '1 / 26 / 1', 'referred'), order('b', '2 / 26 / 1', 'audit'), order('c', '3 / 26 / 1', 'readvertise')]);
  assert.deepEqual(rows.map(r => r.settlement), ['حُسمت', 'لم تُحسم', '']);
  assert.ok(defaultStatusColumns(rows).includes('settlement'));
  assert.ok(!defaultStatusColumns([rows[2]]).includes('settlement'));
  const ws = Object.values(buildStatusSheetWorkbook(rows, '2026-01-02', ['settlement']).Sheets)[0];
  const cells = Object.entries(ws).filter(([k]) => !k.startsWith('!')).map(([, c]) => (c as { v: unknown }).v);
  for (const v of ['حسم الإحالة', 'حُسمت', 'لم تُحسم']) assert.ok(cells.includes(v), v);
});

test('المصادقة لا تسري بعد عرض مخفّض لاحق، والإحالة لا تتأثر، والقفل كما هو', () => {
  const approved = withLog(tender(), entry('reviewApproved'));
  const chooseAgain = (p: TenderProject): TenderProject => ({ ...p, bidders: p.bidders.map((b, i) => i === 0 ? priced(b, 800, { status: 'recommended' }) : b) });
  const after = chooseAgain(reduce(approved, approved.bidders[0].id));
  assert.equal(reviewDecided(after), false);
  assert.equal(report(after), 'current');
  assert.equal(reportLeftCommittee(after), true);
  assert.equal(reasonOf(after), 'تغيّرت التوصية بعد المصادقة');
  assert.equal(nextStep(after)!.text, 'تغيّرت التوصية بعد مصادقة لجنة المصادقة على الإحالة. حدّث الموقف عند إعادة رفعها');
  assert.deepEqual(nextStep(after)!.actions.map(a => a.target), ['status']);
  assert.equal(statusLag(after), null);
  const pending = withLog(after, ...approved.statusLog!, entry('referralPending', 2));
  assert.equal(reviewDecided(pending), false);
  assert.match(nextStep(pending)!.text, /^تغيّرت التوصية بعد مصادقة/);
  for (const stage of ['referred', 'sentToContracts'] as const) {
    const done = withLog(after, ...approved.statusLog!, entry(stage, 2));
    assert.equal(reviewDecided(done), true);
    assert.equal(reasonOf(done), 'حُسمت');
  }
  // مصادقة أحدث من الاستلام تسري
  const later = { ...entry('reviewApproved', 2), recordedAt: new Date(Date.now() + 60000).toISOString() };
  assert.equal(reviewDecided(withLog(after, ...approved.statusLog!, later)), true);
});

test('العودة لا تعيد الاختيار الملغى إن استلم مجهز ثالث بعد الاستلام', async () => {
  const p = tender([900, 950, 960], 1);
  const [a, , c] = p.bidders;
  const first = reduce(p, a.id);
  // وقت الاستلام الثاني أحدث يقيناً
  await new Promise(r => setTimeout(r, 5));
  const second = reduce(first, c.id);
  assert.deepEqual(restore(second, a.id).bidders.map(x => x.status), ['pending', 'pending', 'pending']);
  assert.equal(restore(first, a.id).bidders[1].status, 'recommended');
});

test('العودة لا تعيد المستعاد نفسه موصى به إن استلم مجهز آخر بعده', async () => {
  const p = tender([900, 950, 960], 0);
  const [a, , c] = p.bidders;
  const first = reduce(p, a.id);
  await new Promise(r => setTimeout(r, 5));
  const second = reduce(first, c.id);
  assert.deepEqual(restore(second, a.id).bidders.map(x => x.status), ['pending', 'pending', 'pending']);
  assert.equal(restore(first, a.id).bidders[0].status, 'recommended');
});

test('المصطلحات: نص كل مرحلة بالحالات الثلاث للجنة', () => {
  const texts = (stage: StatusStage) => ([undefined, 'sub', 'central'] as const).map(committee => statusText({ stage, committee }));
  assert.deepEqual(texts('reviewCommittee'), ['لدى لجنة المصادقة على الإحالة', 'لدى اللجنة الفرعية للمصادقة على الإحالة', 'رُفعت إلى اللجنة المركزية للمصادقة على الإحالة']);
  assert.deepEqual(texts('returnedFromReview'), ['معادة من لجنة المصادقة على الإحالة', 'معادة من اللجنة الفرعية للمصادقة على الإحالة', 'معادة من اللجنة المركزية للمصادقة على الإحالة']);
  assert.deepEqual(texts('reviewApproved'), ['تمت المصادقة على التوصية', 'صادقت اللجنة الفرعية على التوصية', 'صادقت اللجنة المركزية على التوصية']);
  assert.match(nextStep(withLog(tender(), entry('reviewApproved', 1, { committee: 'sub' })))!.text, /^صادقت اللجنة الفرعية على التوصية\. /);
});

test('المصطلحات: لا «لجنة المراجعة» في src', () => {
  const files = (readdirSync('src', { recursive: true }) as string[]).filter(f => /\.tsx?$/.test(f) && !f.endsWith('changelog.ts'));
  assert.ok(files.length > 50);
  assert.deepEqual(files.filter(f => readFileSync(`src/${f}`, 'utf8').includes('لجنة المراجعة')), []);
});

test('التفصيل يُفصل بشرطة مع التدقيق والمصادقة والإعادة، وبمسافة مع غيرها', () => {
  const of = (stage: StatusStage, extra: Partial<StatusEntry> = {}) => statusText({ stage, customText: 'تفصيل', ...extra });
  assert.equal(of('audit'), 'لدى قسم الرقابة والتدقيق الداخلي — تفصيل');
  assert.equal(of('returnedFromAudit'), 'معادة من التدقيق إلى اللجنة — تفصيل');
  assert.equal(of('reviewCommittee'), 'لدى لجنة المصادقة على الإحالة — تفصيل');
  assert.equal(of('returnedFromReview', { branch: 'completion' }), 'معادة من لجنة المصادقة على الإحالة: استكمال البيانات أو الوثائق — تفصيل');
  assert.equal(of('awaitingBidders'), 'بانتظار إجابة الشركات تفصيل');
  // لا تتكرر الشرطة في سبب عدم الحسم
  const v = referralSettlement(withLog(tender(), entry('returnedFromReview', 1, { customText: 'تفصيل' })));
  assert.deepEqual(v, { settled: false, reason: 'معادة من لجنة المصادقة على الإحالة — تفصيل' });
});

test('خلية الحسم في الكشف: السبب معها حين لا يُفهم من الإجراء، وبلا تفصيله', () => {
  const cell = (p: TenderProject) => { const r = statusSheetRows([p])[0]; return [r.settlement, r.settlementHasReason]; };
  assert.deepEqual(cell(withLog(tender(), entry('referralPending', 1, { customText: 'مجهز 1' }))), ['لم تُحسم: لم يُسجَّل قرار لجنة المصادقة على الإحالة', true]);
  assert.deepEqual(cell(withLog(tender([900, 950], null), entry('reviewApproved'))), ['لم تُحسم: تمت المصادقة على التوصية ولم تتم الإحالة', true]);
  const approved = withLog(tender(), entry('reviewApproved'));
  assert.deepEqual(cell(reduce(approved, approved.bidders[0].id)), ['لم تُحسم: تغيّرت التوصية بعد المصادقة', true]);
  assert.deepEqual(cell(withLog(tender(), entry('audit'))), ['لم تُحسم', false]);
  assert.deepEqual(cell(withLog(tender(), entry('referred'))), ['حُسمت', false]);
});

const ENTITY = 'وزارة الاختبار';
const SUB_OF = 'لجنة المصادقة على الإحالة لوزارة الاختبار';

test('مسار المصادقة: اللام واسم اللجنة', () => {
  assert.equal(withLam('الشركة'), 'للشركة');
  assert.equal(withLam('اللجنة'), 'للجنة');
  assert.equal(withLam(ENTITY), 'لوزارة الاختبار');
  assert.equal(withLam('شركة الاختبار'), 'لشركة الاختبار');
  assert.equal(withLam('Test Co'), 'لـ (Test Co)');
  assert.equal(reviewCommitteeName('sub', ` ${ENTITY} `), SUB_OF);
  assert.equal(reviewCommitteeName('sub', '  '), 'اللجنة الفرعية للمصادقة على الإحالة');
  assert.equal(reviewCommitteeName('central', ENTITY), 'اللجنة المركزية للمصادقة على الإحالة');
  assert.equal(reviewCommitteeName(undefined, ENTITY), 'لجنة المصادقة على الإحالة');
  assert.equal(approvalText('sub', ENTITY), `صادقت ${SUB_OF} على التوصية`);
  assert.equal(approvalText('sub'), 'صادقت اللجنة الفرعية على التوصية');
  assert.equal(approvalText('central', ENTITY), 'صادقت اللجنة المركزية على التوصية');
});

test('مسار المصادقة: النصوص الثلاثة لكل مرحلة مع الجهة وبدونها', () => {
  const cases: [StatusStage, string, string][] = [
    ['reviewCommittee', `لدى ${SUB_OF}`, 'لدى اللجنة الفرعية للمصادقة على الإحالة'],
    ['returnedFromReview', `معادة من ${SUB_OF}`, 'معادة من اللجنة الفرعية للمصادقة على الإحالة'],
    ['reviewApproved', `صادقت ${SUB_OF} على التوصية`, 'صادقت اللجنة الفرعية على التوصية']
  ];
  for (const [stage, named, plain] of cases) {
    const e = entry(stage, 1, { committee: 'sub' });
    assert.deepEqual([statusText(e, ENTITY), statusLine(e, ENTITY), statusBadgeText([e], ENTITY)], [named, named, `الموقف: ${named}`]);
    assert.deepEqual([statusText(e), statusLine(e), statusBadgeText([e])], [plain, plain, `الموقف: ${plain}`]);
  }
  assert.equal(statusText(entry('reviewCommittee', 1, { committee: 'central', branch: 'negotiation', customText: 'تفصيل' }), ENTITY),
    'رُفعت إلى اللجنة المركزية للمصادقة على الإحالة: قيد التفاوض — تفصيل');
});

test('مسار المصادقة: الكشف بجهة المناقصة، والطلبية بلا تحليل على النص العام', () => {
  const t = { ...withLog(tender(), entry('reviewCommittee', 1, { committee: 'sub' })), referenceNumber: '1 / 26 / 1', entityName: ENTITY };
  const older = { ...withLog(tender(), entry('reviewApproved', 1, { committee: 'sub' })), referenceNumber: '1 / 26 / 1', entityName: ENTITY, updatedAt: at(0) };
  const order = { id: 'o', referenceNumber: '2 / 26 / 1', title: 'ط', statusLog: [entry('reviewCommittee', 1, { committee: 'sub' })], createdAt: at(1), updatedAt: at(1) };
  const rows = statusSheetRows([{ ...t, updatedAt: at(9) }, older], [order]);
  assert.equal(rows[0].action, `لدى ${SUB_OF}`);
  assert.equal(rows[0].previous[0].text, `السابق: صادقت ${SUB_OF} على التوصية`);
  assert.equal(rows[1].action, 'لدى اللجنة الفرعية للمصادقة على الإحالة');
});

test('مسار المصادقة: افتراضي اللجنة والتذكير', () => {
  assert.equal(defaultCommittee([]), 'sub');
  assert.equal(defaultCommittee([entry('reviewCommittee', 1, { committee: 'central' }), entry('audit', 2), entry('returnedFromReview', 3)]), 'central');
  assert.equal(defaultCommittee([entry('reviewCommittee', 1, { committee: 'central' }), entry('reviewApproved', 2, { committee: 'sub' })]), 'sub');
  // تعديل موقف سابق للرفع إلى المركزية: لا يأخذ لجنة ما بعده
  const first = entry('audit', 1);
  assert.equal(defaultCommittee([first, entry('reviewCommittee', 2, { committee: 'central' })], first.id), 'sub');
  const central = entry('reviewCommittee', 2, { committee: 'central' });
  assert.equal(centralWithoutSub([], 'reviewCommittee', 'central'), true);
  assert.equal(centralWithoutSub([central], 'reviewCommittee', 'central'), true);
  assert.equal(centralWithoutSub([], 'reviewCommittee', 'sub'), false);
  assert.equal(centralWithoutSub([], 'reviewApproved', 'central'), false);
  for (const committee of ['sub', undefined] as const) {
    assert.equal(centralWithoutSub([entry('reviewApproved', 1, { committee })], 'reviewCommittee', 'central'), false);
  }
  // عند التعديل يُنظر فيما قبل الإدخال المعدَّل وحده
  const later = entry('reviewApproved', 3, { committee: 'sub' });
  assert.equal(centralWithoutSub([central, later], 'reviewCommittee', 'central', central.id), true);
  assert.equal(centralWithoutSub([entry('reviewApproved', 1, { committee: 'sub' }), central], 'reviewCommittee', 'central', central.id), false);
  assert.ok(centralHint(ENTITY).startsWith(`تُحال التوصية أولاً إلى ${SUB_OF}، `));
});

test('مسار المصادقة: مصادقة التشكيل ثم المركزية لا تحسم إلا بقرار المركزية', () => {
  const base = tender();
  const first = entry('reviewApproved', 1, { committee: 'sub' });
  const sent = entry('reviewCommittee', 2, { committee: 'central' });
  const waiting = withLog(base, first, sent);
  assert.equal(reviewDecided(waiting), false);
  assert.deepEqual(referralSettlement(waiting), { settled: false, reason: 'بانتظار قرار اللجنة المركزية، لتجاوز صلاحية لجنة التشكيل' });
  assert.match(nextStep(waiting)!.text, /^بانتظار قرار اللجنة المركزية/);
  const done = withLog(base, first, sent, entry('reviewApproved', 3, { committee: 'central' }));
  assert.equal(reviewDecided(done), true);
  assert.deepEqual(referralSettlement(done), { settled: true });
});

