// إلغاء استبعاد عطاء (src/utils/readmission.ts): حفظ السند والحالة معاً، والسجل، والتنظيف عند التحميل
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNewTenderProject } from '../src/utils/storageService';
import { createExclusionHandlers } from '../src/app/exclusionHandlers';
import { cleanReadmission, readmissionLine, sanitizeReadmission } from '../src/utils/readmission';
import { isUntouchedBidder } from '../src/utils/placeholderBidder';
import { bidderRecord } from '../src/utils/bidderRecord';
import type { Bidder, TenderProject } from '../src/types/tender';

const mkProject = (status: Bidder['status'], extra: Partial<Bidder> = {}): TenderProject => {
  const base = createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'supply', budgetType: 'operating', bidderNames: ['شركة أ'] });
  return { ...base, updatedAt: '2020-01-01T00:00:00.000Z', bidders: [{ ...base.bidders[0], status, ...extra }] };
};
const run = (p: TenderProject, status: 'pending' | 'qualified', input: Parameters<ReturnType<typeof createExclusionHandlers>['handleReadmitBidder']>[2]) => {
  let saved: TenderProject | undefined;
  createExclusionHandlers(p, x => { saved = x; }).handleReadmitBidder(p.bidders[0].id, status, input);
  return saved;
};

test('إلغاء الاستبعاد يغيّر الحالة وتحفظ السند وتبقي أسباب الاستبعاد وتكتب قيداً واحداً', () => {
  const p = mkProject('disqualified', { exclusionReasons: [{ ground: 'technical' }] });
  const saved = run(p, 'qualified', { letterNo: ' 77 ', letterDate: '2026-03-07', note: ' سُجّل الاستبعاد خطأً ' })!;
  const b = saved.bidders[0];
  assert.equal(b.status, 'qualified');
  assert.deepEqual(b.exclusionReasons, [{ ground: 'technical' }]);
  assert.equal(b.readmission?.letterNo, '77');
  assert.equal(b.readmission?.note, 'سُجّل الاستبعاد خطأً');
  assert.equal(readmissionLine(b.readmission!), 'كتاب (77) بتاريخ 07/03/2026 — سُجّل الاستبعاد خطأً');
  assert.notEqual(saved.updatedAt, p.updatedAt);
  assert.equal(saved.auditLogs.length, p.auditLogs.length + 1);
  const log = saved.auditLogs[0].action === 'إلغاء استبعاد عطاء' ? saved.auditLogs[0] : saved.auditLogs.at(-1)!;
  assert.equal(log.action, 'إلغاء استبعاد عطاء');
  assert.equal(log.bidderId, b.id);
  assert.ok(log.details.includes('عدم المطابقة الفنية') && log.details.includes('كتاب (77)'), log.details);
  assert.ok(bidderRecord(saved, b.id)!.changes.some(c => c.log.action === 'إلغاء استبعاد عطاء'));
});

test('بلا سند: تتغير الحالة ويبقى سجل بوقته وحده فيُضاف السند لاحقاً، ويُمحى سند سابق', () => {
  const p = mkProject('disqualified', { readmission: { letterNo: '1', recordedAt: '2026-01-01' } });
  const b = run(p, 'pending', {})!.bidders[0];
  assert.equal(b.status, 'pending');
  assert.equal(b.readmission?.letterNo, undefined);
  assert.ok(b.readmission?.recordedAt);
  assert.equal(readmissionLine(b.readmission!), 'بلا سند مسجَّل');
  const loaded = mkProject('pending', { readmission: b.readmission });
  assert.equal(sanitizeReadmission(loaded), loaded);
  assert.equal(run(loaded, 'pending', { letterNo: '9' })!.bidders[0].readmission?.letterNo, '9');
});

test('تعديل السند لعطاء غير مستبعد لا يغيّر حالته', () => {
  const p = mkProject('recommended', { readmission: { letterNo: '1', recordedAt: '2026-01-01' } });
  const saved = run(p, 'qualified', { letterNo: '2' })!;
  assert.equal(saved.bidders[0].status, 'recommended');
  assert.equal(saved.bidders[0].readmission?.letterNo, '2');
  assert.ok(saved.auditLogs.some(l => l.action === 'تعديل سند إلغاء الاستبعاد'));
});

test('تعديل بلا تغيير لا يحفظ شيئاً', () => {
  const p = mkProject('qualified', { readmission: { letterNo: '1', recordedAt: '2026-01-01' } });
  assert.equal(run(p, 'qualified', { letterNo: '1' }), undefined);
});

test('تصحيح يغيّر الحقل ولا يغيّر السطر المعروض يُحفظ', () => {
  const p = mkProject('qualified', { readmission: { note: 'كتاب (77)', recordedAt: '2026-01-01' } });
  assert.equal(run(p, 'qualified', { letterNo: '77' })!.bidders[0].readmission?.letterNo, '77');
});

test('التنظيف عند التحميل: تاريخ فاسد يُسقط، وسجل فارغ يُحذف، والسليم كما هو', () => {
  assert.equal(cleanReadmission({ letterDate: 'x', recordedAt: '' }), undefined);
  assert.equal(cleanReadmission(null), undefined);
  assert.equal(cleanReadmission({ letterNo: 5, note: ' ' }), undefined);
  const good = mkProject('qualified', { readmission: { letterNo: '1', recordedAt: '2026-01-01' } });
  assert.equal(sanitizeReadmission(good), good);
  const bad = mkProject('qualified', { readmission: { letterNo: '1', letterDate: 'x', recordedAt: '2026-01-01' } });
  const fixed = sanitizeReadmission(bad);
  assert.equal(fixed.bidders[0].readmission?.letterDate, undefined);
  assert.equal(fixed.updatedAt, bad.updatedAt);
});

test('مجهز له سند إلغاء استبعاد ليس فارغاً لم يُمسّ', () => {
  const p = mkProject('pending', { readmission: { note: 'س', recordedAt: '2026-01-01' } });
  assert.equal(isUntouchedBidder(p, p.bidders[0]), false);
});

test('الاستبعاد الفني لا يُلغى بلا سبب مكتوب، ولا يُحفظ شيء', () => {
  const p = mkProject('disqualified', { exclusionReasons: [{ ground: 'technical' }] });
  let saved: TenderProject | undefined;
  const h = createExclusionHandlers(p, x => { saved = x; });
  assert.ok(h.handleReadmitBidder(p.bidders[0].id, 'pending', { letterNo: '1' }));
  assert.equal(saved, undefined);
  assert.equal(h.handleReadmitBidder(p.bidders[0].id, 'pending', { note: 'سُجّل خطأً' }), null);
  assert.ok(saved);
});
