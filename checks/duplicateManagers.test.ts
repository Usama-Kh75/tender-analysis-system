// المدير المفوض في أكثر من عطاء (المادة 10/أولاً/ي): تنبيه لا منع
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { duplicateManagers, managerElsewhere } from '../src/utils/duplicateManagers';
import { awardBlockers, needsAwardDialog } from '../src/utils/awardBlockers';
import type { Bidder, TenderProject } from '../src/types/tender';

const tender = (managers: (string | undefined)[], out: number[] = []): TenderProject => {
  const p = createNewTenderProject({ title: 'ط', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: managers.map((_, i) => `مجهز ${i + 1}`) });
  return {
    ...p,
    bidders: p.bidders.map((b, i): Bidder => {
      const calc = calculateBOQMetrics([{ id: '1', itemNo: '1', description: '1', quantity: 1, estimatedTotal: 1000, bidderTotal: 900 + i * 50, enteredBidderTotal: 900 + i * 50, enteredUnitPrice: 900 + i * 50 }], 20);
      return { ...b, items: calc.items, totals: calc.totals, authorizedManager: managers[i], status: out.includes(i) ? 'disqualified' : 'pending' };
    })
  };
};

test('مجموعة من مجهزَين فأكثر بالاسم الموحَّد، ولا تطابق للفارغ', () => {
  const p = tender(['السيد أحمد علي', 'احمد  علي', 'سعد', undefined, '']);
  assert.deepEqual(duplicateManagers(p), [{ manager: 'السيد أحمد علي', bidders: [{ id: p.bidders[0].id, name: 'مجهز 1', excluded: false }, { id: p.bidders[1].id, name: 'مجهز 2', excluded: false }] }]);
});

test('تبقى ما دام في المجموعة غير مستبعد، وتسقط حين يُستبعد كل من فيها', () => {
  assert.equal(duplicateManagers(tender(['علي', 'علي'], [0]))[0].bidders.length, 2);
  assert.deepEqual(duplicateManagers(tender(['علي', 'علي'], [0]))[0].bidders.map(b => b.excluded), [true, false]);
  assert.deepEqual(duplicateManagers(tender(['علي', 'علي'], [0, 1])), []);
});

test('الاسم المكتوب في نافذة العطاء يطابق عطاءً آخر', () => {
  const p = tender(['علي كاظم', 'سعد']);
  assert.deepEqual(managerElsewhere(p, p.bidders[1].id, 'المهندس علي كاظم'), ['مجهز 1']);
  assert.deepEqual(managerElsewhere(p, p.bidders[0].id, 'علي كاظم'), []);
  assert.deepEqual(managerElsewhere(p, p.bidders[1].id, ' '), []);
});

test('في موانع الترسية تنبيه لا مانع', () => {
  const p = tender(['علي', 'علي']);
  const a = awardBlockers(p, p.bidders[0].id);
  assert.deepEqual(a.warnings.map(w => w.kind), ['duplicateManager']);
  assert.deepEqual(a.blocks, []);
  assert.equal(needsAwardDialog(a), true);
});
