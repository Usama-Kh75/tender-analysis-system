// أدوار أعمدة الاستيراد (src/utils/importColumns.ts) ووحدة استيراد الكلفة التخمينية
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { autoDetectRoles, duplicateRoleMessage } from '../src/utils/importColumns';

const role = (header: string, doc: 'bidder' | 'estimated' | 'both' = 'bidder') => autoDetectRoles([header], doc)[0];

test('السعر أو المفرد التخميني يُتجاهل، والمبلغ التخميني وحده يُقرأ', () => {
  for (const h of ['السعر التخميني', 'سعر المفرد التخميني', 'المفرد التخميني', 'مبلغ المفرد التخميني', 'Estimated Unit Price', 'Estimated Price',
    'كلفة الوحدة التخمينية', 'الكلفة التخمينية للوحدة', 'Estimated Rate'])
    assert.equal(role(h, 'estimated'), 'ignore', h);
  for (const h of ['المبلغ التخميني', 'السعر التخميني الكلي', 'السعر التخميني الإجمالي', 'مجموع السعر التخميني', 'الكلفة التخمينية', 'Estimated Total Price', 'Estimated Total'])
    assert.equal(role(h, 'estimated'), 'estimatedTotal', h);
});

test('سعر الوحدة والسعر وحده سعر مفرد، والسعر الكلي أو الإجمالي مبلغ', () => {
  for (const h of ['سعر الوحدة', 'السعر', 'سعر المفرد', 'سعر المادة', 'Unit Price'])
    assert.equal(role(h), 'unitPrice', h);
  for (const h of ['السعر الكلي', 'السعر الإجمالي', 'سعر اجمالي', 'Total Price'])
    assert.equal(role(h), 'bidderTotal', h);
  assert.equal(role('السعر الكلي', 'estimated'), 'estimatedTotal');
});

test('التفقيط والأعمدة المحسوبة تسبق السعر', () => {
  assert.equal(role('سعر المفرد كتابةً'), 'writtenText');
  assert.equal(role('سعر الوحدة كتابة'), 'writtenText');
  assert.equal(role('الكمية × المفرد'), 'ignore');
  assert.equal(role('السعر الموزون'), 'ignore');
});

test('عمود الوحدة', () => {
  for (const h of ['الوحدة', 'وحدة', 'وحدة القياس', 'Unit']) assert.equal(role(h), 'unit', h);
});

test('أعمدة ملف حقيقي: كلفة تخمينية وعطاء', () => {
  assert.deepEqual(
    autoDetectRoles(['ت', 'المادة', 'الوحدة', 'الكمية', 'السعر التخميني', 'المبلغ التخميني'], 'estimated'),
    ['itemNo', 'description', 'unit', 'quantity', 'ignore', 'estimatedTotal']);
  assert.deepEqual(autoDetectRoles(['سعر الوحدة', 'المبلغ'], 'bidder'), ['unitPrice', 'bidderTotal']);
});

test('دوران متكرران: الرسالة تسمّي العمودين والدور', () => {
  const headers = ['المبلغ', 'الإجمالي', 'ملاحظات', 'أخرى'];
  const msg = duplicateRoleMessage(headers, ['bidderTotal', 'bidderTotal', 'ignore', 'ignore']);
  assert.match(msg!, /«المبلغ» و«الإجمالي»/);
  assert.match(msg!, /مبلغ الفقرة رقماً/);
  assert.equal(duplicateRoleMessage(headers, ['bidderTotal', 'unitPrice', 'ignore', 'ignore']), null);
});
