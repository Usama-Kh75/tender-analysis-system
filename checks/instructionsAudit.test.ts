// عيوب كشفتها مراجعة المطابقة مع التعليمات (2026-12-23): تفقيط الفلوس والعملة، ومانع الترسية في عطاء أخرجه خطؤه من الحد
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics, tafqeetArabic } from '../src/utils/calculations';
import { parseArabicTextToNumber } from '../src/utils/bidderAuditEngine';
import { createNewTenderProject } from '../src/utils/storageService';
import { awardBlockers } from '../src/utils/awardBlockers';
import { buildRecommendation } from '../src/utils/recommendation';
import { recommendationPieces } from '../src/utils/recommendationText';
import type { Bidder, BOQItem, TenderProject } from '../src/types/tender';

// عشر فقرات كلفة كل منها 100؛ patch يغيّر الأولى (قبل الحساب، فتُحسب أعلام الأخطاء كما في النظام)
const mkBidder = (id: string, each: number, patch: Partial<BOQItem> = {}, status: Bidder['status'] = 'pending'): Bidder => {
  const rows: Partial<BOQItem>[] = Array.from({ length: 10 }, (_, i) => ({
    itemNo: i + 1, description: `فقرة ${i + 1}`, unit: 'عدد', quantity: 1, estimatedTotal: 100,
    enteredUnitPrice: each, enteredBidderTotal: each, bidderTotal: each, ...(i === 0 ? patch : {})
  }));
  const c = calculateBOQMetrics(rows, 20);
  return { id, name: id, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status };
};
const mkProject = (bidders: Bidder[], extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  deviationThreshold: 20, currency: 'د.ع', bidders, activeBidderId: bidders[0].id, ...extra
});

test('التفقيط: كسر الدينار فلوس من ألف، ويقرؤه قارئ التفقيط في النظام بالرقم نفسه', () => {
  assert.equal(tafqeetArabic(1000.5), 'فقط ألف دينار عراقي وخمسمائة فلس لا غير');
  for (const n of [1000.5, 1000.25, 3500.1, 1000.05, 27600.75, 950, 1234567.99, 2002.01]) {
    assert.equal(parseArabicTextToNumber(tafqeetArabic(n)), n, String(n));
  }
});

test('التفقيط: بعملة المناقصة لا بالدينار دائماً، والدولار مئة سنت', () => {
  assert.equal(tafqeetArabic(1000.5, '$'), 'فقط ألف دولار أمريكي وخمسون سنت لا غير');
  for (const c of ['د.ع', 'IQD', 'دينار', 'دينار عراقي', '', undefined]) assert.match(tafqeetArabic(5, c), /خمسة دينار عراقي/);
  assert.match(tafqeetArabic(5, 'ر.س'), /خمسة ر\.س/);
  const a = mkBidder('A', 95, {}, 'recommended');
  const usd = recommendationPieces(mkProject([a], { currency: 'USD' }), a).systemText;
  assert.match(usd, /دولار أمريكي/);
  assert.doesNotMatch(usd, /دينار/);
});

test('خامساً/ب/6: خطأ ضرب أخرج العطاء من حد الاستبعاد يمنع الترسية، لأن تصحيحه يغيّر الأوطأ', () => {
  const wrong = mkBidder('B', 85, { enteredBidderTotal: 535, bidderTotal: 535 });
  const p = mkProject([mkBidder('A', 95), wrong]);
  assert.deepEqual(buildRecommendation(p).eligible.map(b => b.name), ['A']);
  const block = awardBlockers(p, 'A').blocks.find(b => b.kind === 'pendingErrors');
  assert.ok(block && block.kind === 'pendingErrors');
  assert.deepEqual(block.bidders, [{ id: 'B', name: 'B', count: 1 }]);
  // بعد التصحيح بسعر الوحدة يصير هو الأوطأ
  assert.equal(buildRecommendation(mkProject([mkBidder('A', 95), mkBidder('B', 85)])).primary!.name, 'B');
  // والمستبعد بقرار اللجنة لا يُرتَّب فلا يمنع
  assert.equal(awardBlockers(mkProject([mkBidder('A', 95), { ...wrong, status: 'disqualified' }]), 'A').blocks.length, 0);
});
