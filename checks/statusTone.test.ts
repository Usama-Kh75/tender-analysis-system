import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx-js-style';
import { createNewTenderProject } from '../src/utils/storageService';
import { statusSheetRows, stageTone, TONE_STYLES, STAGE_ORDER } from '../src/utils/orderStatus';
import { buildStatusSheetWorkbook } from '../src/utils/statusSheetExcel';
import type { StatusEntry, TenderProject } from '../src/types/tender';

const entry = (o: Partial<StatusEntry>): StatusEntry => ({ id: 'e', stage: 'analysis', memoDate: '2026-10-05', recordedAt: '2026-10-05T00:00:00.000Z', ...o });
const tender = (ref: string, o: Partial<TenderProject> = {}): TenderProject =>
  ({ ...createNewTenderProject({ title: `عنوان ${ref}`, referenceNumber: ref, contractType: 'supply', budgetType: 'operating', bidderNames: ['أ'] }), ...o });

test('لون الصف: المحالة أخضر، وإعادة الإعلان لون، وقيد التحليل لون، وغيرها بلا لون', () => {
  assert.equal(stageTone('referred'), 'referred');
  assert.equal(stageTone('sentToContracts'), 'referred');
  assert.equal(stageTone('readvertise'), 'readvertise');
  for (const s of ['analysis', 'awaitingBidders', 'audit', 'reviewCommittee', 'reviewApproved', 'referralPending']) assert.equal(stageTone(s), 'inProgress', s);
  for (const s of ['returnedFromAudit', 'returnedFromReview']) assert.equal(stageTone(s), 'returned', s);
  assert.equal(TONE_STYLES.returned.excel, 'FFFEF3C7');
  // إجراء آخر (ومنه «ملغاة»)، ومرحلة مجهولة، وبلا موقف: بلا لون
  assert.equal(stageTone('other'), 'none');
  assert.equal(stageTone('غير_معروفة'), 'none');
  assert.equal(stageTone(undefined), 'none');
  // كل مرحلة معروفة لها حكم، والألوان الثلاثة مختلفة
  for (const s of STAGE_ORDER) assert.ok(['referred', 'readvertise', 'inProgress', 'returned', 'none'].includes(stageTone(s)));
  assert.equal(new Set(Object.values(TONE_STYLES).map(t => t.excel)).size, 4);
});

test('الصف يأخذ لون موقفه الحالي (آخر إدخال) في الكشف وExcel', () => {
  const projects = [
    tender('1 / 26 / 9001', { statusLog: [entry({ stage: 'analysis' }), entry({ id: 'b', stage: 'referred' })] }),
    tender('2 / 26 / 9001', { statusLog: [entry({ stage: 'readvertise' })] }),
    tender('3 / 26 / 9001', { statusLog: [entry({ stage: 'audit' })] }),
    tender('4 / 26 / 9001', { statusLog: [entry({ stage: 'other', customText: 'ملغاة' })] }),
    tender('5 / 26 / 9001')
  ];
  const rows = statusSheetRows(projects);
  assert.deepEqual(rows.map(r => r.tone), ['referred', 'readvertise', 'inProgress', 'none', 'none']);

  const ws = buildStatusSheetWorkbook(rows, '2026-12-15').Sheets['موقف الطلبيات'];
  const range = XLSX.utils.decode_range(ws['!ref']!);
  // أول صف بيانات: خلية «ت» فيه الرقم 1
  let first = -1;
  for (let r = 0; r <= range.e.r && first < 0; r++) if (ws[XLSX.utils.encode_cell({ r, c: 0 })]?.v === 1) first = r;
  assert.ok(first >= 0);
  const fillOf = (r: number) => (ws[XLSX.utils.encode_cell({ r, c: 0 })].s as { fill?: { fgColor: { rgb: string } } }).fill?.fgColor.rgb;
  assert.equal(fillOf(first), TONE_STYLES.referred.excel);
  assert.equal(fillOf(first + 1), TONE_STYLES.readvertise.excel);
  assert.equal(fillOf(first + 2), TONE_STYLES.inProgress.excel);
  assert.equal(fillOf(first + 3), undefined);
  assert.equal(fillOf(first + 4), undefined);
});
