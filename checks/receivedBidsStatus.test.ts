// الإعلانات (حتى ثلاثة، ضوابط (2) ثالثاً/7) وعدد العطاءات المستلمة في كشف الموقف (2026-12-15)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { createStatusHandlers } from '../src/app/statusHandlers';
import { createStatusOrderHandlers } from '../src/app/statusOrderHandlers';
import { normalizeStatusOrders } from '../src/utils/statusOrders';
import { statusSheetRows } from '../src/utils/orderStatus';
import { defaultStatusColumns, shownStatusColumns } from '../src/utils/statusSheetExcel';
import { ANNOUNCEMENT_ORDER, announcementLabel, announcementOptions } from '../src/utils/tenderDetails';
import type { StatusOrder, TenderProject } from '../src/types/tender';

const mk = (extra: Partial<TenderProject> = {}): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1 / 26 / 9001', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  updatedAt: '2020-01-01T00:00:00.000Z',
  ...extra
});

const save = (p: TenderProject, d: Parameters<ReturnType<typeof createStatusHandlers>['handleSaveDetails']>[0]) => {
  let saved: TenderProject | undefined;
  const result = createStatusHandlers(p, x => { saved = x; }).handleSaveDetails(d);
  return { saved, result };
};

test('الإعلانات المختارة ثلاثة فقط، والرابع والخامس المخزَّنان يبقيان معروفين ويظهران في قائمة صاحبهما وحده', () => {
  assert.deepEqual(ANNOUNCEMENT_ORDER, [1, 2, 3]);
  assert.deepEqual(announcementOptions(2), [1, 2, 3]);
  assert.deepEqual(announcementOptions(''), [1, 2, 3]);
  assert.deepEqual(announcementOptions(undefined), [1, 2, 3]);
  assert.deepEqual(announcementOptions(4), [1, 2, 3, 4]);
  assert.equal(announcementLabel(4), 'الإعلان الرابع');
  assert.equal(announcementLabel(6), undefined);
});

test('الطلبية بلا تحليل: العدد المستلم يُحفظ صفراً ويُرفض السالب والكسر ويُمسح بالفراغ', () => {
  let orders: StatusOrder[] = [];
  const h = () => createStatusOrderHandlers(orders, f => { orders = f(orders); });
  const added = h().handleAddOrder({ referenceNumber: '7', title: 'ت', receivedBidsCount: 0 });
  assert.ok('id' in added);
  assert.equal(orders[0].receivedBidsCount, 0);
  assert.match(h().handleEditOrder(orders[0].id, { referenceNumber: '7', title: 'ت', receivedBidsCount: -1 }) ?? '', /[؀-ۿ]/);
  assert.match(h().handleEditOrder(orders[0].id, { referenceNumber: '7', title: 'ت', receivedBidsCount: 1.5 }) ?? '', /[؀-ۿ]/);
  assert.equal(orders[0].receivedBidsCount, 0);
  assert.equal(h().handleEditOrder(orders[0].id, { referenceNumber: '7', title: 'ت', receivedBidsCount: 4 }), null);
  assert.equal(orders[0].receivedBidsCount, 4);
  assert.equal(h().handleEditOrder(orders[0].id, { referenceNumber: '7', title: 'ت' }), null);
  assert.equal(orders[0].receivedBidsCount, undefined);
});

test('التحميل يُسقط العدد الفاسد ويُبقي الصفر', () => {
  const out = normalizeStatusOrders([
    { id: 'a', title: 'أ', receivedBidsCount: 0 },
    { id: 'b', title: 'ب', receivedBidsCount: -2 },
    { id: 'c', title: 'ج', receivedBidsCount: '3' },
    { id: 'd', title: 'د', receivedBidsCount: 2.5 }
  ]);
  assert.deepEqual(out.map(o => o.receivedBidsCount), [0, undefined, undefined, undefined]);
});

test('المناقصة: كشف الموقف يحفظ العدد في حقلها نفسه ويسجّله في التدقيق، ويرفض ما ترفضه الإعدادات', () => {
  const p = mk();
  const ok = save(p, { receivedBidsCount: 5 });
  assert.equal(ok.result, null);
  assert.equal(ok.saved!.receivedBidsCount, 5);
  assert.match(ok.saved!.auditLogs[0].details, /عدد العطاءات المستلمة: 5/);
  // صفر مع مجهز واحد فارغ جائز (حامل غير ممسوس)، ويُسجَّل صفراً لا «غير محدد»
  const zero = save(p, { receivedBidsCount: 0 });
  assert.equal(zero.result, null);
  assert.equal(zero.saved!.receivedBidsCount, 0);
  assert.match(zero.saved!.auditLogs[0].details, /عدد العطاءات المستلمة: 0/);
  // سالب: يُرفض ولا يُحفظ شيء
  const neg = save(p, { receivedBidsCount: -1 });
  assert.match(neg.result ?? '', /[؀-ۿ]/);
  assert.equal(neg.saved, undefined);
  // بلا تغيير: لا حفظ ولا سجل
  assert.equal(save(mk({ receivedBidsCount: 3 }), { receivedBidsCount: 3 }).saved, undefined);
  // أقل من المحلَّلة تجارياً يُرفض
  const base = mk();
  const withBids: TenderProject = { ...base, bidders: base.bidders.map((b, i) => i === 0 ? { ...b, totals: { ...b.totals, totalBidderAmount: 1000 } } : b) };
  const low = save(withBids, { receivedBidsCount: 0 });
  assert.match(low.result ?? '', /مجهز له مبالغ|لا يقل/);
  assert.equal(low.saved, undefined);
  assert.equal(save(withBids, { receivedBidsCount: 1 }).result, null);
});

test('الكشف: العمود اختياري، يظهر بالصفر، ولا يظهر إن لم يُدخل عدد لأي صف', () => {
  const none = statusSheetRows([mk()], []);
  assert.equal(none[0].receivedBids, '');
  assert.ok(!defaultStatusColumns(none).includes('receivedBids'));
  const rows = statusSheetRows([mk({ receivedBidsCount: 0 })], [{ id: 'o', referenceNumber: '2 / 26 / 9002', title: 'ط', receivedBidsCount: 3, statusLog: [], createdAt: 'x', updatedAt: 'x' }]);
  assert.deepEqual(rows.map(r => r.receivedBids), ['0', '3']);
  const cols = defaultStatusColumns(rows);
  assert.ok(cols.includes('receivedBids'));
  assert.ok(shownStatusColumns(cols).some(c => c.key === 'receivedBids'));
  assert.ok(!shownStatusColumns([]).some(c => c.key === 'receivedBids'));
});
