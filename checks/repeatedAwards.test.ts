// الإحالة المتكررة على الشركة نفسها (ضوابط رقم (5) أولاً/5): تنبيه من المناقصات المحفوظة
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { ordinalOrder, repeatedAwards } from '../src/utils/repeatedAwards';
import { awardBlockers, needsAwardDialog } from '../src/utils/awardBlockers';
import { localDate } from '../src/utils/localDate';
import type { AuditLogEntry, StatusEntry, TenderProject } from '../src/types/tender';

interface Opts { year?: number; chosen?: boolean; status?: StatusEntry[]; logs?: AuditLogEntry[]; updated?: string }

let seq = 0;
const tender = (number: string, company: string, opts: Opts = {}): TenderProject => {
  const p = createNewTenderProject({ title: `تجهيز ${number}`, referenceNumber: number, contractType: 'supply', budgetType: 'operating', bidderNames: [company] });
  const calc = calculateBOQMetrics([{ id: '1', itemNo: '1', description: '1', quantity: 1, estimatedTotal: 1000, bidderTotal: 900, enteredBidderTotal: 900, enteredUnitPrice: 900 }], 20);
  return {
    ...p,
    // معرّف createNewTenderProject من الوقت فيتكرر داخل المللي ثانية الواحدة
    id: `t${++seq}`,
    bidders: p.bidders.map(b => ({ ...b, items: calc.items, totals: calc.totals, status: opts.chosen === false ? 'pending' as const : 'recommended' as const })),
    statusLog: opts.status,
    auditLogs: opts.logs ?? [],
    updatedAt: opts.updated ?? `${opts.year ?? 2026}-06-15T12:00:00Z`
  };
};
const current = tender('9 / 26 / 9000', 'شركة النور المحدودة', { chosen: false });
const TODAY = '2026-12-30';
const run = (others: TenderProject[], p = current) => repeatedAwards(p, p.bidders[0].id, [p, ...others], TODAY);
const three = () => ['1', '2', '3'].map(n => tender(`${n} / 26 / 9000`, 'النور'));

test('ثلاث سابقة في السنة تكفي، واثنتان لا', () => {
  const r = run(three())!;
  assert.equal(r.year, 2026);
  assert.deepEqual(r.previous.map(x => x.orderNumber), ['1 / 26 / 9000', '2 / 26 / 9000', '3 / 26 / 9000']);
  assert.equal(r.previous[0].title, 'تجهيز 1 / 26 / 9000');
  assert.equal(run(three().slice(0, 2)), null);
});

test('لا تُعدّ: بلا اختيار اللجنة، وشركة أخرى، وإعادة إعلان، وسنة أخرى', () => {
  const [a, b] = three();
  const others = [
    tender('4 / 26 / 9000', 'النور', { chosen: false }),
    tender('5 / 26 / 9000', 'الفجر'),
    tender('6 / 26 / 9000', 'النور', { status: [{ id: 's', stage: 'readvertise', recordedAt: '2026-05-01T00:00:00Z' }] }),
    tender('7 / 25 / 9000', 'النور', { year: 2025 })
  ];
  assert.equal(run([a, b, ...others]), null);
});

test('الرقم الواحد يُعدّ مرة، ورقم المناقصة المعنية لا يُعدّ، والفارغ لا يُجمع', () => {
  const [a, b] = three();
  assert.equal(run([a, b, tender('2/26/9000', 'النور'), tender('9/26/9000', 'النور')]), null);
  assert.equal(run([a, tender('', 'النور'), tender('', 'النور')])!.previous.length, 3);
});

test('التاريخ: مذكرة «تمت الإحالة»، ثم قيد اختيار الترسية الحي، ثم آخر تحديث', () => {
  const [a, b] = three();
  const log = (id: string, timestamp: string, extra: Partial<AuditLogEntry> = {}): AuditLogEntry =>
    ({ id, timestamp, userName: 'x', action: 'تحديث حالة العطاء', details: 'تم تعديل حالة المجهز (النور) إلى (recommended)', ...extra });
  const byMemo = tender('3 / 26 / 9000', 'النور', { year: 2025, status: [{ id: 's', stage: 'referred', memoDate: '2026-02-01', recordedAt: '2025-01-01T00:00:00Z' }] });
  assert.equal(run([a, b, byMemo])!.previous[0].date, '2026-02-01');
  const byLog = tender('3 / 26 / 9000', 'النور', { year: 2025, logs: [log('l', '2026-03-05T12:00:00Z')] });
  assert.equal(run([a, b, byLog])!.previous[0].date, '2026-03-05');
  // قيد تُروجع عنه لا يسري
  const undone = tender('3 / 26 / 9000', 'النور', { year: 2025, logs: [log('u', '2026-04-01T00:00:00Z', { action: 'تراجع عن إجراء', details: '', undoneLogIds: ['l'] }), log('l', '2026-03-05T12:00:00Z')] });
  assert.equal(run([a, b, undone]), null);
});

test('سنة المناقصة المعنية من تاريخ اختيارها إن اختيرت', () => {
  const old = tender('9 / 25 / 9000', 'النور', { year: 2025 });
  const others = ['1', '2', '3'].map(n => tender(`${n} / 25 / 9000`, 'النور', { year: 2025 }));
  assert.equal(run(others, old)!.year, 2025);
});

test('السابق وحده يُعدّ: إحالات بعد تاريخ هذه لا تدخل', () => {
  const memo = (memoDate: string): Opts => ({ status: [{ id: 's', stage: 'referred', memoDate, recordedAt: '2026-12-01T00:00:00Z' }] });
  const first = tender('9 / 26 / 9000', 'النور', memo('2026-01-10'));
  const later = ['1', '2', '3'].map((n, i) => tender(`${n} / 26 / 9000`, 'النور', memo(`2026-0${i + 2}-10`)));
  assert.equal(run(later, first), null);
  assert.equal(run(later, tender('9 / 26 / 9000', 'النور', memo('2026-06-10')))!.previous.length, 3);
});

test('بديل عن فائز سابق: السنة من اليوم لا من تاريخ اختيار الأول', () => {
  const base = tender('9 / 25 / 9000', 'الفجر', { year: 2025 });
  const p = { ...base, bidders: [...base.bidders, { ...current.bidders[0], id: 'alt' }] };
  assert.equal(repeatedAwards(p, 'alt', [p, ...three()], TODAY)!.year, 2026);
});

test('العدد الترتيبي', () => {
  assert.equal(ordinalOrder(4), 'الرابعة');
  assert.equal(ordinalOrder(10), 'العاشرة');
  assert.equal(ordinalOrder(11), 'رقم 11');
});

test('في موانع الترسية تنبيه لا مانع', () => {
  const y = localDate().slice(0, 4);
  const others = ['1', '2', '3'].map(n => tender(`${n} / 26 / 9000`, 'النور', { updated: `${y}-06-15T12:00:00Z` }));
  const a = awardBlockers(current, current.bidders[0].id, [current, ...others]);
  assert.deepEqual(a.warnings.map(w => w.kind), ['repeatedAward']);
  assert.deepEqual(a.blocks, []);
  assert.equal(needsAwardDialog(a), true);
  assert.deepEqual(awardBlockers(current, current.bidders[0].id).warnings, []);
});
