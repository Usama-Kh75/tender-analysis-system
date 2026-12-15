// الورقة الجامعة (قرار أسامة 2026-12-15، المقترح 3): سطر موجز لتوصية كل مناقصة مختارة، بترتيب رقم الطلبية، ولا مبلغ لعطاء وحيد في الإعلان الأول
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject } from '../src/utils/storageService';
import { coverSheetRecommendation, coverSheetRows } from '../src/utils/coverSheet';
import type { Bidder, TenderProject } from '../src/types/tender';

const priced = (id: string, amount: number): Bidder => {
  const c = calculateBOQMetrics([{ itemNo: 1, description: 'أ', quantity: 1, estimatedTotal: 1000, bidderTotal: amount }], 20);
  return { id, name: 'شركة ' + id, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status: 'pending' };
};
const tender = (ref: string, extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'موضوع ' + ref, referenceNumber: ref, contractType: 'works', budgetType: 'operating', bidderNames: [] }),
  ...extra
});

test('إحالة: اسم أوطأ العطاءات ومبلغه', () => {
  const p = tender('1 / 26 / 9001');
  p.bidders = [priced('A', 900), priced('B', 950)];
  const text = coverSheetRecommendation(p);
  assert.match(text, /الإحالة/);
  assert.match(text, /شركة A/);
  assert.doesNotMatch(text, /شركة B/);
});

test('بلا عطاءات: إعادة الإعلان بلا مبلغ، وفي الإعلان الثالث إلغاء وإعلان في السنة اللاحقة', () => {
  const none = tender('2 / 26 / 9002', { receivedBidsCount: 0, announcementNo: 1 });
  assert.match(coverSheetRecommendation(none), /لم ترد عطاءات/);
  assert.match(coverSheetRecommendation(none), /إعادة الإعلان \(للمرة الثانية\)/);
  const third = tender('3 / 26 / 9003', { receivedBidsCount: 0, announcementNo: 3 });
  assert.match(coverSheetRecommendation(third), /إلغاء المناقصة وإعادة الإعلان عنها في السنة التقويمية اللاحقة/);
});

test('عطاء وحيد في الإعلان الأول: لا يظهر سعره ولا اسم مجهزه', () => {
  const p = tender('4 / 26 / 9004', { receivedBidsCount: 1, announcementNo: 1 });
  p.bidders = [priced('A', 900)];
  const text = coverSheetRecommendation(p);
  assert.match(text, /ورد عطاء واحد في الإعلان الأول/);
  assert.doesNotMatch(text, /900/);
  assert.doesNotMatch(text, /شركة A/);
});

test('الصفوف: المختارة وحدها بترتيب رقم الطلبية وترقيم متسلسل، والمحذوفة تسقط', () => {
  // المعرّف يُولَّد من الوقت فيتطابق لمناقصات تُنشأ معاً، فيُعطى صراحةً
  const a = tender('10 / 26 / 9010', { id: 'a' });
  const b = tender('2 / 26 / 9002', { id: 'b' });
  const c = tender('5 / 26 / 9005', { id: 'c' });
  const rows = coverSheetRows([a, b, c], [a.id, b.id, 'محذوفة']);
  assert.deepEqual(rows.map(r => [r.no, r.referenceNumber]), [[1, '2 / 26 / 9002'], [2, '10 / 26 / 9010']]);
  assert.equal(rows[0].title, 'موضوع 2 / 26 / 9002');
  assert.deepEqual(coverSheetRows([a, b, c], []), []);
});
