// مفتاح مطابقة أسماء الأشخاص والشركات: للتنبيه وحده، ولا يغيّر الاسم المخزَّن. المفتاح الفارغ لا يطابق شيئاً.
import { normalizeArabicWord } from './bidderAuditEngine';

const words = (name?: string): string[] => {
  const text = normalizeArabicWord(
    (name ?? '')
      .normalize('NFKC')
      // المحارف الخفية وعلامات الاتجاه، وما بقي من التشكيل
      .replace(/[\u00AD\u061C\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF\u0653-\u065F\u0670]/g, '')
      .replace(/ی/g, 'ي')
      .replace(/ک/g, 'ك')
  )
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    // الأسماء المركبة تُكتب موصولة ومفصولة: عبد الله وعبدالله، نور الدين ونورالدين
    .replace(/(^| )عبد /g, '$1عبد')
    .replace(/ الدين(?= |$)/g, 'الدين');
  return text ? text.split(' ') : [];
};

// بصيغتها بعد التوحيد (التاء المربوطة هاء)
const TITLES = new Set(['السيد', 'السيده', 'المهندس', 'المهندسه', 'الدكتور', 'الدكتوره', 'الحاج', 'الحاجه', 'م', 'د']);
// صيغ الشكل القانوني في آخر اسم الشركة (ذ.م.م تصير ثلاث كلمات بعد حذف النقاط)
const LEGAL_FORMS = ['المحدوده', 'محدوده', 'ذ م م', 'ش م م', 'م م', 'ذمم'].map(f => f.split(' '));

export function personKey(name?: string): string {
  const w = words(name);
  while (w.length && TITLES.has(w[0])) w.shift();
  return w.join(' ');
}

export function companyKey(name?: string): string {
  const w = words(name);
  while (w[0] === 'شركه') w.shift();
  for (;;) {
    const form = LEGAL_FORMS.find(f => f.length <= w.length && f.every((x, i) => w[w.length - f.length + i] === x));
    if (!form) return w.join(' ');
    w.length -= form.length;
  }
}
