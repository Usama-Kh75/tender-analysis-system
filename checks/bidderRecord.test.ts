// سجل العطاء: أخطاء المجهز كما قدّمه، وكل تعديل جرى على عطائه (طلب أسامة 2026-12-17)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject, addAuditLog } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createEditContext } from '../src/app/editContext';
import { createItemHandlers } from '../src/app/itemHandlers';
import { createBidderHandlers } from '../src/app/bidderHandlers';
import { createImportHandlers } from '../src/app/importHandlers';
import { ADOPTION_ACTIONS } from '../src/utils/bidderAuditEngine';
import { bidderRecord } from '../src/utils/bidderRecord';
import type { BOQItem, TenderProject } from '../src/types/tender';

const row = (no: string, unit: number, total: number, extra: Partial<BOQItem> = {}): Partial<BOQItem> => ({
  id: `r${no}`, itemNo: no, description: `مادة ${no}`, quantity: 10, estimatedTotal: 50000,
  bidderTotal: total, enteredBidderTotal: total, enteredUnitPrice: unit, bidderUnitPrice: unit, ...extra
});

const make = (rows: Partial<BOQItem>[]): TenderProject => {
  const p = createNewTenderProject({ title: 'ط', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: ['شركة الأولى', 'شركة الثانية'] });
  return {
    ...p, auditLogs: [],
    bidders: p.bidders.map((b, i) => {
      const calc = calculateBOQMetrics(rows.map(r => ({ ...r })), p.deviationThreshold);
      return { ...b, id: `b${i + 1}`, items: calc.items, totals: calc.totals };
    }),
    activeBidderId: 'b1'
  };
};

// سياق فوق مشروع متغيّر: كل استدعاء يُبنى على آخر ما حُفظ، كما في الشاشة
const session = (start: TenderProject) => {
  let current = start;
  const ctx = () => createEditContext(current, current.bidders.find(b => b.id === current.activeBidderId)!,
    (fn: any) => { current = fn([current])[0]; });
  return {
    get project() { return current; },
    items: () => createItemHandlers(ctx()),
    bidders: () => createBidderHandlers(ctx(), { closeSettings: () => {} }),
    imports: () => createImportHandlers(ctx())
  };
};
(globalThis as any).window ??= {};
(globalThis as any).window.confirm = () => true;
(globalThis as any).window.alert = () => {};

test('فقرة سليمة لا تظهر في الأخطاء، وخطأ الضرب المعلّق يظهر بانتظار قرار', () => {
  const r = bidderRecord(make([row('1', 500, 5000), row('2', 500, 9000)]), 'b1')!;
  assert.deepEqual(r.errors.map(e => e.item.itemNo), ['2']);
  assert.equal(r.errors[0].state, 'pending');
  assert.deepEqual(r.errors[0].defects, ['خطأ ضرب']);
  assert.match(r.errors[0].explanation, /9,000/);
});

test('الخطأ يبقى في السجل بعد تصحيح اللجنة له، بحالة «صحّحتها اللجنة»', () => {
  const s = session(make([row('2', 500, 9000)]));
  s.items().handleUpdateItemFields(0, { bidderTotal: 5000, hasMathError: false }, ADOPTION_ACTIONS.math);
  const r = bidderRecord(s.project, 'b1')!;
  assert.equal(r.errors.length, 1);
  assert.equal(r.errors[0].state, 'corrected');
  assert.equal(r.errors[0].item.bidderTotal, 5000);
  assert.match(r.errors[0].explanation, /9,000/);
});

test('خطأ قراءة صُحّح من الورقة ليس خطأ مجهز، ويبقى أثره في التعديلات', () => {
  const s = session(make([row('2', 500, 9000)]));
  s.items().handleReadingFromPaper(0, { total: 5000 });
  const r = bidderRecord(s.project, 'b1')!;
  assert.equal(r.errors.length, 0);
  assert.ok(r.changes.some(c => c.log.action === 'تصحيح قراءة'));
});

test('غير المسعّرة في قائمة مستقلة لا بين الأخطاء', () => {
  const r = bidderRecord(make([row('1', 500, 5000), row('3', 0, 0, { unpriced: true })]), 'b1')!;
  assert.equal(r.errors.length, 0);
  assert.deepEqual(r.unpriced.map(i => i.itemNo), ['3']);
});

test('فرق الإجمالي المكتوب عن مجموع الفقرات كما قُدّمت', () => {
  const p = make([row('1', 500, 5000), row('2', 500, 5000)]);
  p.bidders[0].statedTotal = 10500;
  assert.deepEqual(bidderRecord(p, 'b1')!.sumGap, { stated: 10500, items: 10000, diff: 500 });
  p.bidders[0].statedTotal = 10000;
  assert.equal(bidderRecord(p, 'b1')!.sumGap, null);
});

test('مجهز غير موجود: لا سجل', () => {
  assert.equal(bidderRecord(make([row('1', 500, 5000)]), 'لا أحد'), null);
});

test('التعديلات: تعديل المجهز له وحده، وتعديل غيره لا يظهر', () => {
  let p = make([row('1', 500, 5000)]);
  p = addAuditLog(p, 'تصحيح قراءة', 'س', { bidderId: 'b1' });
  p = addAuditLog(p, 'تصحيح قراءة', 'ص', { bidderId: 'b2' });
  assert.deepEqual(bidderRecord(p, 'b1')!.changes.map(c => c.log.details), ['س']);
});

test('التعديلات: المشترك بين المجهزين يظهر مؤشَّراً، وشأن المناقصة لا يظهر', () => {
  let p = make([row('1', 500, 5000)]);
  p = addAuditLog(p, 'تعديل الكلفة التخمينية (مشتركة لكل المجهزين)', 'ك');
  p = addAuditLog(p, 'حذف فقرة (من جدول كافة المجهزين)', 'ح');
  p = addAuditLog(p, 'تصحيح قراءة', 'كمية', { fieldName: 'quantity' });
  p = addAuditLog(p, 'تعديل عنوان المناقصة', 'عنوان');
  const c = bidderRecord(p, 'b1')!.changes;
  assert.deepEqual(c.map(x => [x.log.details, x.shared]), [['كمية', true], ['ح', true], ['ك', true]]);
});

test('التعديلات: مدخل قديم بلا معرّف يُنسب باسم المجهز في نصه، ومنه ما قبل تغيير اسمه', () => {
  let p = make([row('1', 500, 5000)]);
  p = addAuditLog(p, 'تحديث أسعار مجهز', 'تم تحديث وتعبئة أسعار المجهز (الاسم القديم) لـ (1) فقرة');
  p = addAuditLog(p, 'تحديث أسعار مجهز', 'تم تحديث وتعبئة أسعار المجهز (شركة الثانية) لـ (1) فقرة');
  p = addAuditLog(p, 'تعديل اسم المجهز', 'تم تعديل اسم المجهز من (الاسم القديم) إلى (شركة الأولى)');
  assert.deepEqual(bidderRecord(p, 'b1')!.changes.map(c => c.log.action), ['تعديل اسم المجهز', 'تحديث أسعار مجهز']);
  assert.match(bidderRecord(p, 'b1')!.changes[1].log.details, /الاسم القديم/);
});

test('تغيير الاسم والحالة والإجمالي المكتوب والنفاذية تُسجَّل بمعرّف المجهز', () => {
  const s = session(make([row('1', 500, 5000)]));
  s.bidders().handleUpdateBidderName('اسم جديد');
  s.bidders().handleUpdateBidderStatus('b1', 'disqualified');
  s.items().handleUpdateStatedTotal(6000);
  s.bidders().handleSaveBidValidity('b1', { validityDays: 90 });
  assert.deepEqual(s.project.auditLogs.map(l => l.bidderId), ['b1', 'b1', 'b1', 'b1']);
});

test('استيراد أسعار المجهز يُسجَّل بمعرّفه، والمجهز المستورد جديداً بمعرّفه هو', () => {
  const s = session(make([row('1', 500, 5000)]));
  s.imports().handleApplyExtractedItems([{ itemNo: '1', quantity: 10, bidderTotal: 6000, enteredBidderTotal: 6000 }], 'bidder_only');
  assert.equal(s.project.auditLogs[0].bidderId, 'b1');
  s.imports().handleApplyExtractedItems([{ itemNo: '1', quantity: 10, bidderTotal: 7000, enteredBidderTotal: 7000 }], 'new_bidder', 'ثالثة');
  assert.equal(s.project.auditLogs[0].bidderId, s.project.activeBidderId);
  assert.notEqual(s.project.activeBidderId, 'b1');
});

test('إضافة مجهز وتصفير مبالغه يُسجَّلان بمعرّفه', () => {
  const s = session(make([row('1', 500, 5000)]));
  s.items().handleClearBidderPrices();
  assert.equal(s.project.auditLogs[0].bidderId, 'b1');
  s.bidders().handleAddNewBidder('رابعة');
  assert.equal(s.project.auditLogs[0].bidderId, s.project.activeBidderId);
});

test('إلغاء تصحيح اللجنة بتصحيح قراءة يُسجَّل بمعرّف صاحب الفقرة', () => {
  const s = session(make([row('2', 500, 9000)]));
  s.items().handleUpdateItemFields(0, { bidderTotal: 5000, hasMathError: false }, ADOPTION_ACTIONS.math);
  s.items().handleCorrectReading(0, 'total', 4000);
  assert.equal(s.project.auditLogs.find(l => l.action === 'إلغاء تصحيح اللجنة لتصحيح قراءة')!.bidderId, 'b1');
});

test('إضافة فقرة وتكرارها تعديلان مشتركان يُسجَّلان', () => {
  const s = session(make([row('1', 500, 5000)]));
  s.items().handleAddItem();
  s.items().handleDuplicateItem(0);
  const c = bidderRecord(s.project, 'b1')!.changes;
  assert.deepEqual(c.map(x => [x.log.action, x.shared]), [['تكرار فقرة (لكل المجهزين)', true], ['إضافة فقرة (لكل المجهزين)', true]]);
});

test('كتابة الوصف حرفاً حرفاً سطر واحد في السجل، من النص الأول إلى الأخير', () => {
  const s = session(make([row('1', 500, 5000)]));
  for (const v of ['مادة 1 ج', 'مادة 1 جد', 'مادة 1 جدي', 'مادة 1 جديد']) s.items().handleUpdateItem(0, 'description', v);
  assert.equal(s.project.auditLogs.length, 1);
  assert.equal(s.project.auditLogs[0].oldValue, 'مادة 1');
  assert.equal(s.project.auditLogs[0].newValue, 'مادة 1 جديد');
  assert.match(s.project.auditLogs[0].details, /من \(مادة 1\) إلى \(مادة 1 جديد\)/);
});

test('تعديل رقم الفقرة يُسجَّل، وضغطاته المتتالية سطر واحد', () => {
  const s = session(make([row('1', 500, 5000)]));
  for (const v of ['1.', '1.2', '1.25']) s.items().handleUpdateItem(0, 'itemNo', v);
  assert.equal(s.project.auditLogs.length, 1);
  assert.equal(s.project.auditLogs[0].action, 'تعديل رقم فقرة (مشترك لكل المجهزين)');
  assert.equal(s.project.auditLogs[0].oldValue, '1');
  assert.equal(s.project.auditLogs[0].newValue, '1.25');
});

test('الدمج لا يبتلع تعديل فقرة أخرى ولا تعديلاً بينهما حدث غيره', () => {
  const s = session(make([row('1', 500, 5000), row('2', 500, 5000, { description: 'مادة 1' })]));
  s.items().handleUpdateItem(0, 'description', 'س');
  s.items().handleUpdateItem(1, 'description', 'ص');
  assert.equal(s.project.auditLogs.length, 2);
  s.items().handleUpdateStatedTotal(6000);
  s.items().handleUpdateItem(1, 'description', 'صص');
  assert.equal(s.project.auditLogs.length, 4);
});

test('تتبّع الاسم القديم لا يتبع تغيير اسم مجهز آخر أخذ هذا اسمه بعده', () => {
  let p = make([row('1', 500, 5000)]);
  p = addAuditLog(p, 'تحديث أسعار مجهز', 'تم تحديث وتعبئة أسعار المجهز (الاسم الأقدم) لـ (1) فقرة');
  p = addAuditLog(p, 'تعديل اسم المجهز', 'تم تعديل اسم المجهز من (الاسم الأقدم) إلى (شركة الأولى)', { bidderId: 'b2' });
  assert.deepEqual(bidderRecord(p, 'b1')!.changes, []);
});

test('الدمج لا يخلط تعديل رقم فقرتين مختلفتين ولو بدأت الثانية بما انتهت إليه الأولى', () => {
  const s = session(make([row('1', 500, 5000), row('2', 500, 5000)]));
  s.items().handleUpdateItem(0, 'itemNo', '2');
  s.items().handleUpdateItem(1, 'itemNo', '3');
  assert.deepEqual(s.project.auditLogs.map(l => [l.oldValue, l.newValue]), [['2', '3'], ['1', '2']]);
});

test('المجهز المزاح عن الترسية يظهر إلغاء اختياره في سجله هو', () => {
  const s = session(make([row('1', 500, 5000)]));
  s.bidders().handleUpdateBidderStatus('b1', 'recommended');
  s.bidders().handleUpdateBidderStatus('b2', 'recommended');
  const [first] = bidderRecord(s.project, 'b1')!.changes;
  assert.equal(first.log.action, 'إلغاء اختيار العطاء للترسية');
  assert.equal(first.log.bidderId, 'b1');
  assert.equal(s.project.auditLogs[0].action, 'تحديث حالة العطاء');
  assert.equal(s.project.auditLogs[0].bidderId, 'b2');
});

test('المبادرات تظهر في سجل صاحبها وحده', () => {
  let p = make([row('1', 500, 5000)]);
  const rec = { bidderId: 'b1', hasInitiative: false, items: [] };
  p = addAuditLog(p, 'تسجيل مبادرات العطاء', 'شركة الأولى: لم يقدّم مبادرات', { oldValue: [], newValue: [rec] });
  p = addAuditLog(p, 'تسجيل أساس المفاضلة', 'شركة الثانية: لم يقدّم مبادرات', { oldValue: [rec], newValue: [rec, { ...rec, bidderId: 'b2' }] });
  assert.deepEqual(bidderRecord(p, 'b1')!.changes.map(c => c.log.action), ['تسجيل مبادرات العطاء']);
  assert.deepEqual(bidderRecord(p, 'b2')!.changes.map(c => c.log.action), ['تسجيل أساس المفاضلة']);
});

test('اسم بين قوسين في قيد عام أو في حذف مجهز سابق لا ينسب القيد إلى المجهز', () => {
  let p = make([row('1', 500, 5000)]);
  p = addAuditLog(p, 'حذف مجهز', 'تم حذف المجهز (شركة الأولى) نهائياً من المناقصة');
  p = addAuditLog(p, 'تعديل عنوان المناقصة', 'تم تعديل عنوان المناقصة من (شركة الأولى) إلى (ط2)');
  p = addAuditLog(p, 'تعديل إعدادات المناقصة', 'الجهة المستفيدة: (شركة الأولى)');
  assert.deepEqual(bidderRecord(p, 'b1')!.changes, []);
});

test('التوحيد التلقائي للكلفة التخمينية تعديل مشترك', () => {
  const p = addAuditLog(make([row('1', 500, 5000)]), 'توحيد الكلفة التخمينية تلقائياً', 'تمت مزامنتها');
  assert.deepEqual(bidderRecord(p, 'b1')!.changes.map(c => c.shared), [true]);
});

test('مفرد ما بعد اعتماد التفقيط مبلغاً للفقرة هو المبلغ ÷ الكمية، كما في Excel', () => {
  const s = session(make([row('1', 400, 4000, { writtenText: 'خمسة آلاف' })]));
  s.items().handleUpdateItemFields(0, { bidderTotal: 5000, hasTextDiscrepancy: false }, ADOPTION_ACTIONS.amount);
  assert.equal(bidderRecord(s.project, 'b1')!.errors[0].unitAfter, 500);
});

test('فقرة لها كلفة تخمينية بلا مبلغ تُعدّ غير مسعّرة ولو لم تُقرأ «-»، كعدّاد المجهز', () => {
  const r = bidderRecord(make([row('1', 500, 5000), row('2', 0, 0)]), 'b1')!;
  assert.deepEqual(r.unpriced.map(i => i.itemNo), ['2']);
});
