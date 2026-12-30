// تساوي الأسعار: حال المبادرات ومصدرها، وخطوة الدراسة، وتنبيه الترسية
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateBOQMetrics } from '../src/utils/calculations';
import { createNewTenderProject } from '../src/utils/storageService';
import { awardBlockers } from '../src/utils/awardBlockers';
import { equalTie } from '../src/utils/equalTie';
import { stageStep } from '../src/utils/tenderPath';
import { cleanPreferenceRecord, initiativeSourceDefault, initiativeState, newInitiativeSource, recordFromDraft, sanitizePreferenceInitiatives } from '../src/utils/preferenceBasis';
import { createPreferenceHandlers } from '../src/app/preferenceHandlers';
import type { Bidder, PreferenceItem, PreferenceRecord, TenderProject } from '../src/types/tender';

const item: PreferenceItem = { type: 'أخرى', description: 'وصف' };
const rec = (bidderId: string, extra: Partial<PreferenceRecord> = {}): PreferenceRecord => ({ bidderId, hasInitiative: false, items: [], ...extra });
const mkBidder = (id: string, total: number): Bidder => {
  const { items, totals } = calculateBOQMetrics([{ itemNo: 1, quantity: 1, estimatedTotal: 1000, bidderTotal: total }], 20);
  return { id, name: id, submissionDate: '2026-01-01', items, totals, status: 'pending' };
};
const mkProject = (bidders: Bidder[], records?: PreferenceRecord[]): TenderProject => ({
  ...createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['x'] }),
  deviationThreshold: 20, bidders, activeBidderId: bidders[0].id, ...(records ? { preferenceInitiatives: records } : {})
});

test('مصدر المبادرة الافتراضي', () => {
  assert.equal(initiativeSourceDefault(undefined), '');
  assert.equal(initiativeSourceDefault(rec('a')), 'request');
  assert.equal(initiativeSourceDefault(rec('a', { hasInitiative: true, items: [item] }), item), 'bid');
  assert.equal(initiativeSourceDefault(rec('a', { hasInitiative: true, items: [item] }), { ...item, completedOnRequest: true }), 'request');
  assert.equal(initiativeSourceDefault(rec('a', { hasInitiative: true, items: [item] })), '');
});

test('حال المبادرة، و«طُلبت ولم يقدّم» مع «لا» وحدها', () => {
  assert.equal(initiativeState(undefined), 'unrecorded');
  assert.equal(initiativeState(rec('a')), 'toRequest');
  assert.equal(initiativeState(rec('a', { requestedNoReply: true })), 'noReply');
  assert.equal(initiativeState(rec('a', { hasInitiative: true, items: [item] })), 'withBid');
  assert.equal(initiativeState(rec('a', { hasInitiative: true, items: [{ ...item, completedOnRequest: true }] })), 'onRequest');
  assert.equal(cleanPreferenceRecord(rec('a', { hasInitiative: true, items: [item], requestedNoReply: true }))!.requestedNoReply, undefined);
  const p = mkProject([mkBidder('a', 900)], [rec('a', { requestedNoReply: true })]);
  assert.equal(sanitizePreferenceInitiatives(p), p);
});

test('المتساوية: إشعار وخطوة وتنبيه حتى تُحسم؛ والمتقاربة غير المتساوية بلا شيء', () => {
  const p = mkProject([mkBidder('a', 900), mkBidder('b', 900)], [rec('a')]);
  assert.deepEqual(equalTie(p)!.bids.map(b => b.state), ['toRequest', 'unrecorded']);
  assert.equal(equalTie(p)!.settled, false);
  assert.match(stageStep(p, 'study')!.text, /تُطلب المبادرات/);
  assert.deepEqual(awardBlockers(p, 'a').warnings, [{ kind: 'initiativesNotRequested', names: ['a', 'b'] }]);

  let saved: TenderProject | undefined;
  createPreferenceHandlers(p, x => { saved = x; }).handleSavePreferenceInitiatives([
    rec('a', { requestedNoReply: true }), rec('b', { hasInitiative: true, items: [{ ...item, completedOnRequest: true }] })
  ]);
  assert.match(saved!.auditLogs[0].details, /طُلبت منه المبادرات ولم يقدّم/);
  assert.equal(equalTie(saved!)!.settled, true);
  assert.doesNotMatch(stageStep(saved!, 'study')!.text, /تُطلب المبادرات/);
  assert.deepEqual(awardBlockers(saved!, 'a').warnings, []);

  const close = mkProject([mkBidder('a', 900), mkBidder('b', 905)]);
  assert.equal(equalTie(close), null);
  assert.deepEqual(awardBlockers(close, 'a').warnings, []);
});

test('من المسودة إلى السجل: المصدر، وما سُجّل يبقى، و«نعم» بلا مبادرة تُرفض، و«لا» بقائمة فارغة', () => {
  const noRecord = rec('a');
  assert.equal(newInitiativeSource(noRecord, true, true), 'bid');
  assert.equal(newInitiativeSource(noRecord, false, false), 'bid');
  assert.equal(newInitiativeSource(noRecord, false, true), 'request');
  assert.equal(newInitiativeSource(undefined, false, true), '');

  const draft = { type: 'أخرى', description: 'وصف', value: '', source: 'request' as const };
  const d = (answer: 'yes' | 'no', items = [draft], requestedNoReply = false) => ({ answer, items, requestedNoReply });
  assert.deepEqual(recordFromDraft('a', 'أ', d('yes'), false), { record: rec('a', { hasInitiative: true, items: [{ ...item, completedOnRequest: true }] }) });
  assert.deepEqual(recordFromDraft('a', 'أ', d('no', [draft], true), false), { record: rec('a', { requestedNoReply: true }) });
  assert.deepEqual(recordFromDraft('a', 'أ', d('yes', []), false), { error: 'اكتب مبادرة عطاء (أ) أو اختر «لا»' });
  assert.deepEqual(recordFromDraft('a', 'أ', d('yes', [{ ...draft, description: ' ' }]), false), { error: 'اكتب مبادرة عطاء (أ) أو اختر «لا»' });
  assert.ok('error' in recordFromDraft('a', 'أ', d('yes', [{ ...draft, source: '' as never }]), true)!);
  assert.equal(recordFromDraft('a', 'أ', { answer: null, items: [], requestedNoReply: false }, false), null);
});
