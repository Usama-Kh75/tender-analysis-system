import { useEffect, useRef, type RefObject } from 'react';
import { FOCUSABLE_SELECTOR, topModalIndex, trapTarget } from '../utils/dialogFocus';

interface DialogFocusOptions {
  // النافذة معروضة الآن (للنوافذ التي تبقى مركّبة وهي مغلقة)؛ الافتراضي مفتوحة
  active?: boolean;
  // أول ما يأخذ التركيز؛ وبلا ذلك: ما أخذه التركيز بنفسه داخل النافذة (autoFocus)، وإلا أول عنصر قابل للتركيز
  initialFocus?: RefObject<HTMLElement | null>;
  // true يعني أن النافذة تُغلق لتسلّم التركيز لغيرها، فلا يعود التركيز إلى ما فتحها
  handoff?: RefObject<boolean>;
  // Escape: يصل للنافذة العليا وحدها
  onEscape?: () => void;
  // يُستعمل عند الإغلاق حين يكون ما فتح النافذة قد أُزيل من الصفحة (يُنادى وقت التنظيف، بعد تحديث الصفحة)
  fallback?: () => HTMLElement | null;
}

// آخر العناصر التي نالت التركيز، لمعرفة ما فتح النافذة حتى لو أخذ autoFocus التركيز قبل تشغيل التأثير
const focusHistory: HTMLElement[] = [];
if (typeof document !== 'undefined') {
  document.addEventListener('focusin', e => {
    const t = e.target;
    if (!(t instanceof HTMLElement) || focusHistory[focusHistory.length - 1] === t) return;
    focusHistory.push(t);
    if (focusHistory.length > 12) focusHistory.shift();
  }, true);
}

// ما كان عليه التركيز قبل دخول النافذة: أحدث عنصر ناله التركيز خارجها
function openerOf(root: HTMLElement): HTMLElement | null {
  for (let i = focusHistory.length - 1; i >= 0; i--) {
    const el = focusHistory[i];
    if (el.isConnected && !root.contains(el) && el !== document.body) return el;
  }
  return null;
}

// ما فتح النافذة ولو أُزيل من الصفحة (زر يختفي بتغيّر حال المجهز)
function lastOutside(root: HTMLElement): HTMLElement | null {
  for (let i = focusHistory.length - 1; i >= 0; i--) {
    const el = focusHistory[i];
    if (!root.contains(el) && el !== document.body) return el;
  }
  return null;
}

function focusablesIn(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(el => el.getClientRects().length > 0);
}

// مستوى النافذة في الترتيب: z-index أقرب عنصر (هو أو أحد آبائه) له قيمة فعلية؛ فبعض النوافذ تحمل aria-modal على لوحتها
// الداخلية وz-index على غلافها، ولوحتها غير الموضعية تقرأ auto
function stackLevel(el: HTMLElement): number {
  for (let e: HTMLElement | null = el; e; e = e.parentElement) {
    const z = parseInt(getComputedStyle(e).zIndex, 10);
    if (!Number.isNaN(z)) return z;
  }
  return 0;
}

// نافذة (role=dialog وaria-modal) عليا من بين المفتوحات؟
function isTopModal(own: HTMLElement): boolean {
  const all = Array.from(document.querySelectorAll<HTMLElement>('[aria-modal="true"]'));
  if (!all.includes(own)) return true;
  const zs = all.map(stackLevel);
  return all[topModalIndex(zs)] === own;
}

// التركيز في النوافذ: يدخل النافذة عند فتحها، ويدور Tab وShift+Tab داخلها، ويعود إلى ما فتحها عند إغلاقها.
// `ref` على عنصر النافذة الخارجي (الذي عليه aria-modal) أو على لوحتها
/** قائمة المجهزين في «العطاءات والتدقيق»: بديل التركيز لنوافذ تزيل الزر الذي فتحها */
export const bidderSelect = (): HTMLElement | null => document.getElementById('bidder-select');

export function useDialogFocus(ref: RefObject<HTMLElement | null>, options: DialogFocusOptions = {}) {
  const { active = true, initialFocus, handoff, fallback } = options;
  const escapeRef = useRef(options.onEscape);
  useEffect(() => { escapeRef.current = options.onEscape; });

  useEffect(() => {
    const root = ref.current;
    if (!active || !root) return;
    if (handoff) handoff.current = false;
    const prev = openerOf(root);
    const opener = fallback ? lastOutside(root) : null;
    const own = (root.closest('[aria-modal="true"]') as HTMLElement | null) ?? root;

    if (initialFocus?.current) initialFocus.current.focus();
    else if (!root.contains(document.activeElement)) focusablesIn(root)[0]?.focus();

    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab' && !(e.key === 'Escape' && escapeRef.current)) return;
      if (!isTopModal(own)) return;
      if (e.key === 'Escape') { escapeRef.current?.(); return; }
      const items = focusablesIn(root);
      const target = trapTarget(items.length, items.indexOf(document.activeElement as HTMLElement), e.shiftKey);
      if (target === null) return; // انتقال عادي داخل النافذة
      e.preventDefault();
      items[target].focus();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (handoff?.current) return;
      const connected = prev?.isConnected ? prev : null;
      const lost = !connected || (opener !== null && !opener.isConnected);
      ((lost ? fallback?.() : null) ?? connected)?.focus();
    };
    // الخيارات الأخرى مراجع تُقرأ وقت الاستعمال؛ ما يعيد التأثير هو فتح النافذة وإغلاقها فقط
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active]);
}
