// توحيد أسماء الأشخاص والشركات للمطابقة (nameKey)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { companyKey, personKey } from '../src/utils/nameKey';

const same = (key: (s?: string) => string, a: string, b: string) => {
  assert.notEqual(key(a), '');
  assert.equal(key(a), key(b), `${a} ≠ ${b}`);
};

test('التشكيل والتطويل والمحارف الخفية والألفات والتاء المربوطة والألف المقصورة', () => {
  same(personKey, 'أَحْمَـد إبراهيم', 'احمد ابراهيم');
  same(personKey, 'آمال\u200F علي\u200B', 'امال علي');
  same(personKey, 'حمزة موسى', 'حمزه موسي');
});

test('المسافات والترقيم و«عبد الله» وحالة الحروف اللاتينية', () => {
  same(personKey, '  عبد الله   حسن. ', 'عبدالله حسن');
  same(personKey, 'عبد الرحمن', 'عبدالرحمن');
  same(personKey, 'نور الدين عبد علي', 'نورالدين عبدعلي');
  assert.notEqual(personKey('علي حسن'), personKey('عليحسن'));
  same(personKey, 'John SMITH', 'john  smith');
});

test('اللقب في أول اسم الشخص يسقط', () => {
  for (const title of ['السيد', 'المهندس', 'الدكتور', 'الحاج', 'م.', 'د.']) same(personKey, `${title} علي كاظم`, 'علي كاظم');
  assert.notEqual(personKey('ماجد علي'), personKey('اجد علي'));
});

test('الشركة بلا «شركة» في أولها وبلا صيغة الشكل القانوني في آخرها', () => {
  for (const s of ['شركة النور المحدودة', 'النور محدودة', 'شركة النور ذ.م.م', 'النور (م.م)', 'شركه النور ش.م.م', 'النور']) same(companyKey, s, 'النور');
  // كلمات النشاط تبقى لأنها تميّز
  assert.notEqual(companyKey('شركة النور للمقاولات'), companyKey('شركة النور للتجارة'));
});

test('الاسم الفارغ مفتاحه فارغ', () => {
  for (const s of [undefined, '', '  ', '.', 'السيد']) assert.equal(personKey(s), '');
  assert.equal(companyKey('شركة'), '');
});
