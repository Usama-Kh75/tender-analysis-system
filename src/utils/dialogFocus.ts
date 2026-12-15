// منطق نقي لحصر التركيز في النوافذ (يستعمله useDialogFocus، ويُختبر بلا DOM)

// ما يقبل التركيز داخل نافذة
export const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';

// أي النوافذ المفتوحة هي العليا: الأعلى z-index، وعند التعادل الأحدث في الصفحة (الأخيرة في الترتيب).
// المفاتيح (Tab وEscape) للنافذة العليا وحدها، فلا تتصارع نافذتان مفتوحتان إحداهما فوق الأخرى
export function topModalIndex(zIndexes: number[]): number {
  let top = -1;
  zIndexes.forEach((z, i) => { if (top < 0 || z >= zIndexes[top]) top = i; });
  return top;
}

// إلى أين ينتقل Tab: رقم العنصر المطلوب تركيزه، أو null ليتصرف المتصفح (الانتقال العادي داخل النافذة).
// activeIndex = موضع العنصر الحالي بين القابلين للتركيز، و -1 إن كان خارج النافذة
export function trapTarget(count: number, activeIndex: number, shift: boolean): number | null {
  if (count <= 0) return null;
  const last = count - 1;
  if (activeIndex < 0) return shift ? last : 0;
  if (shift && activeIndex === 0) return last;
  if (!shift && activeIndex === last) return 0;
  return null;
}
