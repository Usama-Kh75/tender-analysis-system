// عطاء واحد في الإعلان الأول (المادة 20/ثانياً، قرار أسامة 2026-12-15): التوصية إعادة الإعلان، ولا يُكشف سعره
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject } from '../src/utils/storageService';
import { singleBidFirstAnnouncement, withoutAnalysis, noBidsReceived, bidCountsLabel, tenderDetailParts } from '../src/utils/tenderDetails';
import { buildRecommendation } from '../src/utils/recommendation';
import { recommendationPieces } from '../src/utils/recommendationText';
import { stageStates, stageStep, nextStep, tenderPath } from '../src/utils/tenderPath';
import { analysisPath } from '../src/utils/analysisPath';
import { stageGuidance } from '../src/utils/stageGuidance';
import { noBidsStatusPreset } from '../src/utils/statusPreset';
import type { Bidder, TenderProject } from '../src/types/tender';

const priced = (id: string, amount: number): Bidder => {
  const c = calculateBOQMetrics([{ itemNo: 1, description: 'أ', quantity: 1, estimatedTotal: 1000, bidderTotal: amount }], 20);
  return { id, name: 'شركة ' + id, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status: 'pending' };
};
const tender = (extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: [], receivedBidsCount: 1 }),
  announcementNo: 1,
  ...extra
});

test('الشرط: مستلم واحد صراحةً في الإعلان الأول وبأي أسلوب عدا العرض الوحيد', () => {
  assert.equal(singleBidFirstAnnouncement(tender()), true);
  for (const t of ['general', 'limited', 'twoStage', 'direct'] as const) {
    assert.equal(singleBidFirstAnnouncement(tender({ invitationType: t })), true, t);
  }
  assert.equal(singleBidFirstAnnouncement(tender({ invitationType: 'singleSource' })), false);
  assert.equal(singleBidFirstAnnouncement(tender({ announcementNo: 2 })), false);
  assert.equal(singleBidFirstAnnouncement(tender({ announcementNo: undefined })), false);
  assert.equal(singleBidFirstAnnouncement(tender({ receivedBidsCount: undefined })), false);
  assert.equal(singleBidFirstAnnouncement(tender({ receivedBidsCount: 2 })), false);
  assert.equal(noBidsReceived(tender()), false);
  assert.equal(withoutAnalysis(tender()), true);
});

test('مجهزان مسجّلان مع العدد 1: لا تُفعَّل (العدد لا يطابق الواقع)', () => {
  const p = tender();
  p.bidders = [priced('A', 900), priced('B', 950)];
  assert.equal(singleBidFirstAnnouncement(p), false);
});

test('مجهز واحد مسجّل بمبالغ: تُفعَّل ولا تُعدّ مبالغه في المسار', () => {
  const p = tender({ invitationType: 'general' });
  p.bidders = [priced('A', 900)];
  assert.equal(singleBidFirstAnnouncement(p), true);
  assert.equal(tenderPath(p).bids.entered, 0);
  assert.equal(tenderPath(p).audit.pending, 0);
  const rec = buildRecommendation(p);
  assert.equal(rec.kind, 'retender');
  assert.equal(rec.retenderReason, 'single-bid');
  assert.deepEqual(rec.eligible, []);
});

test('العرض الوحيد (احتكاري): التحليل كما هو لا إعادة إعلان', () => {
  const p = tender({ invitationType: 'singleSource' });
  p.bidders = [priced('A', 900)];
  assert.notEqual(buildRecommendation(p).retenderReason, 'single-bid');
  assert.equal(withoutAnalysis(p), false);
});

test('التوصية ونصها ومفتاحها القانوني', () => {
  const p = tender();
  const rec = buildRecommendation(p);
  assert.equal(rec.kind, 'retender');
  assert.equal(rec.retenderReason, 'single-bid');
  const t = recommendationPieces(p, p.bidders[0]);
  assert.ok(t.systemText.includes('ورد عطاء واحد فقط في الإعلان الأول'));
  assert.ok(t.systemText.includes('المادة (20)/ثانياً'));
  assert.ok(!t.systemText.includes('السعر') && !t.systemText.includes('مبلغ'));
  assert.deepEqual(t.legalKeys, ['art20_2']);
});

test('المراحل والخطوات والمسار', () => {
  const p = tender();
  assert.deepEqual(stageStates(p), { bids: 'done', study: 'done', report: 'current' });
  assert.ok(stageStep(p, 'bids')?.text.includes('ورد عطاء واحد في الإعلان الأول'));
  assert.ok(stageStep(p, 'study')?.text.includes('لورود عطاء واحد'));
  assert.ok(nextStep(p)?.text.includes('ورد عطاء واحد'));
  const steps = analysisPath(p).flatMap(s => s.steps.map(x => x.text));
  assert.ok(steps.some(t => t.includes('عطاء واحد (1) في الإعلان الأول')));
  assert.ok(steps.some(t => t.includes('لورود عطاء واحد')));
});

test('العرض: ملصق الأعداد وتفاصيل المناقصة والتلميح وموقف الإعادة الجاهز', () => {
  const p = tender();
  assert.equal(bidCountsLabel(p), 'العطاءات: عطاء واحد في الإعلان الأول');
  assert.ok(tenderDetailParts(p).some(x => x.includes('(1)') && x.includes('عطاء واحد')));
  assert.ok(stageGuidance(p, 'study').some(g => g.key === 'art20_2' && g.ruling.includes('عطاءً واحداً')));
  const preset = noBidsStatusPreset(p, '2026-12-16');
  assert.equal(preset?.stage, 'readvertise');
  assert.equal(preset?.note, 'لورود عرض وحيد');
});

test('مبالغ مخزَّنة لا تنتج تلميحات تدقيق في تبويب العطاءات', () => {
  const p = tender();
  p.bidders = [priced('A', 900)];
  p.bidders[0].items[0].hasMathError = true;
  assert.equal(stageGuidance(p, 'bids').some(g => g.key === 'art10_1_n' || g.key === 'ann4_5_b2'), false);
});
