// طلبات التوضيح (src/utils/clarifications.ts و src/app/clarificationHandlers.ts) وتنبيه الترسية
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject } from '../src/utils/storageService';
import { awardBlockers, needsAwardDialog } from '../src/utils/awardBlockers';
import { clarificationLine, cleanClarification, openClarificationsOf, sanitizeClarifications } from '../src/utils/clarifications';
import { createClarificationHandlers } from '../src/app/clarificationHandlers';
import { isUntouchedBidder } from '../src/utils/placeholderBidder';
import type { Bidder, Clarification, TenderProject } from '../src/types/tender';

const mkBidder = (id: string, total: number, extra: Partial<Bidder> = {}): Bidder => {
  const { items, totals } = calculateBOQMetrics([{ itemNo: 1, quantity: 1, estimatedTotal: 1000, bidderTotal: total }], 20);
  return { id, name: id, submissionDate: '2026-01-01', items, totals, status: 'pending', ...extra };
};
const mkProject = (bidders: Bidder[]): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  deviationThreshold: 20, bidders, activeBidderId: bidders[0].id, updatedAt: '2020-01-01T00:00:00.000Z'
});
const c = (id: string, extra: Partial<Clarification> = {}): Clarification => ({ id, subject: 'منهجية التنفيذ', recordedAt: '2026-01-01', ...extra });
const save = (p: TenderProject, list: Clarification[]) => {
  let saved: TenderProject | undefined;
  const error = createClarificationHandlers(p, x => { saved = x; }).handleSaveClarifications(p.bidders[0].id, list);
  return { saved, error };
};

test('الحفظ بقيد واحد بمعرّف المجهز يذكر ما تغيّر، وبلا تغيير لا يُكتب', () => {
  const p = mkProject([mkBidder('A', 900)]);
  const first = save(p, [c('1', { letterNo: ' 5 ' }), c('2')]).saved!;
  assert.equal(first.bidders[0].clarifications!.length, 2);
  assert.equal(first.bidders[0].clarifications![0].letterNo, '5');
  assert.equal(first.auditLogs.length, p.auditLogs.length + 1);
  assert.equal(first.auditLogs[0].action, 'طلبات التوضيح');
  assert.equal(first.auditLogs[0].bidderId, 'A');
  assert.notEqual(first.updatedAt, p.updatedAt);
  assert.equal(save(first, first.bidders[0].clarifications!).saved, undefined);

  const second = save(first, [c('1', { letterNo: '5', outcome: 'clear' })]).saved!;
  assert.match(second.auditLogs[0].details, /عُدّل.*أوضح المجهز.*حُذف/);
  assert.equal(second.bidders[0].status, 'pending');
  assert.equal(save(second, []).saved!.bidders[0].clarifications, undefined);
  assert.ok(save(p, [c('1', { subject: ' ' })]).error);
  assert.equal(isUntouchedBidder(first, { ...mkBidder('e', 0), clarifications: [c('1')] }), false);
});

test('المفتوح ما لا نتيجة له، وسطر العرض', () => {
  const b = mkBidder('A', 900, { clarifications: [c('1'), c('2', { outcome: 'noReply' })] });
  assert.equal(openClarificationsOf(b).length, 1);
  assert.equal(clarificationLine(c('1', { letterNo: '7', letterDate: '2026-03-07' })), 'منهجية التنفيذ — كتاب (7) بتاريخ 07/03/2026 — بانتظار التوضيح');
});

test('تنبيه لا مانع قبل الترسية، ولا يشمل المستبعد', () => {
  const p = mkProject([mkBidder('A', 900), mkBidder('B', 1100, { clarifications: [c('1')] }), mkBidder('C', 1150, { status: 'disqualified', clarifications: [c('2')] })]);
  const r = awardBlockers(p, 'A');
  assert.deepEqual(r.warnings, [{ kind: 'openClarifications', names: ['B'] }]);
  assert.equal(r.blocks.length, 0);
  assert.equal(needsAwardDialog(r), true);
});

test('التنظيف عند التحميل: السليم كما هو، والفاسد يُسقط بلا قيد', () => {
  const good = mkProject([mkBidder('A', 900, { clarifications: [c('1', { outcome: 'clear' })] })]);
  assert.equal(sanitizeClarifications(good), good);
  assert.equal(cleanClarification({ id: '1' }), undefined);
  const bad = mkProject([mkBidder('A', 900, { clarifications: [c('1', { outcome: 'x' as never, letterDate: 'y' }), { id: '2' } as never] })]);
  const fixed = sanitizeClarifications(bad);
  assert.deepEqual(fixed.bidders[0].clarifications, [c('1')]);
  assert.equal(fixed.updatedAt, bad.updatedAt);
  assert.equal(fixed.auditLogs, bad.auditLogs);
});
