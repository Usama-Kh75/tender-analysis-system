// منطق حصر التركيز في النوافذ (src/utils/dialogFocus.ts): النافذة العليا، واتجاه Tab عند الحدّين
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { topModalIndex, trapTarget } from '../src/utils/dialogFocus';

test('النافذة العليا: الأعلى z-index، وعند التعادل الأحدث (الأخيرة)', () => {
  assert.equal(topModalIndex([50]), 0);
  assert.equal(topModalIndex([50, 60]), 1);
  assert.equal(topModalIndex([60, 50]), 0);
  assert.equal(topModalIndex([50, 50]), 1);
  assert.equal(topModalIndex([50, 70, 60, 70]), 3);
  assert.equal(topModalIndex([]), -1);
});

test('Tab عند آخر عنصر يعود إلى الأول، وShift+Tab عند الأول يذهب إلى الأخير', () => {
  assert.equal(trapTarget(4, 3, false), 0);
  assert.equal(trapTarget(4, 0, true), 3);
});

test('Tab داخل النافذة بعيداً عن الحدّين انتقال عادي للمتصفح', () => {
  assert.equal(trapTarget(4, 1, false), null);
  assert.equal(trapTarget(4, 2, true), null);
  assert.equal(trapTarget(4, 0, false), null);
  assert.equal(trapTarget(4, 3, true), null);
});

test('التركيز خارج النافذة يُردّ إلى حدّها: الأول مع Tab والأخير مع Shift+Tab', () => {
  assert.equal(trapTarget(4, -1, false), 0);
  assert.equal(trapTarget(4, -1, true), 3);
});

test('عنصر واحد: Tab وShift+Tab يبقيان عليه، ولا عناصر فلا تدخّل', () => {
  assert.equal(trapTarget(1, 0, false), 0);
  assert.equal(trapTarget(1, 0, true), 0);
  assert.equal(trapTarget(0, -1, false), null);
});
