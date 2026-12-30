// أدوار أعمدة جدول Excel أو النص الملصوق في نافذة الاستيراد: كشفها من العناوين، وكشف تكرارها. دوال نقية
export type ImportDocType = 'bidder' | 'estimated' | 'both';
export type ColumnRole = 'itemNo' | 'estimatedTotal' | 'unitPrice' | 'quantity' | 'unit' | 'bidderTotal' | 'writtenText' | 'description' | 'ignore';

export const ROLE_LABELS: Record<ColumnRole, string> = {
  itemNo: 'رقم الفقرة (ت)',
  estimatedTotal: 'المبلغ التخميني',
  unitPrice: 'سعر المفرد',
  quantity: 'العدد / الكمية',
  unit: 'الوحدة',
  bidderTotal: 'مبلغ الفقرة رقماً',
  writtenText: 'التفقيط',
  description: 'اسم المادة / الوصف',
  ignore: 'تجاهل'
};

// ما يدل على أن العمود مجموع لا سعر مفرد
const TOTAL_WORD = /مبلغ|إجمالي|اجمالي|كلي|مجموع|total/;

/** الكشف التلقائي عن دور كل عمود من عنوانه */
export const autoDetectRoles = (headers: string[], selectedDocType: ImportDocType): ColumnRole[] => {
  return headers.map((h) => {
    const clean = h.trim().toLowerCase();
    const isTotal = TOTAL_WORD.test(clean);

    // 1. رقم الفقرة
    if (
      /^(ت|رقم|الرقم|فقرة|الفقرة|تسلسل|م|item|no|itemno|#|id)$/i.test(clean) ||
      clean.includes('تسلسل') ||
      clean.includes('رقم الفقرة')
    ) {
      return 'itemNo';
    }

    // 2. الوصف / اسم المادة (ما فيه «سعر» ليس وصفاً)
    if (
      !clean.includes('سعر') && (
        clean.includes('اسم المادة') ||
        clean.includes('المادة') ||
        clean.includes('وصف') ||
        clean.includes('بيان') ||
        clean.includes('description') ||
        clean.includes('تفاصيل'))
    ) {
      return 'description';
    }

    // الترتيب مقصود: «سعر المفرد كتابةً» تفقيط لا سعر، و«الكمية × المفرد» و«المفرد التخميني» ليسا سعر المجهز.
    // كان سعر المفرد يُفحص أولاً، فيصير التفقيط سعراً ولا يُستورد، ويحل حاصل الضرب محل السعر إن سبقه

    // أعمدة محسوبة لا تُستورد: حاصل الضرب والفرق والنسب والأسعار الموزونة
    if (/[×*]|\sx\s/.test(clean) || ['حاصل', 'فرق', 'نسبة', 'انحراف', 'منحرف', 'موزون', 'جديد'].some(w => clean.includes(w))) {
      return 'ignore';
    }

    // التفقيط / المبلغ كتابةً
    if (
      clean.includes('كتابة') ||
      clean.includes('كتابةً') ||
      clean.includes('تفقيط') ||
      clean.includes('words')
    ) {
      return 'writtenText';
    }

    // الكلفة التخمينية: مبلغها فقط (لا دور لمفردها أو سعرها أو كلفة وحدتها، فيُشتق من المبلغ والكمية)
    if (clean.includes('تخمين') || clean.includes('estimated')) {
      return /مفرد|وحد[ةه]|unit|\brate\b/.test(clean) || (/سعر|price/.test(clean) && !isTotal) ? 'ignore' : 'estimatedTotal';
    }

    // 3. سعر المفرد («سعر الوحدة» و«السعر» كذلك، لا «السعر الكلي»)
    if (
      clean.includes('المفرد') ||
      clean.includes('سعر مفرد') ||
      clean.includes('unit price') ||
      clean.includes('rate') ||
      (clean.includes('سعر') && !isTotal)
    ) {
      return 'unitPrice';
    }

    // 4. وحدة القياس
    if (/^(ال)?وحد[ةه]( (ال)?قياس)?$|^unit$/.test(clean)) {
      return 'unit';
    }

    // 5. العدد / الكمية
    if (
      clean.includes('عدد') ||
      clean.includes('كمية') ||
      clean.includes('qty') ||
      clean.includes('quantity')
    ) {
      return 'quantity';
    }

    // 6. مبلغ الفقرة رقماً
    if (
      clean.includes('مبلغ') ||
      clean.includes('رقما') ||
      clean.includes('رقماً') ||
      clean.includes('الإجمالي') ||
      clean.includes('مجهز') ||
      clean.includes('عطاء') ||
      clean.includes('total') ||
      (clean.includes('سعر') && isTotal)
    ) {
      return selectedDocType === 'estimated' ? 'estimatedTotal' : 'bidderTotal';
    }

    return 'ignore';
  });
};

/** رسالة أول دور أخذه عمودان (يُقرأ أولهما وحده بصمت)، وnull إن لم يتكرر دور */
export const duplicateRoleMessage = (headers: string[], roles: ColumnRole[]): string | null => {
  for (let i = 0; i < roles.length; i++) {
    if (roles[i] === 'ignore') continue;
    const j = roles.indexOf(roles[i], i + 1);
    if (j !== -1) {
      return `العمودان «${headers[i]}» و«${headers[j]}» أخذا الدور نفسه: ${ROLE_LABELS[roles[i]]}.\n\nأبقِ واحداً منهما، واجعل الآخر «تجاهل هذا العمود» من القائمة أعلاه، ثم أعد المحاولة.`;
    }
  }
  return null;
};
