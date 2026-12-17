import { APP_VERSION, compareVersions } from './changelog';
import { allowUnload } from './utils/backupStatus';
import { parseWorkerReply, type UpdateFailure } from './utils/updateFailure';

// تفعيل وضع التطبيق القابل للتثبيت (PWA) — فقط حين يُفتح النظام من رابط الويب.
// الملف المحمول المفتوح من القرص (file://) لا يدعم عامل الخدمة، فيبقى كما هو.
export function setupPwa(): void {
  if (import.meta.env.DEV || !location.protocol.startsWith('http')) return;

  // تُضاف ديناميكياً لا في index.html: في الملف المحمول تُنتج أخطاء تحميل بلا فائدة
  for (const [rel, href] of [['manifest', './manifest.json'], ['apple-touch-icon', './apple-touch-icon.png']]) {
    const link = document.createElement('link');
    link.rel = rel;
    link.href = href;
    document.head.appendChild(link);
  }

  if ('serviceWorker' in navigator) {
    const register = () => { navigator.serviceWorker.register('./sw.js').catch(() => { }); };
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
  }

  // البيانات في localStorage وحده: نطلب من المتصفح ألا يحذفها عند امتلاء القرص
  navigator.storage?.persist?.().catch(() => { });

  // أيقونة التثبيت في شريط العنوان يخفيها Chrome الحديث غالباً في قائمته، فنعرض
  // زر تثبيت داخل النظام نفسه — لكن فقط حين يؤكد المتصفح بهذا الحدث أنه قابل للتثبيت
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvent = e as InstallPromptEvent;
    notify();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    notify();
  });

  // فحص توفر إصدار أحدث: بعد الفتح بقليل، وكل دقيقة، وكلما عاد المستخدم إلى النافذة
  // (التطبيق المثبَّت يبقى مفتوحاً أياماً، والنافذة المفتوحة لا تتبدل وحدها). الملف 21 بايتاً.
  // النافذة الظاهرة بجانب برنامج آخر لا يصلها visibilitychange عند النقر عليها، فمعه focus
  setTimeout(checkForUpdate, 5000);
  setInterval(checkForUpdate, CHECK_EVERY);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
  window.addEventListener('focus', checkForUpdate);
  window.addEventListener('online', checkForUpdate);
}

// version.json يُنشر مع كل إصدار (vite.config.ts) ولا يُخزَّن في عامل الخدمة.
// المهلة تُحسب من آخر فحص ناجح فقط: فشل عابر لا يؤجل الفحص التالي. تبقى قصيرة: غرضها ألا
// تتكرر الطلبات مع نقرات متتالية فقط، ومهلة 4 دقائق كانت تُسقط فحص العودة إلى النافذة
// فيتأخر الإشعار 5–9 دقائق عن نشرٍ يكتمل في أقل من دقيقة
const CHECK_EVERY = 60 * 1000;
const CHECK_MIN_GAP = 10 * 1000;
let lastSuccessfulCheck = 0;
let checking = false;
async function checkForUpdate(): Promise<void> {
  if (checking || !navigator.onLine || Date.now() - lastSuccessfulCheck < CHECK_MIN_GAP) return;
  checking = true;
  try {
    const res = await fetch('./version.json', { cache: 'no-store' });
    if (!res.ok) return;
    const { version } = await res.json() as { version?: string };
    lastSuccessfulCheck = Date.now();
    if (typeof version === 'string' && compareVersions(version, APP_VERSION) > 0 && version !== availableVersion) {
      availableVersion = version;
      notify();
      // يبدأ المتصفح تثبيت عامل الخدمة الجديد الآن: ينزّل الصفحة الجديدة أثناء ظهور الإشعار،
      // فيجدها زر «حفظ والتحديث» جاهزة بدل أن ينتظر تنزيلها كاملاً (3.9 م.ب) بعد الضغط
      navigator.serviceWorker?.getRegistration().then(reg => reg?.update()).catch(() => { });
    }
  } catch { /* بلا اتصال أو ردّ غير صالح: يُعاد الفحص لاحقاً */ }
  finally { checking = false; }
}

let availableVersion: string | null = null;

// واجهة useSyncExternalStore: رقم الإصدار الأحدث المنشور إن وُجد
export const getAvailableUpdate = (): string | null => availableVersion;
export const subscribeUpdate = (fn: () => void): (() => void) => subscribeInstall(fn);

// ينتظر انتهاء تثبيت عامل الخدمة الجديد إن كان المتصفح قد بدأه (ينزّل الصفحة الجديدة مرة واحدة)،
// بدل أن يطلب من القديم تنزيلها هي أيضاً. أي عطل أو مهلة: نكمل بالعامل الحالي ويُنزّل هو
async function settleNewWorker(): Promise<void> {
  const reg = await navigator.serviceWorker.getRegistration();
  if (!reg) return;
  // قد لا يكون الفحص بدأ بعد (ضغط سريع بعد ظهور الإشعار): يُنتظر ثوانٍ قليلة فقط
  await Promise.race([reg.update().catch(() => { }), new Promise(r => setTimeout(r, 8000))]);
  const worker = reg.installing || reg.waiting;
  if (!worker || worker.state === 'activated') return;
  await new Promise<void>(resolve => {
    const timer = setTimeout(done, 90000);
    function done() { clearTimeout(timer); worker!.removeEventListener('statechange', check); resolve(); }
    function check() { if (worker!.state === 'activated' || worker!.state === 'redundant') done(); }
    worker.addEventListener('statechange', check);
    check();
  });
}

// يطلب من عامل الخدمة التأكد من حفظ الصفحة الجديدة أولاً، ثم يعيد التحميل. بدون ذلك تُخدم
// الصفحة المحفوظة (القديمة) عند إعادة التحميل، لأن عامل الخدمة يفتح من المخزن أولاً (pwa/sw.js).
// يعيد null بعد بدء إعادة التحميل، وإلا سبب الفشل (updateFailure.ts) دون إعادة تحميل،
// ليعرض الزر خطأً يسمّي السبب وقابلاً لإعادة المحاولة.
const REFRESH_TIMEOUT_MS = 90000;
export async function applyUpdate(): Promise<UpdateFailure | null> {
  try {
    if (navigator.serviceWorker?.controller) {
      await settleNewWorker().catch(() => { });
      // بعد تفعيل العامل الجديد يصير هو المتحكم، فيُقرأ من جديد
      const sw = navigator.serviceWorker.controller;
      const reply = !sw ? true : await new Promise<true | UpdateFailure>(resolve => {
        const channel = new MessageChannel();
        // مهلة تتسع لتنزيل صفحة 3.9 م.ب على اتصال بطيء (20 ثانية كانت تفشل قبل اكتماله)
        const timer = setTimeout(() => resolve({ kind: 'timeout', seconds: REFRESH_TIMEOUT_MS / 1000 }), REFRESH_TIMEOUT_MS);
        channel.port1.onmessage = e => { clearTimeout(timer); resolve(parseWorkerReply(e.data)); };
        sw.postMessage({ type: 'refresh-shell', version: availableVersion }, [channel.port2]);
      });
      if (reply !== true) return reply;
    }
    allowUnload();
    location.reload();
    return null;
  } catch {
    return { kind: 'unknown' };
  }
}

interface InstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let installEvent: InstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => listeners.forEach(fn => fn());

// واجهة useSyncExternalStore: هل يمكن عرض زر التثبيت الآن؟
export const canInstallApp = (): boolean => installEvent !== null;
export const subscribeInstall = (fn: () => void): (() => void) => {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
};

export async function installApp(): Promise<void> {
  const ev = installEvent;
  if (!ev) return;
  installEvent = null; // الحدث يُستعمل مرة واحدة
  notify();
  try {
    await ev.prompt();
    await ev.userChoice;
  } catch { /* أغلق المستخدم النافذة أو رفضها المتصفح */ }
}
