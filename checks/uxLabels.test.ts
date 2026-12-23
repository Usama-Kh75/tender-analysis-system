// تسميات الواجهة: منفّذ العملية في سجل التتبع، وصيغة التاريخ، وصيغ العدد، وملصق أعداد العطاءات، وخطوة المحضر في مسار التحليل
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { addAuditLog, createNewTenderProject, createDefaultProject } from '../src/utils/storageService';
import { displayDate, displayDateTime } from '../src/utils/localDate';
import { bidCountsLabel } from '../src/utils/tenderDetails';
import { itemsWithErrorsText, offersCountText, companiesCountText, operationsCountText } from '../src/utils/arabicCount';
import { analysisPath } from '../src/utils/analysisPath';
import { calculateBOQMetrics } from '../src/utils/calculations';
import type { TenderProject } from '../src/types/tender';

const tender = (): TenderProject =>
  createNewTenderProject({ title: 'ت', referenceNumber: '1', contractType: 'works', budgetType: 'operating', bidderNames: ['أ', 'ب', 'ج'], receivedBidsCount: 3 });

test('منفّذ العملية: اسم اللجنة المحفوظ، وإلا «مستخدم النظام» ولو بلا localStorage', () => {
  const last = () => addAuditLog(tender(), 'تجربة', 'ت').auditLogs.at(-1)!.userName;
  assert.equal(last(), 'مستخدم النظام');
  (globalThis as any).localStorage = { getItem: (k: string) => (k.includes('committee') ? ' لجنة التحليل الأولى ' : null) };
  assert.equal(last(), 'لجنة التحليل الأولى');
  delete (globalThis as any).localStorage;
});

test('التاريخ والوقت بأرقام لاتينية وبتوقيت الجهاز', () => {
  const d = new Date(2026, 11, 3, 9, 5);
  assert.equal(displayDate(d.toISOString()), '03/12/2026');
  assert.equal(displayDateTime(d.toISOString()), '03/12/2026 09:05');
  assert.equal(displayDateTime('ليس تاريخاً'), '—');
});

test('صيغ العدد', () => {
  assert.deepEqual([1, 2, 3].map(offersCountText), ['عرض واحد', 'عرضان', '3 عروض']);
  assert.equal(companiesCountText(3), '3 شركات');
  assert.equal(operationsCountText(16), '16 عملية مسجلة');
  assert.equal(itemsWithErrorsText(2), 'فقرتان فيهما أخطاء');
});

test('المجهزون المسجَّلون بلا أسعار «لم تُدخل أسعارها بعد»، والباقي وحده «لم يُسجَّل سببه»', () => {
  assert.equal(bidCountsLabel(tender()), 'العطاءات: 3 مستلمة · 3 لم تُدخل أسعارها بعد');
  assert.equal(bidCountsLabel({ ...tender(), receivedBidsCount: 5 }), 'العطاءات: 5 مستلمة · 3 لم تُدخل أسعارها بعد · 2 لم يُسجَّل سببه');
});

test('خطوة المحضر لا تُنجز بموقف «قيد التحليل»، وتُنجز بخروج الطلبية من اللجنة', () => {
  const calc = calculateBOQMetrics([{ itemNo: 1, description: 'أ', quantity: 1, estimatedTotal: 1000, bidderTotal: 900 }], 20);
  const base = tender();
  const p: TenderProject = { ...base, bidders: [{ ...base.bidders[0], items: calc.items, totals: calc.totals, status: 'recommended' }] };
  const step = (stage: 'analysis' | 'referralPending') =>
    analysisPath({ ...p, statusLog: [{ id: 's', stage, recordedAt: '2026-11-01T00:00:00.000Z' }] })
      .flatMap(s => s.steps).find(s => s.text.startsWith('معاينة المحضر'))!.state;
  assert.equal(step('analysis'), 'current');
  assert.equal(step('referralPending'), 'done');
});

test('المناقصة التجريبية عنوانها يبدأ بـ«مثال تجريبي: »', () => {
  assert.ok(createDefaultProject().title.startsWith('مثال تجريبي: '));
});
