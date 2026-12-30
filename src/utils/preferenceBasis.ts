import type { PreferenceItem, PreferenceRecord, TenderProject } from '../types/tender';
import { toLatinDigits } from './calculations';

/**
 * القيمة المالية للمبادرة كما كتبتها اللجنة: فارغة = undefined، رقم صالح (أرقام عربية أو هندية، وفواصل آلاف) = الرقم،
 * وما سوى ذلك = null فيُرفض الحفظ. parseArabicNumber يعيد صفراً لنص غير رقمي فيُطبع صفراً (مراجعة Codex)
 */
export function parseInitiativeValue(raw: string): number | undefined | null {
  const s = toLatinDigits(raw.trim()).replace(/[,،٬\s]/g, '');
  if (!s) return undefined;
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

// أساس المفاضلة (ضوابط رقم (5)): سجل وطباعة فقط، لا يدخل حساباً ولا ترتيباً ولا التوصية

const text = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/** قيمة مالية صالحة: رقم منتهٍ لا يقل عن صفر */
export const isValidInitiativeValue = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

/** مبادرة مكتملة: نوعها ووصفها غير فارغين */
export const isCompleteItem = (i: PreferenceItem): boolean => !!text(i.type) && !!text(i.description);

/** سجل مكتمل: «لا مبادرات»، أو مبادرة مكتملة واحدة على الأقل */
export const isCompletePreferenceRecord = (r: PreferenceRecord | undefined): boolean =>
  !!r && (r.hasInitiative === false || (Array.isArray(r.items) && r.items.some(isCompleteItem)));

export const preferenceRecordOf = (project: Pick<TenderProject, 'preferenceInitiatives'>, bidderId: string): PreferenceRecord | undefined =>
  Array.isArray(project.preferenceInitiatives) ? project.preferenceInitiatives.find(r => r && r.bidderId === bidderId) : undefined;

/** سجل المجهز مكتمل؟ */
export const hasCompletePreferenceRecord = (project: Pick<TenderProject, 'preferenceInitiatives'>, bidderId: string): boolean =>
  isCompletePreferenceRecord(preferenceRecordOf(project, bidderId));

function cleanItem(raw: unknown): PreferenceItem | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const type = text(r.type);
  const description = text(r.description);
  if (!type || !description) return null;
  const item: PreferenceItem = { type, description };
  if (isValidInitiativeValue(r.value)) item.value = r.value;
  if (r.completedOnRequest === true) item.completedOnRequest = true;
  return item;
}

/** سجل نظيف، أو null إن لم يصلح (ليس كائناً أو بلا معرّف مجهز) */
export function cleanPreferenceRecord(raw: unknown): PreferenceRecord | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const bidderId = text(r.bidderId);
  if (!bidderId) return null;
  const items = Array.isArray(r.items) ? r.items.map(cleanItem).filter((i): i is PreferenceItem => i !== null) : [];
  const hasInitiative = r.hasInitiative === true;
  return { bidderId, hasInitiative, items, ...(!hasInitiative && r.requestedNoReply === true ? { requestedNoReply: true as const } : {}) };
}

/** تنظيف الحقل عند التحميل بلا تغيير updatedAt ولا سجل تدقيق؛ لا نسخة جديدة إن لم يتغير شيء */
export function sanitizePreferenceInitiatives(project: TenderProject): TenderProject {
  const raw = project.preferenceInitiatives as unknown;
  if (raw === undefined) return project;
  const { preferenceInitiatives: _drop, ...rest } = project;
  void _drop;
  if (!Array.isArray(raw)) return rest;
  const clean = raw.map(cleanPreferenceRecord).filter((r): r is PreferenceRecord => r !== null);
  if (JSON.stringify(clean) === JSON.stringify(raw)) return project;
  return clean.length ? { ...rest, preferenceInitiatives: clean } : rest;
}

/** حال مبادرة عطاء متساوٍ (ضوابط رقم (5)): المبادرات تُستكمل بطلب اللجنة إن لم تُقدَّم ابتداءً */
export type InitiativeState = 'withBid' | 'onRequest' | 'noReply' | 'toRequest' | 'unrecorded';

export const INITIATIVE_STATE_LABELS: Record<InitiativeState, string> = {
  withBid: 'قدّم مبادرته مع عطائه',
  onRequest: 'قدّمها بطلب من اللجنة',
  noReply: 'طُلبت منه ولم يقدّم',
  toRequest: 'لم يقدّم ابتداءً: تُطلب منه',
  unrecorded: 'لم يُسجَّل بعد: أقدّم مع عطائه؟'
};

export function initiativeState(r: PreferenceRecord | undefined): InitiativeState {
  if (!isCompletePreferenceRecord(r)) return 'unrecorded';
  if (!r!.hasInitiative) return r!.requestedNoReply ? 'noReply' : 'toRequest';
  return r!.items.every(i => i.completedOnRequest) ? 'onRequest' : 'withBid';
}

/** ما حُسم أمره لا يبقى فيه طلب ينتظر */
export const isInitiativeSettled = (s: InitiativeState): boolean => s === 'withBid' || s === 'onRequest' || s === 'noReply';

export type InitiativeSource = 'bid' | 'request' | '';

/**
 * «مصدر المبادرة» الافتراضي لعطاء متساوٍ: ما سُجّل قبلاً يبقى (بلا تأشير = مع العطاء)؛ ومبادرة جديدة بعد تسجيل «لم
 * يقدّم مبادرات» هي بطلب اللجنة؛ وما سوى ذلك بلا افتراض فيُلزم الاختيار قبل الحفظ
 */
export function initiativeSourceDefault(previous: PreferenceRecord | undefined, existing?: PreferenceItem): InitiativeSource {
  if (existing) return existing.completedOnRequest ? 'request' : 'bid';
  return previous && !previous.hasInitiative ? 'request' : '';
}

/** مصدر المبادرة الجديدة: مع العطاء في وضع الإدخال معه ولغير المتساوية (لا اختيار ظاهر لها)، وإلا فالافتراضي */
export const newInitiativeSource = (previous: PreferenceRecord | undefined, bidMode: boolean, equal: boolean): InitiativeSource =>
  bidMode || !equal ? 'bid' : initiativeSourceDefault(previous);

export interface InitiativeDraftItem { type: string; description: string; value: string; source: InitiativeSource }
export interface InitiativeDraft { answer: 'yes' | 'no' | null; items: InitiativeDraftItem[]; requestedNoReply: boolean }

/**
 * سجل العطاء من مسودة النافذة: null إن لم يُجَب، أو رسالة خطأ عربية. ما سُجّل من «بطلب من اللجنة» و«طُلبت منه ولم
 * يقدّم» يبقى ولو لم يعد العطاء متساوياً؛ و«لا» تحفظ قائمة فارغة وإن بقيت المسودة
 */
export function recordFromDraft(
  bidderId: string, name: string, d: InitiativeDraft, needsSource: boolean
): { record: PreferenceRecord } | { error: string } | null {
  if (d.answer === null) return null;
  const items: PreferenceItem[] = [];
  if (d.answer === 'yes') {
    for (const [idx, i] of d.items.entries()) {
      const description = i.description.trim();
      const rawValue = i.value.trim();
      // صف بلا وصف ولا قيمة صف فارغ أُضيف خطأً فيُترك؛ ما فيه شيء يُستكمل ولا يُحذف بصمت (مراجعة Codex)
      if (!description && !rawValue) continue;
      if (!description) return { error: `اكتب وصف المبادرة (${idx + 1}) لعطاء (${name}) أو احذفها` };
      const value = parseInitiativeValue(rawValue);
      if (value === null) return { error: `القيمة المالية للمبادرة (${idx + 1}) لعطاء (${name}) ليست رقماً صحيحاً` };
      if (needsSource && !i.source) return { error: `اختر مصدر المبادرة (${idx + 1}) لعطاء (${name})` };
      items.push({
        type: i.type.trim(), description,
        ...(value !== undefined ? { value } : {}),
        ...(i.source === 'request' ? { completedOnRequest: true } : {})
      });
    }
    if (!items.some(isCompleteItem)) return { error: `اكتب مبادرة عطاء (${name}) أو اختر «لا»` };
  }
  return {
    record: {
      bidderId, hasInitiative: d.answer === 'yes', items,
      ...(d.answer === 'no' && d.requestedNoReply ? { requestedNoReply: true as const } : {})
    }
  };
}
