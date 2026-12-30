// مناقصة لم ترد فيها عطاءات (المادة 20/ثانياً): العدد المستلم صفر صراحةً (بعد 1.32.7، لم تُصدر)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject } from '../src/utils/storageService';
import { noBidsReceived, bidCountsLabel, tenderDetailParts, registeredBiddersCount, biddersBlockingNoBids } from '../src/utils/tenderDetails';
import { analysisPath } from '../src/utils/analysisPath';
import { buildRecommendation } from '../src/utils/recommendation';
import { recommendationPieces } from '../src/utils/recommendationText';
import { stageStates, nextStep, stageStep } from '../src/utils/tenderPath';
import { stageGuidance } from '../src/utils/stageGuidance';
import { noBidsStatusPreset } from '../src/utils/statusPreset';
import { bidCountGap } from '../src/utils/bidCountGap';
import type { Bidder, TenderProject } from '../src/types/tender';

const priced = (id: string, amount: number): Bidder => {
  const c = calculateBOQMetrics([{ itemNo: 1, description: 'أ', quantity: 1, estimatedTotal: 1000, bidderTotal: amount }], 20);
  return { id, name: 'ش' + id, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status: 'pending' };
};
const tender = (extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: [], receivedBidsCount: 0 }),
  ...extra
});
const status = (stage: string) => ({ id: 's', stage: stage as never, memoDate: '2026-12-01', recordedAt: '2026-12-01T10:00:00Z' });

test('noBidsReceived: الصفر الصريح بلا مبالغ فقط', () => {
  assert.equal(noBidsReceived(tender()), true);
  assert.equal(noBidsReceived(tender({ receivedBidsCount: undefined })), false);
  assert.equal(noBidsReceived(tender({ receivedBidsCount: 2 })), false);
  const withBid = tender();
  withBid.bidders = [priced('A', 900)];
  assert.equal(noBidsReceived(withBid), false);
  assert.equal(bidCountGap(tender()), null);
  assert.equal(bidCountsLabel(tender()), 'العطاءات: لم ترد عطاءات');
  assert.ok(tenderDetailParts(tender()).some(p => p.includes('(0)')));
});

test('createNewTenderProject يخزّن الصفر والجهة المستفيدة', () => {
  const p = createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: [], receivedBidsCount: 0, beneficiaryEntity: '  دائرة  ' });
  assert.equal(p.receivedBidsCount, 0);
  assert.equal(p.beneficiaryEntity, 'دائرة');
  const q = createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: [], beneficiaryEntity: ' ' });
  assert.equal('beneficiaryEntity' in q, false);
  assert.equal('receivedBidsCount' in q, false);
});

test('التوصية: إعادة إعلان لعدم ورود عطاءات حتى بلا كلفة تخمينية', () => {
  const rec = buildRecommendation(tender());
  assert.equal(rec.kind, 'retender');
  assert.equal(rec.retenderReason, 'no-bids');
  const p = recommendationPieces(tender({ announcementNo: 1 }), tender().bidders[0]);
  assert.ok(p.systemText.includes('لم يرد أي عطاء'));
  assert.ok(p.systemText.includes('توصي لجنة التحليل بإعادة الإعلان (للمرة الثانية) وذلك لعدم ورود عطاءات'));
  assert.ok(p.systemText.includes('المادة (20)/ثانياً'));
  const second = recommendationPieces(tender({ announcementNo: 2 }), tender().bidders[0]);
  assert.ok(second.systemText.includes('بإعادة الإعلان (للمرة الثالثة) وذلك لعدم ورود عطاءات'));
  const unset = recommendationPieces(tender({ announcementNo: undefined }), tender().bidders[0]);
  assert.ok(unset.systemText.includes('بإعادة الإعلان وذلك لعدم ورود عطاءات') && !unset.systemText.includes('للمرة'));
  assert.deepEqual(p.legalKeys, ['art20_2']);
  const third = recommendationPieces(tender({ announcementNo: 3 }), tender().bidders[0]);
  assert.ok(third.legalKeys.includes('art20_2') && third.legalKeys.includes('ann2_3_7'));
});

test('المراحل والخطوة التالية', () => {
  assert.deepEqual(stageStates(tender()), { bids: 'done', study: 'done', report: 'current' });
  const step = nextStep(tender());
  assert.equal(step?.kind, 'report');
  assert.ok(step!.text.includes('لم ترد عطاءات') && step!.text.includes('إعادة إعلان'));
  assert.equal(step!.actions.length, 0);
  const done = tender({ statusLog: [status('readvertise')] });
  assert.equal(stageStates(done).report, 'done');
  assert.equal(nextStep(done), null);
  assert.equal(stageStates(tender({ statusLog: [status('analysis')] })).report, 'current');
  assert.equal(stageStep(tender(), 'bids')?.actions[0].target, 'study');
  assert.equal(stageStep(tender(), 'study')?.actions[0].target, 'report');
  assert.equal(stageStep(tender(), 'report')?.kind, 'report');
});

test('ما تقرره التعليمات: art20_2 في الدراسة، وبلا سطر العطاء الواحد في العطاءات', () => {
  assert.deepEqual(stageGuidance(tender(), 'study').map(g => g.key), ['art20_2']);
  assert.deepEqual(stageGuidance(tender({ announcementNo: 3 }), 'study').map(g => g.key), ['art20_2', 'ann2_3_7']);
  assert.equal(stageGuidance(tender({ announcementNo: 1 }), 'bids').length, 0);
});

test('مسبق الموقف: إعادة إعلان بملاحظة «لم ترد عروض» ما لم يكن آخر موقف كذلك', () => {
  const pre = noBidsStatusPreset(tender(), '2026-12-15');
  assert.deepEqual(pre && { stage: pre.stage, note: pre.note, memoDate: pre.memoDate, customText: pre.customText },
    { stage: 'readvertise', note: 'لم ترد عروض', memoDate: '2026-12-15', customText: '' });
  assert.equal(noBidsStatusPreset(tender({ statusLog: [status('readvertise')] })), undefined);
  assert.ok(noBidsStatusPreset(tender({ statusLog: [status('analysis')] })));
  assert.equal(noBidsStatusPreset(tender({ receivedBidsCount: 2 })), undefined);
});

// مراجعة Codex على 5f991c5: مجهز له مبالغ أو مستبعد قبل التحليل يعني أن عطاءً ورد. أما المجهز الفارغ الذي لم يُمسّ فالصفر
// الصريح قول اللجنة، أياً كان اسمه (أسامة 2026-12-15: مناقصة 9015 فيها مجهز سمّاه «لا توجد عروض» فرُفض الصفر)
test('noBidsReceived: مجهز مستبعد أو ذو مبالغ يمنعه، والفارغ المسمّى لا يمنعه', () => {
  const named = tender();
  named.bidders = [{ ...named.bidders[0], name: 'لا توجد عروض' }];
  assert.equal(noBidsReceived(named), true);
  assert.equal(biddersBlockingNoBids(named), 0);
  assert.equal(registeredBiddersCount(named), 1);
  assert.equal(stageStates(named).bids, 'done');
  assert.equal(buildRecommendation(named).kind, 'retender');
  const excluded = tender();
  excluded.bidders = [{ ...excluded.bidders[0], status: 'disqualified' }];
  assert.equal(noBidsReceived(excluded), false);
  assert.equal(biddersBlockingNoBids(excluded), 1);
  const withBid = tender();
  withBid.bidders = [priced('A', 900)];
  assert.equal(biddersBlockingNoBids(withBid), 1);
  assert.equal(registeredBiddersCount(tender()), 0);
});

test('analysisPath: موقف «قيد التحليل» لا يُنهي خطوة المحضر، و«إعادة إعلان» يُنهيها', () => {
  const steps = (p: TenderProject) => analysisPath(p).flatMap(s => s.steps);
  const analysing = tender({ statusLog: [status('analysis')] });
  assert.equal(steps(analysing).at(-2)?.state, 'current');
  assert.equal(steps(analysing).at(-1)?.state, 'pending');
  assert.equal(stageStates(analysing).report, 'current');
  const done = tender({ statusLog: [status('readvertise')] });
  assert.ok(steps(done).every(s => s.state === 'done'));
});
