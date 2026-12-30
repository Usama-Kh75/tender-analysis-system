import { parseArabicNumber, toLatinDigits } from './calculations';
import { AuditLogEntry, BOQItem } from '../types/tender';

// فقرة صحّحتها اللجنة (باعتماد حاصل الضرب أو المكتوب كتابةً): مبلغها المعتمد غير الذي دوّنه المجهز،
// والأخير محفوظ في enteredBidderTotal دليلاً، أو حلّ التفقيط محل سعر المفرد المدون (originalUnitPrice).
// تصحيح القراءة يُبقي المبلغين متساويين
export const isCommitteeCorrected = (item: BOQItem) =>
  ((item.enteredBidderTotal || 0) > 0 && Math.abs(item.bidderTotal - (item.enteredBidderTotal || 0)) > 0.01)
  || item.originalUnitPrice !== undefined
  || item.originalWrittenText !== undefined;

// أرقام المجهز كما دوّنها قبل أي تصحيح: المصدر الواحد لورقة «واقع الحال» في Excel ولعرض «كما قدّمه المجهز» على الشاشة
export interface AsSubmitted { unit: number; total: number; writtenText?: string }
export const asSubmitted = (item: BOQItem): AsSubmitted => ({
  unit: item.originalUnitPrice ?? item.enteredUnitPrice ?? 0,
  total: item.enteredBidderTotal || item.bidderTotal,
  writtenText: item.originalWrittenText ?? item.writtenText
});

/** مجموع مبالغ المجهز كما دوّنها (asSubmitted): تذييل عرض «كما قدّمه المجهز» يطابق عموده لا المبالغ المعتمدة */
export const submittedTotal = (items: BOQItem[]) => items.reduce((s, i) => s + asSubmitted(i).total, 0);

// إجراءات اعتماد اللجنة التي تسجّلها أزرار BOQTable في سجل التدقيق (سند كل منها في bidderAuditExcel.ts)
export const ADOPTION_ACTIONS = {
  math: 'اعتماد تصحيح خطأ الضرب بقرار اللجنة',
  unit: 'اعتماد سعر المفرد المكتوب كتابةً بقرار اللجنة',
  amount: 'اعتماد المبلغ المكتوب كتابةً بقرار اللجنة',
  thousands: 'اعتماد التفقيط بعد إضافة «آلاف» بقرار اللجنة',
  decimal: 'اعتماد المبلغ وتصحيح سعر المفرد لخطأ فادح في العلامة العشرية'
} as const;
const ADOPTION_LIST: string[] = Object.values(ADOPTION_ACTIONS);

/** قيود السجل السارية: بلا ما تراجع عنه المستخدم (يبقى في السجل للتاريخ ولا يُبنى عليه حكم) */
export const liveLogs = (logs: AuditLogEntry[]): AuditLogEntry[] => {
  // السجل من الأحدث: قيد تُرُوجع عنه لا يسري ما ألغاه هو أيضاً (تراجع عن «العودة إلى العرض السابق» يُحيي الجولة)
  const undone = new Set<string>();
  for (const l of logs) if (!undone.has(l.id)) l.undoneLogIds?.forEach(id => undone.add(id));
  return undone.size ? logs.filter(l => !undone.has(l.id)) : logs;
};

export const RECEIVE_REDUCED_ACTION = 'استلام عرض مخفض بعد التفاوض';

/** قيود الجولة الحالية لمجهز: السارية الأحدث من آخر استلام عرض مخفّض له، فلا يُنسب اعتماد جولة سابقة إلى الجديدة */
export const bidderLogs = (logs: AuditLogEntry[], bidderId: string): AuditLogEntry[] => {
  const live = liveLogs(logs);
  const i = live.findIndex(l => l.action === RECEIVE_REDUCED_ACTION && l.bidderId === bidderId);
  return i < 0 ? live : live.slice(0, i);
};

// آخر اعتماد للجنة على الفقرة (السجل من الأحدث): يطابق المجهز ورقم الفقرة والمبلغ الذي انتهى إليه. سجلات ما
// قبل 1.12.0 بلا مجهز تُطابق بالرقم والمبلغ وحدهما، وإلا التبس تصحيح مجهزين انتهيا إلى المبلغ نفسه
export const findAdoption = (item: BOQItem, bidderId: string, logs: AuditLogEntry[]) =>
  bidderLogs(logs, bidderId).find(l => ADOPTION_LIST.includes(l.action) && (!l.bidderId || l.bidderId === bidderId)
    && toLatinDigits(String(l.itemNo)) === toLatinDigits(String(item.itemNo)) && Math.abs(Number(l.newValue) - item.bidderTotal) < 0.01);

/**
 * ما قُرئ قبل آخر تصحيح قراءة للفقرة (عرض فقط): آخر مدخل «تصحيح قراءة» لمجهز الفقرة نفسه ورقمها، حقله المفرد أو المبلغ.
 * مدخلات الكمية والتفقيط لا تُستعمل. مدخل بلا bidderId يُهمل (قد يخص مجهزاً آخر). مدخل بلا fieldName هو من
 * «الورقة تقول»/«الأرقام كما في الورقة» قبل تسجيل الحقل، وكان oldValue فيه المبلغ. السجل من الأحدث. لا يُستخرج شيء من details
 */
export const readingBeforeCorrection = (item: BOQItem, bidderId: string, logs: AuditLogEntry[]): { field: 'unitPrice' | 'total'; value: number } | null => {
  const no = toLatinDigits(String(item.itemNo));
  for (const l of bidderLogs(logs, bidderId)) {
    if (l.action !== 'تصحيح قراءة' || !l.bidderId || l.bidderId !== bidderId) continue;
    if (toLatinDigits(String(l.itemNo)) !== no) continue;
    const field = l.fieldName ?? 'total';
    if (field !== 'unitPrice' && field !== 'total') continue;
    if (typeof l.oldValue !== 'number' || !Number.isFinite(l.oldValue) || l.oldValue <= 0) continue;
    if (typeof l.newValue === 'number' && Math.abs(l.newValue - l.oldValue) < 0.01) continue;
    return { field, value: l.oldValue };
  }
  return null;
};

/**
 * اعتماد التفقيط سعراً للمفرد قبل v1.12.0 كان يكتب فوق المفرد المدون ولا يحفظ الأصل: إن لم يُحفظ originalUnitPrice
 * فالمفرد الحالي هو التفقيط نفسه، ولا يُعرف ما دوّنه المجهز. المصدر الواحد لورقة «واقع الحال» وللشاشة
 */
export const unitLostOf = (item: BOQItem, adoption?: { action: string }) => {
  if (!isCommitteeCorrected(item) || item.originalUnitPrice !== undefined || !adoption || adoption.action === ADOPTION_ACTIONS.math) return false;
  const written = asSubmitted(item).writtenText ? parseArabicTextToNumber(asSubmitted(item).writtenText!) : null;
  return written !== null && Math.abs((item.enteredUnitPrice || 0) - written) < 0.01;
};

/** عيوب الفقرة في عطاء المجهز كما قدّمه، من أرقامه لا من العلامات الحالية: تبقى الفقرة المصحَّحة مؤشَّرة بعيبها الأصلي */
export const submittedFlags = (item: BOQItem, unitLost: boolean) => {
  const { unit, total, writtenText } = asSubmitted(item);
  if (item.unpriced || !(total > 0)) return { hasMathError: false, hasTextDiscrepancy: false };
  if (unitLost) return { hasMathError: false, hasTextDiscrepancy: true };
  const f = auditRowAmounts(item.quantity, unit, total, writtenText);
  const written = writtenText ? parseArabicTextToNumber(writtenText) : null;
  return { hasMathError: f.hasMathError, hasTextDiscrepancy: f.hasTextDiscrepancy && written !== null };
};

// «إلغاء تصحيح اللجنة»: لا يُعرض إن لم يُعرف ما دوّنه المجهز (مبلغ غير محفوظ في بيانات قديمة يصفّر المبلغ،
// أو مفرد ضاع باعتماد التفقيط قبل 1.12.0)
export const canCancelCommitteeCorrection = (item: BOQItem, bidderId: string, logs: AuditLogEntry[]) =>
  isCommitteeCorrected(item)
  && ((item.enteredBidderTotal || 0) > 0 || !(item.bidderTotal > 0))
  && !unitLostOf(item, findAdoption(item, bidderId, logs));

/** ما غيّرته اللجنة فعلاً: «دوّن المجهز (…) واعتُمد (…)» للمفرد والمبلغ كلٌّ إن تغيّر */
export const correctionSummary = (item: BOQItem): string => {
  const sub = asSubmitted(item);
  const fmt = (n: number) => n.toLocaleString('en-US');
  const parts: [string, number, number][] = [
    ['المفرد', sub.unit, item.enteredUnitPrice || 0],
    ['المبلغ', sub.total, item.bidderTotal]
  ];
  const changed = parts.filter(([, was, now]) => Math.abs(was - now) > 0.01);
  if (changed.length === 0) return `صُحّحت بقرار اللجنة: دوّن المجهز التفقيط (${sub.writtenText || '—'}) واعتُمد (${item.writtenText || '—'})`;
  return `صُحّحت بقرار اللجنة: دوّن المجهز (${changed.map(([n, was]) => `${n} ${fmt(was)}`).join('، ')}) واعتُمد (${changed.map(([n, , now]) => `${n} ${fmt(now)}`).join('، ')})`;
};

// تصحيح اللجنة على الأرقام (المبلغ أو المفرد) لا على نص التفقيط: وحده يمكن أن يكون في الحقيقة خطأ قراءة لا خطأ مجهز،
// فتعرض الشاشة لهذه الفقرة «اعتماد الأرقام كما كُتبت في الورقة» (handleAcceptAsReading)
export const hasNumericCommitteeCorrection = (item: BOQItem) =>
  ((item.enteredBidderTotal || 0) > 0 && Math.abs(item.bidderTotal - (item.enteredBidderTotal || 0)) > 0.01)
  || item.originalUnitPrice !== undefined;

// المجهز حضر ووقّع وختم إزاء تصحيح اللجنة (ضوابط رقم (4) خامساً/ب/3). التأشير على فقرة غير مصحَّحة لا يُحسب
export const isSignedCorrection = (item: BOQItem) => !!item.bidderSignedAt && isCommitteeCorrected(item);

// خلاصة توقيع المجهز على تصحيحات عطائه: عدد الفقرات المصحَّحة، والموقَّعة منها، وأرقام ما بقي بلا توقيع
export const correctionSignatures = (items: BOQItem[]) => {
  const corrected = items.filter(isCommitteeCorrected);
  return {
    corrected: corrected.length,
    signed: corrected.filter(isSignedCorrection).length,
    unsigned: corrected.filter(i => !isSignedCorrection(i)).map(i => i.itemNo)
  };
};

/**
 * تفقيط فقرة صحّحتها اللجنة لم يعد يطابق أرقامها المعتمدة: اعتماد المبلغ وتصحيح المفرد (ب/2) يُبدّل المفرد
 * ويبقى التفقيط المدون على المفرد القديم، واعتماد حاصل الضرب يُبدّل المبلغ. العلامة المخزّنة تبقى false لأن
 * اللجنة حسمت الفقرة، فلا تُعاد علامة خطأ، لكن الشاشة لا تقول عنه «مطابق». يُرجع null حين لا تعارض
 */
export const committeeResolvedTextMismatch = (item: BOQItem) => {
  if (!item.writtenText || item.hasTextDiscrepancy || !isCommitteeCorrected(item)) return null;
  const unit = item.enteredUnitPrice || 0;
  const total = item.bidderTotal;
  if (!auditRowAmounts(item.quantity, unit, total, item.writtenText).hasTextDiscrepancy) return null;
  const written = parseArabicTextToNumber(item.writtenText);
  return written === null ? null : { written, unit, total };
};

export interface BidderRowAudit {
  itemNo: string | number;
  description: string;
  unitPrice: number;
  quantity: number;
  enteredNumberTotal: number;
  writtenText?: string;
  calculatedMathTotal: number;
  hasMathError: boolean;
  mathDifference: number; // calculatedMathTotal - enteredNumberTotal
  hasTextDiscrepancy: boolean;
  textParsedTotal?: number;
  legalCorrectionApplied: number;
  auditNotes: string[];
}

export interface BidderAuditReport {
  bidderName: string;
  totalItemsChecked: number;
  itemsWithErrorsCount: number;
  mathErrorsCount: number;
  textDiscrepanciesCount: number;
  originalTotalEntered: number;
  correctedLegalTotal: number;
  totalVariance: number;
  rows: BidderRowAudit[];
}

const rawNumberMap: { [key: string]: number } = {
  'صفر': 0,
  'واحد': 1, 'واحدة': 1, 'واحده': 1, 'احد': 1, 'أحد': 1, 'إحدى': 1, 'احدى': 1,
  'اثنان': 2, 'اثنين': 2, 'اثنتان': 2, 'اثنتين': 2,
  'ثلاثة': 3, 'ثلاثه': 3, 'ثلاث': 3,
  'اربعة': 4, 'أربعة': 4, 'اربعه': 4, 'أربعه': 4, 'اربع': 4, 'أربع': 4,
  'خمسة': 5, 'خمسه': 5, 'خمس': 5,
  'ستة': 6, 'سته': 6, 'ست': 6,
  'سبعة': 7, 'سبعه': 7, 'سبع': 7,
  'ثمانية': 8, 'ثمانيه': 8, 'ثمان': 8, 'ثماني': 8,
  'تسعة': 9, 'تسعه': 9, 'تسع': 9,
  'عشرة': 10, 'عشره': 10, 'عشر': 10,
  'عشرون': 20, 'عشرين': 20,
  'ثلاثون': 30, 'ثلاثين': 30,
  'اربعون': 40, 'أربعون': 40, 'اربعين': 40, 'أربعين': 40,
  'خمسون': 50, 'خمسين': 50,
  'ستون': 60, 'ستين': 60,
  'سبعون': 70, 'سبعين': 70,
  'ثمانون': 80, 'ثمانين': 80,
  'تسعون': 90, 'تسعين': 90,
  'مئة': 100, 'مئه': 100, 'مائة': 100, 'مائه': 100, 
  'مئتان': 200, 'مائتان': 200, 'مئتين': 200, 'مائتين': 200, 'مئتا': 200, 'مائتا': 200, 'مئتي': 200, 'مائتي': 200,
  'ثلاثمئة': 300, 'ثلاثمائه': 300, 'ثلاثمائة': 300, 'ثلاثمئه': 300, 'ثلثمائة': 300, 'ثلثمئة': 300,
  'اربعمئة': 400, 'أربعمائة': 400, 'أربعمئة': 400, 'اربعمائة': 400,
  'خمسمئة': 500, 'خمسمائة': 500, 'خمسمئه': 500, 'خمسمائه': 500,
  'ستمئة': 600, 'ستمائة': 600, 'ستمئه': 600, 'ستمائه': 600,
  'سبعمئة': 700, 'سبعمائة': 700, 'سبعمئه': 700, 'سبعمائه': 700,
  'ثمانمئة': 800, 'ثمانمائة': 800, 'ثمانمئه': 800, 'ثمانمائه': 800, 'ثمنمائة': 800, 'ثمنمئة': 800,
  'تسعمئة': 900, 'تسعمائة': 900, 'تسعمئه': 900, 'تسعمائه': 900,
  'الف': 1000, 'ألف': 1000, 'الفان': 2000, 'ألفان': 2000, 'الفين': 2000, 'ألفين': 2000, 'ألفي': 2000,
  'ملايين': 1000000, 'مليون': 1000000, 'مليونان': 2000000, 'مليونين': 2000000, 'مليوني': 2000000,
  'مليار': 1000000000, 'مليارات': 1000000000, 'ملياران': 2000000000, 'مليارين': 2000000000, 'ملياري': 2000000000
};

// الأعداد المركبة (11 - 19)
const teenPrefixes = [
  ['احد', 1], ['أحد', 1], ['اثنا', 2], ['اثني', 2], ['ثلاثة', 3], ['ثلاثه', 3], ['ثلاث', 3],
  ['اربعة', 4], ['أربعة', 4], ['اربعه', 4], ['أربعه', 4], ['اربع', 4], ['أربع', 4],
  ['خمسة', 5], ['خمسه', 5], ['خمس', 5], ['ستة', 6], ['سته', 6], ['ست', 6],
  ['سبعة', 7], ['سبعه', 7], ['سبع', 7], ['ثمانية', 8], ['ثمانيه', 8], ['ثمان', 8],
  ['تسعة', 9], ['تسعه', 9], ['تسع', 9]
] as const;

teenPrefixes.forEach(([prefix, val]) => {
  rawNumberMap[`${prefix} عشر`] = val + 10;
  rawNumberMap[`${prefix} عشره`] = val + 10;
  rawNumberMap[`${prefix} عشرة`] = val + 10;
});

export const normalizeArabicWord = (w: string): string => {
  if (!w) return '';
  return w
    .trim()
    .replace(/[ً-ْـ]/g, '') // التشكيل والتطويل: «ألفاً» تصير «الفا»
    .replace(/[إأآا]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/[ة]/g, 'ه');
};

const normMap: { [key: string]: number } = {};
Object.entries(rawNumberMap).forEach(([k, v]) => {
  normMap[normalizeArabicWord(k)] = v;
});

const HUNDRED_WORDS = new Set(['مئة', 'مائة'].map(normalizeArabicWord));

const stopWords = new Set([
  'دينار', 'دینار', 'عراقي', 'فقط', 'لا', 'غير', 'مبلغ', 'وقدره', 'قدره', 'سعر', 'المجموع'
].map(normalizeArabicWord));

// الدينار العراقي ألف فلس: «422.100» تُكتب «أربعمائة واثنان وعشرون ديناراً ومئة فلس» أو دون كلمتي
// دينار وفلس، والمئة الثانية فيها فلوس لا مئة دينار (كانت تُقرأ 522 فيُعلَّم الصف ويُقترح رقم لا صلة له به)
const FILS_PER_DINAR = 1000;

const wordMatches = (token: string, pattern: RegExp) => {
  const n = normalizeArabicWord(token);
  return pattern.test(n) || (n.startsWith('و') && pattern.test(n.substring(1)));
};
const isDinarWord = (token: string) => wordMatches(token, /^(دينار|دینار|دنانير)/);
const isFilsWord = (token: string) => wordMatches(token, /^(فلس|فلوس)/);

const GROUP_RESET_WORDS = /^(الف|الفا|الاف|الافا|الفان|الفين|الفي|مليون|مليونا|مليونان|مليونين|مليوني|ملايين|مليار|مليارا|ملياران|مليارين|ملياري|مليارات)$/;

// موضع المئة الثانية داخل المجموعة الواحدة (دون الألف)، فالعدد الصحيح لا يحمل مئتين في مجموعته،
// وما بعدها فلوس. -1 إن لم توجد
const secondHundredsAt = (tokens: string[]): number => {
  let hasHundreds = false;
  for (let i = 0; i < tokens.length; i++) {
    const n = normalizeArabicWord(tokens[i]);
    const base = normMap[n] === undefined && n.startsWith('و') ? n.substring(1) : n;
    if (GROUP_RESET_WORDS.test(base)) { hasHundreds = false; continue; }
    const v = normMap[base];
    if (v !== undefined && v >= 100 && v < 1000) {
      if (hasHundreds) return i;
      hasHundreds = true;
    }
  }
  return -1;
};

const splitDinarsAndFils = (tokens: string[]): { dinars: string[]; fils: string[] } => {
  const filsAt = tokens.findIndex(isFilsWord);
  if (filsAt >= 0) {
    // «… ديناراً ومئة فلس»: الفلوس ما بين كلمة الدينار وكلمة الفلس
    const before = tokens.slice(0, filsAt);
    const dinarAt = before.map(isDinarWord).lastIndexOf(true);
    if (dinarAt >= 0) return { dinars: before.slice(0, dinarAt), fils: before.slice(dinarAt + 1) };
    const cut = secondHundredsAt(before);
    return cut > 0
      ? { dinars: before.slice(0, cut), fils: before.slice(cut) }
      : { dinars: [], fils: before };
  }
  const dinarAt = tokens.findIndex(isDinarWord);
  if (dinarAt > 0) return { dinars: tokens.slice(0, dinarAt), fils: tokens.slice(dinarAt + 1) };
  const cut = secondHundredsAt(tokens);
  return cut > 0 ? { dinars: tokens.slice(0, cut), fils: tokens.slice(cut) } : { dinars: tokens, fils: [] };
};

// المثنى المضاف «مليونا دينار» و«وألفا دينار» اثنان لا واحد: حُذفت نونه للإضافة، فيشبه صيغة النصب «ألفاً». يُعرف بأن بعده
// الدينار ولا عدد قبله («خمسة عشر ألفا دينار» نصب لا مثنى). أما «ألفي» و«مليوني» و«ملياري» فمثنى دائماً، وهي في الخريطة
const CONSTRUCT_DUAL = /^و?(الفا|مليونا|مليارا)$/;
const expandConstructDuals = (tokens: string[]): string[] => tokens.map((t, i) => {
  const n = normalizeArabicWord(t);
  if (!CONSTRUCT_DUAL.test(n) || /ً/.test(t) || !tokens[i + 1] || !isDinarWord(tokens[i + 1])) return t;
  const prev = i > 0 ? normalizeArabicWord(tokens[i - 1]) : '';
  return n.startsWith('و') || i === 0 || stopWords.has(prev) ? `${n}ن` : t;
});

/**
 * دالة متقدمة لتحويل التفقيط المكتوب باللغة العربية إلى أرقام بدقة 100%
 */
export const parseArabicTextToNumber = (text: string): number | null => {
  if (!text || typeof text !== 'string') return null;

  const rawTokens = expandConstructDuals(text.replace(/[،,]/g, ' ').trim().split(/\s+/).filter(t => t.length > 0));
  const { dinars, fils } = splitDinarsAndFils(rawTokens);
  if (fils.length > 0) {
    const filsValue = sumArabicWords(fils);
    if (filsValue > 0 && filsValue < FILS_PER_DINAR) {
      const value = Math.round((sumArabicWords(dinars) + filsValue / FILS_PER_DINAR) * 1000) / 1000;
      return value > 0 ? value : null;
    }
  }
  const total = sumArabicWords(rawTokens);
  return total > 0 ? total : null;
};

// مجموع الكلمات العددية في قائمة كلمات (0 إن لم تكن فيها كلمة عددية)
const sumArabicWords = (rawTokens: string[]): number => {
  if (rawTokens.length === 0) return 0;

  // تصفية الكلمات الزائدة ككلمات كاملة حصراً لمنع تشويه الحروف
  const tokens: string[] = [];
  for (const t of rawTokens) {
    const normT = normalizeArabicWord(t);
    const normTNoWaw = normT.startsWith('و') && normT.length > 2 ? normT.substring(1) : normT;
    if (!stopWords.has(normT) && !stopWords.has(normTNoWaw)) {
      tokens.push(t);
    }
  }

  if (tokens.length === 0) return 0;

  let total = 0;
  let current = 0;
  let i = 0;

  while (i < tokens.length) {
    const w = tokens[i];
    const normW = normalizeArabicWord(w);

    // فحص الكلمات المركبة مثل "أربعة عشر"
    if (i + 1 < tokens.length) {
      const nextNorm = normalizeArabicWord(tokens[i + 1]);
      const pair = `${normW} ${nextNorm}`;
      const pairNoWaw = `${normW.startsWith('و') ? normW.substring(1) : normW} ${nextNorm}`;

      if (normMap[pair] !== undefined) {
        current += normMap[pair];
        i += 2;
        continue;
      }
      if (normMap[pairNoWaw] !== undefined) {
        current += normMap[pairNoWaw];
        i += 2;
        continue;
      }
      // المئات بكلمتين: «تسعة مائة» و«وثلاث مئة» (كانت تُجمع 9 + 100 = 109)
      const unitNorm = normMap[normW] === undefined && normW.startsWith('و') ? normW.substring(1) : normW;
      const unit = normMap[unitNorm];
      if (HUNDRED_WORDS.has(nextNorm) && unit !== undefined && unit >= 3 && unit <= 9) {
        current += unit * 100;
        i += 2;
        continue;
      }
    }

    let cleanNorm = normW;
    if (normMap[cleanNorm] === undefined && cleanNorm.startsWith('و') && cleanNorm.length > 2) {
      cleanNorm = cleanNorm.substring(1);
    }

    // صيغة النصب («تسعة وثلاثون ألفاً») كانت تُهمل فتُقرأ 39,500 على أنها 539
    if (cleanNorm === 'الف' || cleanNorm === 'الفا' || cleanNorm === 'الاف' || cleanNorm === 'الافا') {
      if (current === 0) current = 1;
      total += current * 1000;
      current = 0;
    } else if (cleanNorm === 'مليون' || cleanNorm === 'مليونا' || cleanNorm === 'ملايين') {
      if (current === 0) current = 1;
      total += current * 1000000;
      current = 0;
    } else if (cleanNorm === 'مليار' || cleanNorm === 'مليارا' || cleanNorm === 'مليارات') {
      if (current === 0) current = 1;
      total += current * 1000000000;
      current = 0;
    } else if (normMap[cleanNorm] >= 2000000) {
      // «مليونان» و«ملياران» مجموعة تامة تُضاف إلى المجموع: كانت تبقى في الجاري فيضربها «ألف» بعدها («مليونان ومائتان وخمسون
      // ألف» = 2,000,250,000). «ألفان» تبقى في الجاري لأن «ألفا مليون» صيغة تُضرب
      total += normMap[cleanNorm];
    } else if (normMap[cleanNorm] !== undefined) {
      current += normMap[cleanNorm];
    } else if (normMap[normW] !== undefined) {
      current += normMap[normW];
    }

    i++;
  }

  return total + current;
};

/**
 * التفقيط في العطاء يُكتب لسعر المفرد أحياناً (جداول «سعر الفقرة: رقماً / كتابةً») ولمبلغ الفقرة أحياناً:
 * يُنسب إلى الأقرب منهما بالنسبة لا بالفرق (260 أقرب إلى مفرد 250 منه إلى مبلغ 15,062,500)
 */
export const writtenAmountTarget = (written: number, unitPrice: number, total: number): 'unit' | 'total' => {
  if (!(written > 0) || !(unitPrice > 0) || !(total > 0)) return 'total';
  return Math.abs(Math.log(written / unitPrice)) < Math.abs(Math.log(written / total)) ? 'unit' : 'total';
};

/**
 * تفقيط ناقص كلمة «آلاف»: عدد دون المئة ثم مئات (200–900) بلا ألف ولا مليون، مثل «ثلاثة وخمسمائة» و«سبعة
 * وعشرون وستمائة». ترتيب العدد الصحيح مئاته قبل آحاده، فالنص يعني 3,500 و27,600 لا 503 ولا 627، والصواب
 * «ثلاثة آلاف وخمسمائة». لا يُعدّ ناقصاً إلا إن وافق ما بعد إضافة «آلاف» سعرَ المفرد أو مبلغ الفقرة المدونين
 * ولم يوافقهما المكتوب حرفياً، فلا يُعاد تفسير «خمسمائة وثلاثة» ولا «ثلاثة وخمسون ومئة» (153). يُعيد القيمة
 * والنص بعد إضافة الكلمة، أو null. الخطأ يبقى خطأ المجهز: التفقيط المدون لا يتغير إلا بقرار اللجنة
 */
export const readMissingThousands = (
  text: string | undefined, unitPrice: number, total: number
): { value: number; corrected: string } | null => {
  if (!text || text.length <= 2) return null;
  const baseOf = (t: string) => {
    const n = normalizeArabicWord(t);
    return normMap[n] === undefined && n.startsWith('و') && n.length > 2 ? n.substring(1) : n;
  };
  const tokens = text.replace(/[،,]/g, ' ').trim().split(/\s+/).filter(t => t.length > 0)
    .filter(t => !stopWords.has(normalizeArabicWord(t)) && !stopWords.has(baseOf(t)));
  if (tokens.length < 2 || tokens.some(t => GROUP_RESET_WORDS.test(baseOf(t)))) return null;

  const at = tokens.findIndex(t => { const v = normMap[baseOf(t)]; return v !== undefined && v >= 200 && v < 1000; });
  if (at < 1) return null; // المئات أولاً: الترتيب الصحيح
  const head = tokens.slice(0, at);
  const rest = tokens.slice(at);
  const headValue = sumArabicWords(head);
  if (!(headValue >= 1 && headValue <= 99)) return null;

  const value = headValue * 1000 + sumArabicWords(rest);
  const near = (a: number, b: number) => b > 0 && Math.abs(a - b) <= 0.01;
  if (!(near(value, unitPrice) || near(value, total))) return null;
  const literal = parseArabicTextToNumber(text);
  if (literal !== null && (near(literal, unitPrice) || near(literal, total))) return null;

  const restText = rest.map((t, i) => (i === 0 && !t.startsWith('و') ? 'و' + t : t)).join(' ');
  const thousands = headValue === 1 ? 'ألف' : headValue === 2 ? 'ألفان'
    : `${head.join(' ')} ${headValue <= 10 ? 'آلاف' : 'ألفاً'}`;
  return { value, corrected: `${thousands} ${restText}` };
};

/**
 * علامتا التدقيق لفقرة كما كتبها المجهز: خطأ ضرب (المفرد × الكمية ≠ المبلغ، بشرط الكمية نفسه في
 * calculateBOQMetrics: أي كمية موجبة، وتشمل 1 والكسرية كـ 0.5)، وتعارض تفقيط (المكتوب كتابةً لا يساوي المفرد ولا المبلغ).
 * الكمية 1 تُفحص منذ v1.15.3: تجربة العطاءات الحقيقية (2026-10-14) لم تُظهر إنذاراً كاذباً، وأظهرت فقرتين
 * مبلغهما 9,700 و6 أضعاف مفردهما بكمية جدول 1
 */
export const auditRowAmounts = (quantity: number, unitPrice: number, total: number, writtenText?: string) => {
  const hasMathError = unitPrice > 0 && quantity > 0 && Math.abs(unitPrice * quantity - total) > 0.01;
  let hasTextDiscrepancy = false;
  if (writtenText && writtenText.length > 2) {
    const textNum = parseArabicTextToNumber(writtenText);
    hasTextDiscrepancy = textNum !== null && textNum > 0
      && Math.abs(textNum - (unitPrice || total)) > 0.01 && Math.abs(textNum - total) > 0.01;
  }
  return { hasMathError, hasTextDiscrepancy };
};

/**
 * فقرات مستوردة لعطاء مجهز تختلف كميتها عن كمية الجدول في الموضع نفسه (الدمج بالترتيب). الكمية مشتركة بين
 * الكلفة التخمينية والمجهزين، فتبقى كمية الجدول ويُفحص بها الضرب (handleApplyExtractedItems)، وتُعرض هذه
 * الفقرات قبل الإدراج لتصحّح اللجنة كمية الجدول إن كانت هي الخاطئة
 */
export const quantityMismatches = (
  items: { quantity?: number }[],
  tableRows: { itemNo: number | string; quantity: number }[]
) => items.flatMap((item, i) => {
  const table = tableRows[i]?.quantity || 0;
  const file = item.quantity || 0;
  return table > 0 && file > 0 && Math.abs(file - table) > 1e-9
    ? [{ itemNo: tableRows[i].itemNo, file, table }]
    : [];
});

// تشغيل الفحص والتدقيق الحسابي والقانوني الشامل
export const auditBidderRows = (
  rawRows: any[],
  bidderName: string = 'المجهز'
): BidderAuditReport => {
  let originalTotalEntered = 0;
  let correctedLegalTotal = 0;
  let mathErrorsCount = 0;
  let textDiscrepanciesCount = 0;
  const auditedRows: BidderRowAudit[] = [];

  rawRows.forEach((row, idx) => {
    const itemNo = row.itemNo || idx + 1;
    const description = row.description || `فقرة ${itemNo}`;
    const unitPrice = parseArabicNumber(row.unitPrice);
    const readQuantity = parseArabicNumber(row.quantity);
    const quantity = readQuantity > 0 ? readQuantity : 1; // كمية كسرية (0.5) تبقى كما هي
    const enteredNumberTotal = parseArabicNumber(row.enteredTotal !== undefined ? row.enteredTotal : row.bidderTotal);
    const writtenText = row.writtenText ? String(row.writtenText).trim() : undefined;

    // 1. تدقيق الخطأ الحسابي في حاصل الضرب (سعر المفرد * العدد، ويشمل الكمية 1 والكسرية)
    const calculatedMathTotal = unitPrice > 0 && quantity > 0 ? (unitPrice * quantity) : enteredNumberTotal;
    const mathDifference = calculatedMathTotal - enteredNumberTotal;

    // 2. العلامتان من auditRowAmounts كالقراءة بالذكاء الاصطناعي: التفقيط يُقبل إن ساوى المفرد أو المبلغ
    // (كان يُقارن بالمبلغ وحده فيُعلَّم كل صف تفقيطه لسعر المفرد)
    const { hasMathError, hasTextDiscrepancy } = auditRowAmounts(quantity, unitPrice, enteredNumberTotal, writtenText);
    const parsedText = writtenText && writtenText.length > 2 ? parseArabicTextToNumber(writtenText) : null;
    const textParsedTotal = parsedText !== null && parsedText > 0 ? parsedText : undefined;

    // 3. تحديد الإجراء والتصحيح القانوني
    const legalCorrectionApplied = calculatedMathTotal;
    const auditNotes: string[] = [];

    if (hasMathError) {
      mathErrorsCount++;
      auditNotes.push(
        `خطأ ضرب: المدون (${enteredNumberTotal.toLocaleString('en-US')} د.ع) ≠ حاصل المفرد × العدد (${calculatedMathTotal.toLocaleString('en-US')} د.ع)`
      );
    }

    if (hasTextDiscrepancy) {
      textDiscrepanciesCount++;
      auditNotes.push(
        `تعارض تفقيط: المكتوب كتابةً (${writtenText}) لا يساوي سعر المفرد (${unitPrice.toLocaleString('en-US')} د.ع) ولا مبلغ الفقرة (${enteredNumberTotal.toLocaleString('en-US')} د.ع)`
      );
    }

    originalTotalEntered += enteredNumberTotal;
    correctedLegalTotal += legalCorrectionApplied;

    auditedRows.push({
      itemNo,
      description,
      unitPrice,
      quantity,
      enteredNumberTotal,
      writtenText,
      calculatedMathTotal,
      hasMathError,
      mathDifference,
      hasTextDiscrepancy,
      textParsedTotal,
      legalCorrectionApplied,
      auditNotes
    });
  });

  const totalVariance = correctedLegalTotal - originalTotalEntered;
  const itemsWithErrorsCount = auditedRows.filter(r => r.hasMathError || r.hasTextDiscrepancy).length;

  return {
    bidderName,
    totalItemsChecked: rawRows.length,
    itemsWithErrorsCount,
    mathErrorsCount,
    textDiscrepanciesCount,
    originalTotalEntered,
    correctedLegalTotal,
    totalVariance,
    rows: auditedRows
  };
};
