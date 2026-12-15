// سبب فشل زر «حفظ والتحديث»: يُعرض في رسالة الإشعار بدل «تعذّر التنزيل» العامة، ليُعرف أبطء اتصال
// هو أم خطأ خادم أم انقطاع أم تخزين المتصفح. عرض فقط: لا يدخل في أي حساب أو حفظ.

export type UpdateFailure =
  | { kind: 'timeout'; seconds: number }   // لم يردّ عامل الخدمة في المهلة (تنزيل بطيء)
  | { kind: 'http'; status: number }       // ردّ الخادم برمز غير ناجح (404 لحظة النشر مثلاً)
  | { kind: 'network' }                    // انقطع الطلب قبل ردّ الخادم
  | { kind: 'storage' }                    // تعذّر حفظ الصفحة الجديدة في مخزن المتصفح
  | { kind: 'unknown' };                   // عامل خدمة قديم يردّ false بلا سبب، أو خطأ غير متوقع

/** ردّ عامل الخدمة على رسالة refresh-shell: true للنجاح، أو {ok:false, reason, status?} (العامل القديم يردّ false). */
export function parseWorkerReply(data: unknown): true | UpdateFailure {
  if (data === true) return true;
  if (data && typeof data === 'object') {
    const d = data as { ok?: unknown; reason?: unknown; status?: unknown };
    if (d.ok === false) {
      if (d.reason === 'http' && typeof d.status === 'number' && Number.isFinite(d.status)) return { kind: 'http', status: d.status };
      if (d.reason === 'network') return { kind: 'network' };
      if (d.reason === 'storage') return { kind: 'storage' };
    }
  }
  return { kind: 'unknown' };
}

export function updateFailureText(f: UpdateFailure): string {
  switch (f.kind) {
    case 'timeout':
      return `انتهت المهلة (${f.seconds} ثانية) قبل اكتمال تنزيل الإصدار الجديد — الاتصال بطيء، حاول مرة أخرى.`;
    case 'http':
      return `ردّ الخادم برمز ${f.status} عند تنزيل الإصدار الجديد — إن كان النشر جارياً فانتظر دقيقة ثم حاول مرة أخرى.`;
    case 'network':
      return 'انقطع الاتصال أثناء تنزيل الإصدار الجديد — تحقق من الاتصال وحاول مرة أخرى.';
    case 'storage':
      return 'تعذّر حفظ الإصدار الجديد في ذاكرة المتصفح — حاول مرة أخرى، وإن تكرر فاضغط Ctrl+Shift+R.';
    default:
      return 'تعذّر تنزيل التحديث — تحقق من الاتصال وحاول مرة أخرى.';
  }
}
