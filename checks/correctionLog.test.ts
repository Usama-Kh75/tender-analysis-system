// سجل التصحيحات داخل سجل التتبع: تصنيف المدخلات، وذكر المفرد القديم والجديد في اعتمادات اللجنة (2026-12-17)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createEditContext } from '../src/app/editContext';
import { createItemHandlers } from '../src/app/itemHandlers';
import { ADOPTION_ACTIONS } from '../src/utils/bidderAuditEngine';
import { correctionKind } from '../src/utils/correctionLog';
import type { BOQItem, TenderProject } from '../src/types/tender';

test('اعتمادات اللجنة وإلغاؤها وتأشير التوقيع تصحيحات لجنة', () => {
  for (const a of Object.values(ADOPTION_ACTIONS)) assert.equal(correctionKind(a), 'committee', a);
  for (const a of ['إلغاء تصحيح اللجنة لتصحيح قراءة', 'تأشير توقيع المجهز إزاء التصحيح', 'إزالة تأشير توقيع المجهز'])
    assert.equal(correctionKind(a), 'committee', a);
});

test('تصحيح القراءة والمطابقة بالورقة تصحيحات قراءة', () => {
  assert.equal(correctionKind('تصحيح قراءة'), 'reading');
  assert.equal(correctionKind('مطابقة قراءة بالورقة'), 'reading');
});

test('بقية أحداث السجل ليست تصحيحات', () => {
  for (const a of ['تعديل إعدادات المناقصة', 'تحديث حالة العطاء', 'إنشاء مناقصة جديدة', 'إعادة فحص تلقائية', 'تعديل قيمة مالية'])
    assert.equal(correctionKind(a), null, a);
});

const run = (patch: Partial<BOQItem>, action: string) => {
  const p = createNewTenderProject({ title: 'ط', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: ['أ'] });
  const calc = calculateBOQMetrics([{ id: 'r1', itemNo: '7', description: 'أنبوب', quantity: 10, estimatedTotal: 50000,
    bidderTotal: 50000, enteredBidderTotal: 50000, enteredUnitPrice: 500, bidderUnitPrice: 500 }], p.deviationThreshold);
  const project = { ...p, bidders: [{ ...p.bidders[0], items: calc.items, totals: calc.totals }] } as TenderProject;
  let saved!: TenderProject;
  const ctx = createEditContext(project, project.bidders[0], (fn: any) => { saved = fn([project])[0]; });
  createItemHandlers(ctx).handleUpdateItemFields(0, patch, action);
  return saved.auditLogs.find(l => l.action === action)!;
};

test('تصحيح العلامة العشرية يذكر المفرد قبله وبعده', () => {
  const log = run({ originalUnitPrice: 500, enteredUnitPrice: 5000, bidderUnitPrice: 5000, bidderTotal: 50000, hasMathError: false }, ADOPTION_ACTIONS.decimal);
  assert.match(log.details, /سعر المفرد من \(500\) إلى \(5,000\)/);
  assert.match(log.details, /مبلغ المجهز/);
  assert.doesNotMatch(log.details, /bidderTotal/);
});

test('اعتماد لا يمس المفرد لا يذكره', () => {
  const log = run({ bidderTotal: 5000, hasMathError: false }, ADOPTION_ACTIONS.math);
  assert.doesNotMatch(log.details, /سعر المفرد من/);
  assert.match(log.details, /من \(50,000\) إلى \(5,000\)/);
});
