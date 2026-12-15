// سبب فشل التحديث (src/utils/updateFailure.ts): قراءة ردّ عامل الخدمة ونص الرسالة لكل سبب
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseWorkerReply, updateFailureText } from '../src/utils/updateFailure';

test('ردّ النجاح true فقط', () => {
  assert.equal(parseWorkerReply(true), true);
  assert.deepEqual(parseWorkerReply(false), { kind: 'unknown' });   // عامل خدمة قديم
  assert.deepEqual(parseWorkerReply(undefined), { kind: 'unknown' });
  assert.deepEqual(parseWorkerReply('true'), { kind: 'unknown' });
});

test('أسباب عامل الخدمة الجديد: http بالرمز، وشبكة، وتخزين', () => {
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'http', status: 404 }), { kind: 'http', status: 404 });
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'network' }), { kind: 'network' });
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'storage' }), { kind: 'storage' });
});

test('ردّ مشوَّه لا يُنتج سبباً مختلقاً', () => {
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'http' }), { kind: 'unknown' });            // بلا رمز
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'http', status: '404' }), { kind: 'unknown' });
  assert.deepEqual(parseWorkerReply({ ok: false, reason: 'غريب' }), { kind: 'unknown' });
  assert.deepEqual(parseWorkerReply({ ok: true, reason: 'network' }), { kind: 'unknown' });          // ok ليست false
  assert.deepEqual(parseWorkerReply(null), { kind: 'unknown' });
});

test('نص كل سبب يسمّيه، والمجهول يبقى النص العام', () => {
  assert.match(updateFailureText({ kind: 'timeout', seconds: 90 }), /المهلة \(90 ثانية\)/);
  assert.match(updateFailureText({ kind: 'http', status: 404 }), /برمز 404/);
  assert.match(updateFailureText({ kind: 'network' }), /انقطع الاتصال/);
  assert.match(updateFailureText({ kind: 'storage' }), /ذاكرة المتصفح/);
  assert.equal(updateFailureText({ kind: 'unknown' }), 'تعذّر تنزيل التحديث — تحقق من الاتصال وحاول مرة أخرى.');
});
