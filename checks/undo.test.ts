// «تراجع» (utils/undo.ts) و«إلغاء تصحيح اللجنة» وحذف الفقرة وتوريث اللجنة
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { addAuditLog, createNewTenderProject } from '../src/utils/storageService';
import { createEditContext } from '../src/app/editContext';
import { createItemHandlers } from '../src/app/itemHandlers';
import { createBidderHandlers } from '../src/app/bidderHandlers';
import { performUndo, recordSave, undoableEntry, UNDO_LIMIT, type UndoEntry } from '../src/utils/undo';
import { ADOPTION_ACTIONS, canCancelCommitteeCorrection, correctionSummary, findAdoption, liveLogs } from '../src/utils/bidderAuditEngine';
import { bidderRecord } from '../src/utils/bidderRecord';
import { correctionKind } from '../src/utils/correctionLog';
import { statusLag } from '../src/utils/statusLag';
import { inheritedCommittee } from '../src/utils/committeeRecords';
import { Bidder, BOQItem, TenderProject } from '../src/types/tender';

let confirmAnswer = true;
const confirms: string[] = [];
(globalThis as any).window = { alert: () => {}, confirm: (m: string) => { confirms.push(m); return confirmAnswer; }, prompt: () => null };

const mkBidder = (id: string, name: string, items: Partial<BOQItem>[]): Bidder => {
  const c = calculateBOQMetrics(items, 20);
  return { id, name, submissionDate: '2026-01-01', items: c.items, totals: c.totals, status: 'pending' };
};
const row = (no: number, unit: number, total: number, extra: Partial<BOQItem> = {}): Partial<BOQItem> => ({
  id: `item-${no}`, itemNo: no, description: `فقرة ${no}`, quantity: 10, estimatedTotal: 1000,
  enteredUnitPrice: unit, bidderUnitPrice: unit, bidderTotal: total, enteredBidderTotal: total, ...extra
});
const mkProject = (a: Partial<BOQItem>[] = [row(1, 100, 1000), row(2, 100, 1000)]): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  id: 'p1',
  bidders: [mkBidder('A', 'أ', a), mkBidder('B', 'ب', [row(1, 90, 900), row(2, 90, 900)])],
  activeBidderId: 'A'
});

// جلسة مصغّرة كما في App: مشروع ومكدس، وكل حفظ يُعرض على المكدس
function session(initial: TenderProject) {
  const s = {
    project: initial,
    stack: [] as UndoEntry[],
    ctx() {
      const before = s.project;
      return createEditContext(before, before.bidders.find(b => b.id === before.activeBidderId)!,
        (fn: any) => { s.project = fn([s.project])[0]; },
        next => { s.stack = recordSave(s.stack, before, next); });
    },
    items() { return createItemHandlers(s.ctx()); },
    bidders() { return createBidderHandlers(s.ctx(), { closeSettings: () => {} }); },
    undo() {
      const r = performUndo(s.stack, s.project);
      if (r) { s.project = r.project; s.stack = r.stack; }
      return !!r;
    }
  };
  return s;
}
const a = (p: TenderProject) => p.bidders.find(b => b.id === 'A')!;

test('تراجع: دفع، وتعدد التراجع، وبقاء السجل كاملاً', () => {
  const s = session(mkProject());
  s.items().handleCorrectReading(0, 'total', 1100);
  s.items().handleCorrectReading(1, 'total', 600);
  assert.equal(s.stack.length, 2);
  const logs = s.project.auditLogs.length;
  assert.ok(s.undo());
  assert.equal(a(s.project).items[1].bidderTotal, 1000);
  assert.equal(a(s.project).items[0].bidderTotal, 1100);
  assert.equal(s.project.auditLogs.length, logs + 1);
  assert.equal(s.project.auditLogs[0].action, 'تراجع عن إجراء');
  assert.equal(s.project.auditLogs[0].bidderId, 'A');
  assert.ok(s.project.auditLogs[0].details.startsWith('تراجع عن: تصحيح قراءة — '));
  assert.ok(s.undo());
  assert.equal(a(s.project).items[0].bidderTotal, 1000);
  assert.equal(s.project.auditLogs.length, logs + 2);
  assert.equal(s.undo(), false);
});

test('الكتابة المطوية في قيد واحد عنصر واحد يعيد القيمة الأولى', () => {
  const s = session(mkProject());
  s.items().handleUpdateItem(0, 'description', 'ك');
  s.items().handleUpdateItem(0, 'description', 'كر');
  s.items().handleUpdateItem(0, 'description', 'كرسي');
  assert.equal(s.stack.length, 1);
  assert.equal(s.stack[0].logId, s.project.auditLogs[0].id);
  assert.ok(s.undo());
  assert.equal(a(s.project).items[0].description, 'فقرة 1');
});

test('حفظ بلا قيد: المجهز المعروض يُتجاهل، وتغيير بيانات صامت يُسقط عناصر المناقصة', () => {
  const s = session(mkProject());
  s.items().handleCorrectReading(0, 'total', 1100);
  s.bidders().selectBidder('B');
  assert.equal(s.stack.length, 1);
  assert.ok(undoableEntry(s.stack, s.project));
  s.bidders().selectBidder('A');
  s.items().handleUpdateItem(0, 'unit', 'طن');
  assert.equal(s.stack.length, 0);
});

test('قيد خارج المكدس يبطل التراجع ويقطع السلسلة', () => {
  const s = session(mkProject());
  s.items().handleCorrectReading(0, 'total', 1100);
  s.project = addAuditLog(s.project, 'استعادة من نسخة احتياطية', 'x');
  assert.equal(undoableEntry(s.stack, s.project), null);
  assert.equal(s.undo(), false);
  s.items().handleCorrectReading(1, 'total', 600);
  assert.equal(s.stack.length, 1);
});

test(`المكدس لا يزيد على ${UNDO_LIMIT}`, () => {
  const s = session(mkProject());
  for (let i = 1; i <= UNDO_LIMIT + 3; i++) s.items().handleCorrectReading(0, 'total', 1000 + i);
  assert.equal(s.stack.length, UNDO_LIMIT);
});

test('المجهز النشط يبقى إن وُجد، وإلا يعود إلى ما قبل', () => {
  const s = session(mkProject());
  s.items().handleCorrectReading(0, 'total', 1100);
  s.bidders().selectBidder('B');
  s.undo();
  assert.equal(s.project.activeBidderId, 'B');
  const t = session(mkProject());
  t.bidders().handleAddNewBidder('ج');
  t.undo();
  assert.equal(t.project.bidders.length, 2);
  assert.equal(t.project.activeBidderId, 'A');
});

test('حذف مجهز: قيد بمعرّفه، وسجل مبادراته يُحذف، والتراجع يعيدهما ويظهر في سجل العطاء', () => {
  const s = session({ ...mkProject(), preferenceInitiatives: [{ bidderId: 'B', hasInitiative: false, items: [] }] });
  s.bidders().handleDeleteBidder('B');
  assert.equal(s.project.auditLogs[0].bidderId, 'B');
  assert.deepEqual(s.project.preferenceInitiatives, []);
  s.undo();
  assert.equal(s.project.bidders.length, 2);
  assert.equal(s.project.preferenceInitiatives!.length, 1);
  assert.equal(bidderRecord(s.project, 'B')!.changes[0].log.action, 'تراجع عن إجراء');
});

test('حذف الفقرة: تأكيد، وقيد يحفظ مبالغها، والتراجع يعيدها ويظهر عند كل المجهزين', () => {
  const s = session(mkProject());
  confirmAnswer = false;
  s.items().handleDeleteItem(0);
  assert.equal(a(s.project).items.length, 2);
  confirmAnswer = true;
  s.items().handleDeleteItem(0);
  assert.ok(confirms.at(-1)!.includes('فقرة 1') && confirms.at(-1)!.includes('1,000') && confirms.at(-1)!.includes('(عددها 2)'));
  const details = s.project.auditLogs[0].details;
  assert.ok(details.includes('«فقرة 1»') && details.includes('أ (1,000)') && details.includes('ب (900)'));
  assert.equal(a(s.project).items.length, 1);
  s.undo();
  for (const b of s.project.bidders) assert.equal(b.items.length, 2);
  for (const id of ['A', 'B']) {
    const change = bidderRecord(s.project, id)!.changes[0];
    assert.equal(change.log.action, 'تراجع عن إجراء');
    assert.equal(change.shared, true);
  }
  assert.equal(correctionKind('تراجع عن إجراء'), null);
});

test('إلغاء تصحيح خطأ الضرب: يعود المدوَّن مؤشَّراً بقيد واحد', () => {
  const s = session(mkProject([row(1, 100, 900)]));
  s.items().handleUpdateItemFields(0, { bidderTotal: 1000, hasMathError: false }, ADOPTION_ACTIONS.math);
  assert.equal(correctionSummary(a(s.project).items[0]), 'صُحّحت بقرار اللجنة: دوّن المجهز (المبلغ 900) واعتُمد (المبلغ 1,000)');
  const n = s.project.auditLogs.length;
  s.items().handleCancelCommitteeCorrection(0);
  const item = a(s.project).items[0];
  assert.equal(item.bidderTotal, 900);
  assert.equal(item.hasMathError, true);
  assert.equal(s.project.auditLogs.length, n + 1);
  const log = s.project.auditLogs[0];
  assert.deepEqual([log.action, log.bidderId, log.oldValue, log.newValue], ['إلغاء تصحيح اللجنة', 'A', 1000, 900]);
  assert.equal(correctionKind(log.action), 'committee');
});

test('إلغاء اعتماد التفقيط سعراً: يعود المفرد المحفوظ في originalUnitPrice', () => {
  const s = session(mkProject([row(1, 100, 1000, { writtenText: 'مائتان' })]));
  s.items().handleUpdateItemFields(0, {
    originalUnitPrice: 100, enteredUnitPrice: 200, bidderUnitPrice: 200, bidderTotal: 2000, hasTextDiscrepancy: false, hasMathError: false
  }, ADOPTION_ACTIONS.unit);
  s.items().handleCancelCommitteeCorrection(0);
  const item = a(s.project).items[0];
  assert.deepEqual([item.enteredUnitPrice, item.bidderTotal, item.originalUnitPrice], [100, 1000, undefined]);
  assert.equal(item.hasTextDiscrepancy, true);
});

test('إلغاء اعتماد آلاف التفقيط: يعود نص المجهز والأرقام كما هي', () => {
  const s = session(mkProject([row(1, 3500, 35000, { writtenText: 'ثلاثة وخمسمائة' })]));
  s.items().handleAdoptTafqeetThousands(0, 'ثلاثة آلاف وخمسمائة');
  s.items().handleCancelCommitteeCorrection(0);
  const item = a(s.project).items[0];
  assert.equal(item.writtenText, 'ثلاثة وخمسمائة');
  assert.equal(item.originalWrittenText, undefined);
  assert.equal(item.bidderTotal, 35000);
  assert.equal(item.hasTextDiscrepancy, true);
});

test('بلا مبلغ مدوَّن محفوظ لا يُعرض الإلغاء ولا يُصفَّر شيء', () => {
  const s = session(mkProject());
  const p = s.project;
  s.project = { ...p, bidders: p.bidders.map(b => b.id !== 'A' ? b : {
    ...b, items: b.items.map((it, i) => i ? it : { ...it, originalUnitPrice: 5, enteredBidderTotal: undefined })
  }) };
  assert.equal(canCancelCommitteeCorrection(a(s.project).items[0], 'A', []), false);
  s.items().handleCancelCommitteeCorrection(0);
  assert.equal(a(s.project).items[0].bidderTotal, 1000);
});

test('الاعتماد المتراجَع عنه لا يُقرأ: لا سبب تصحيح ولا تنبيه تأخر موقف', () => {
  const s = session(mkProject([row(1, 100, 900)]));
  s.items().handleUpdateItemFields(0, { bidderTotal: 1000, hasMathError: false }, ADOPTION_ACTIONS.math);
  const adopted = a(s.project).items[0];
  assert.ok(findAdoption(adopted, 'A', s.project.auditLogs));
  s.undo();
  assert.equal(findAdoption(adopted, 'A', s.project.auditLogs), undefined);
  assert.equal(liveLogs(s.project.auditLogs).length, s.project.auditLogs.length - 1);

  const t = session({ ...mkProject(), statusLog: [{ id: 's', stage: 'analysis', recordedAt: '2026-01-02T00:00:00.000Z' }] });
  t.bidders().handleUpdateBidderStatus('B', 'recommended');
  t.project = { ...t.project, statusLog: [{ id: 's', stage: 'analysis', recordedAt: new Date(Date.now() + 1000).toISOString() }] };
  // اختيار ثانٍ بعد تسجيل الموقف ثم التراجع عنه: لا يبقى «بعد تسجيل هذا الموقف»
  const at = new Date(Date.now() + 5000).toISOString();
  t.bidders().handleUpdateBidderStatus('A', 'recommended');
  t.project = { ...t.project, auditLogs: t.project.auditLogs.map((l, i) => i < 2 ? { ...l, timestamp: at } : l) };
  assert.ok(statusLag(t.project));
  t.undo();
  assert.equal(statusLag(t.project), null);
});

test('توريث اللجنة من أحدث مناقصة فيها أسماء عدا التجريبية', () => {
  const p = (id: string, chairman: string, updatedAt: string) =>
    ({ ...mkProject(), id, committeeChairman: chairman, committeeMembers: chairman ? [`عضو ${chairman}`] : [], updatedAt });
  assert.equal(inheritedCommittee([p('project-1', 'تجريبي', '2026-09-01'), p('x', '', '2026-08-01')]), undefined);
  assert.deepEqual(
    inheritedCommittee([p('a', 'قديم', '2026-01-01'), p('b', 'أحدث', '2026-05-01'), p('c', '', '2026-07-01'), p('project-1', 'تجريبي', '2026-09-01')]),
    { committeeChairman: 'أحدث', committeeMembers: ['عضو أحدث'] }
  );
});

test('تبديل المجهز بعد حفظ في النقرة نفسها لا يمحوه (استئناف العرض الموزون)', () => {
  const s = session(mkProject());
  const ctx = s.ctx();
  createItemHandlers(ctx).handleUpdateStatedTotal(5000);
  createBidderHandlers(ctx, { closeSettings: () => {} }).selectBidder('B');
  assert.equal(a(s.project).statedTotal, 5000);
  assert.equal(s.project.activeBidderId, 'B');
  assert.ok(s.undo());
  assert.equal(a(s.project).statedTotal, undefined);
});
