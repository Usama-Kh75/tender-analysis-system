import type { ReviewCommitteeKind, StatusBranch, StatusEntry, StatusOrder, StatusStage, TenderProject } from '../types/tender';
import { announcementLabel, receivedBidsText } from './tenderDetails';
import { compareOrderNumbers, formatOrderNumber } from './orderNumber';
import { statusLag } from './statusLag';
import { validityAlert } from './bidValidity';
import { referralSettlement, settlementCell } from './referralSettlement';
import { localDate } from './localDate';

const sheetValidity = (p: TenderProject) => {
  const a = validityAlert(p, localDate());
  return a ? { level: a.level, text: a.text } : undefined;
};

/**
 * موقف الطلبية: سجل وعرض فقط، لا يدخل في أي حساب أو توصية.
 * الموقف الحالي هو آخر إدخال في السجل لا الأحدث تاريخاً.
 */

export const STAGE_ORDER: StatusStage[] = ['analysis', 'awaitingBidders', 'audit', 'returnedFromAudit', 'reviewCommittee', 'returnedFromReview', 'reviewApproved', 'referralPending', 'referred', 'sentToContracts', 'readvertise', 'other'];

export const STAGE_LABELS: Record<StatusStage, string> = {
  analysis: 'قيد التحليل',
  awaitingBidders: 'بانتظار إجابة الشركات',
  audit: 'لدى قسم الرقابة والتدقيق الداخلي',
  returnedFromAudit: 'معادة من التدقيق إلى اللجنة',
  reviewCommittee: 'لدى لجنة المصادقة على الإحالة',
  returnedFromReview: 'معادة من لجنة المصادقة على الإحالة',
  reviewApproved: 'تمت المصادقة على التوصية',
  referralPending: 'قيد الإحالة',
  referred: 'تمت الإحالة',
  sentToContracts: 'أُرسلت إلى العقود',
  readvertise: 'إعادة إعلان',
  other: 'إجراء آخر'
};

export const BRANCHES_OF: Record<StatusStage, StatusBranch[]> = {
  analysis: ['technical', 'commercial', 'documents'],
  awaitingBidders: [],
  audit: [],
  returnedFromAudit: [],
  reviewCommittee: ['negotiation'],
  returnedFromReview: ['reduction', 'restudy', 'completion', 'otherReturn'],
  reviewApproved: [],
  referralPending: [],
  referred: [],
  sentToContracts: [],
  readvertise: [],
  other: []
};

export const BRANCH_LABELS: Record<StatusBranch, string> = {
  technical: 'بانتظار نتيجة التحليل الفني من الجهة الطالبة',
  commercial: 'التحليل التجاري',
  documents: 'استكمال الوثائق (مخاطبة المشتريات المحلية)',
  negotiation: 'قيد التفاوض',
  reduction: 'التفاوض لتخفيض الأسعار',
  restudy: 'إعادة الدراسة وتقييم العطاءات',
  completion: 'استكمال البيانات أو الوثائق',
  otherReturn: 'سبب آخر'
};

/** المراحل التي تُسمّى فيها لجنة المصادقة على الإحالة (الفرعية أو المركزية) */
export const COMMITTEE_STAGES: StatusStage[] = ['reviewCommittee', 'returnedFromReview', 'reviewApproved'];
export const COMMITTEE_LABELS: Record<ReviewCommitteeKind, string> = { sub: 'الفرعية', central: 'المركزية' };
const isCommittee = (v: unknown): v is ReviewCommitteeKind => typeof v === 'string' && Object.hasOwn(COMMITTEE_LABELS, v);

/** خيارا قائمة «اللجنة» في نموذجي الموقف */
export const COMMITTEE_OPTIONS: Record<ReviewCommitteeKind, string> = { sub: 'الفرعية (لجنة التشكيل)', central: 'المركزية (ما تجاوز صلاحية التشكيل)' };

/** لام الجر على اسم الجهة: «للشركة»، «للجنة»، «لوزارة»، وما لا يبدأ بحرف عربي «لـ (الاسم)» */
export function withLam(name: string): string {
  if (name.startsWith('الل')) return `ل${name.slice(2)}`;
  if (name.startsWith('ال')) return `لل${name.slice(2)}`;
  return /^[\u0621-\u064A]/.test(name) ? `ل${name}` : `لـ (${name})`;
}

/** اسم اللجنة على نص التعليمات (المادة 16/أولاً وثالثاً)، بوصفها إن سُجّل؛ ولجنة التشكيل تُضاف إلى اسم الجهة (أسامة 2026-12-30) */
export const reviewCommitteeName = (committee?: ReviewCommitteeKind, entityName?: string): string => {
  if (!isCommittee(committee)) return 'لجنة المصادقة على الإحالة';
  const entity = committee === 'sub' ? entityName?.trim() : '';
  return entity ? `لجنة المصادقة على الإحالة ${withLam(entity)}` : `اللجنة ${COMMITTEE_LABELS[committee]} للمصادقة على الإحالة`;
};

/** نص المصادقة (المادة 16/ثانياً/أ) */
export const approvalText = (committee?: ReviewCommitteeKind, entityName?: string): string => {
  if (!isCommittee(committee)) return 'تمت المصادقة على التوصية';
  return committee === 'sub' && entityName?.trim()
    ? `صادقت ${reviewCommitteeName(committee, entityName)} على التوصية`
    : `صادقت اللجنة ${COMMITTEE_LABELS[committee]} على التوصية`;
};

/** السجل كله لإدخال جديد، وما قبل الإدخال المعدَّل وحده عند التعديل */
function entriesBefore(log: StatusEntry[], editingId?: string | null): StatusEntry[] {
  const i = editingId ? log.findIndex(e => e.id === editingId) : -1;
  return i < 0 ? log : log.slice(0, i);
}

/** لجنة الإدخال الافتراضية: لجنة آخر إدخال سابق لمرحلة لجنة، وإلا الفرعية */
export const defaultCommittee = (log: StatusEntry[] = [], editingId?: string | null): ReviewCommitteeKind =>
  [...entriesBefore(log, editingId)].reverse().find(e => COMMITTEE_STAGES.includes(e.stage) && isCommittee(e.committee))?.committee ?? 'sub';

/** رفعٌ إلى المركزية بلا ذكر سابق للجنة التشكيل (أو غير المحددة) في السجل؛ للتذكير وحده */
export function centralWithoutSub(log: StatusEntry[], stage: StatusStage, committee: ReviewCommitteeKind | '' | undefined, editingId?: string | null): boolean {
  if (stage !== 'reviewCommittee' || committee !== 'central') return false;
  return !entriesBefore(log, editingId).some(e => COMMITTEE_STAGES.includes(e.stage) && e.committee !== 'central');
}

export const centralHint = (entityName?: string): string =>
  `تُحال التوصية أولاً إلى ${reviewCommitteeName('sub', entityName)}، وتُرفع إلى المركزية إذا تجاوزت صلاحيتها المالية. إن سبق ذلك فسجّله في الموقف`;

/** مراحل يُذكَّر عندها برقم القرار أو المذكرة (اختياري، لا يمنع الحفظ) */
export const MEMO_HINT_STAGES: StatusStage[] = ['returnedFromReview', 'reviewApproved', 'returnedFromAudit'];
export const MEMO_HINT = 'سجّل رقم القرار أو المذكرة وتاريخه إن وُجد، واحتفظ بنسخته خارج النظام (اختياري)';

const isStage = (v: unknown): v is StatusStage => typeof v === 'string' && Object.hasOwn(STAGE_LABELS, v);

/** تاريخ صالح = YYYY-MM-DD يقرؤه Date ويعيد كتابته بالتنسيق نفسه. */
function isValidDate(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const DASHED_DETAIL_STAGES: StatusStage[] = ['audit', 'returnedFromAudit', 'reviewCommittee', 'returnedFromReview'];

export function statusText(e: Pick<StatusEntry, 'stage' | 'branch' | 'customText' | 'committee'>, entityName?: string): string {
  const detail = typeof e.customText === 'string' ? e.customText.trim() : '';
  if (e.stage === 'other') return e.customText ?? '';
  // مرحلة غير معروفة (من نسخة أحدث) تُعامل «غير محدد» ولا تُحذف
  if (!isStage(e.stage)) return 'غير محدد';
  // الإجراء في سطر والتفصيل في السطر التالي (التفصيل حقل حر قد يكون جهة أو جملة، فلا «إلى»)
  if (e.stage === 'referred') return detail ? `${STAGE_LABELS.referred}\n${detail}` : STAGE_LABELS.referred;
  const label = e.stage === 'reviewApproved' ? approvalText(e.committee, entityName)
    : e.stage === 'reviewCommittee' && e.committee === 'central' ? `رُفعت إلى ${reviewCommitteeName('central')}`
    : COMMITTEE_STAGES.includes(e.stage) ? STAGE_LABELS[e.stage].replace(reviewCommitteeName(), () => reviewCommitteeName(e.committee, entityName))
    : STAGE_LABELS[e.stage];
  const base = e.branch ? `${label}: ${BRANCH_LABELS[e.branch]}` : label;
  // التفصيل مع هذه المراحل جملة مستقلة (سبب عدم الحسم)، ومع غيرها تكملة للإجراء
  return detail ? `${base}${DASHED_DETAIL_STAGES.includes(e.stage) ? ' — ' : ' '}${detail}` : base;
}

/** نص الموقف في سطر واحد (سجل التدقيق، الترويسة، بطاقة المناقصة): الأسطر تُوصل بـ « — ». */
export const statusLine = (e: Pick<StatusEntry, 'stage' | 'branch' | 'customText' | 'committee'>, entityName?: string): string => statusText(e, entityName).replace(/\s*\n\s*/g, ' — ');

export function validateStatusEntry(e: Pick<StatusEntry, 'stage' | 'branch' | 'customText' | 'memoDate'>): string | null {
  if (!isStage(e.stage)) return 'الإجراء غير معروف';
  if (e.stage === 'other' && !e.customText?.trim()) return 'اكتب نص الإجراء الآخر';
  if (e.branch && !BRANCHES_OF[e.stage].includes(e.branch)) return 'الفرع المختار لا يتبع هذا الإجراء';
  if (e.stage === 'returnedFromReview' && !e.branch) return 'اختر سبب الإعادة';
  if (e.branch === 'otherReturn' && !e.customText?.trim()) return 'اكتب سبب الإعادة';
  // التاريخ اختياري؛ إن وُجد فيجب أن يكون صالحاً
  if (e.memoDate !== undefined && e.memoDate !== '' && !isValidDate(e.memoDate)) return 'تاريخ المذكرة أو الإجراء غير صالح';
  return null;
}

/** فروع الإجراء؛ فارغة لإجراء مجهول (من نسخة أحدث) بدل أن ترمي. */
export const branchesOf = (stage: string): StatusBranch[] => (isStage(stage) ? BRANCHES_OF[stage] : []);

const isText = (v: unknown): v is string => typeof v === 'string';

/**
 * ينظّف السجل المحمَّل. يُبقي عناصره نفسها (مراجعها) حين لا يتغير شيء، فلا تُنسخ مناقصة سليمة.
 * المرحلة المجهولة تبقى (تُعرض «غير محدد») كي لا يتحول الموقف الحالي بصمت إلى إدخال سابق؛ والمعرّف
 * المفقود أو المكرر يُستبدل بمعرّف جديد؛ والفرع الذي لا يتبع إجراءه، والنص الذي ليس نصاً، يُحذفان.
 */
export function sanitizeStatusLog(raw: unknown): StatusEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: StatusEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const e = item as StatusEntry;
    if (typeof e.stage !== 'string') continue;
    let copy: Record<string, unknown> | null = null;
    const edit = () => (copy ??= { ...e });
    if (!isText(e.id) || e.id === '' || seen.has(e.id)) edit().id = `status-fix-${out.length}-${Math.random().toString(36).substring(2, 8)}`;
    // تاريخ غير صالح يُحذف ويبقى الإدخال (التاريخ اختياري)
    if (e.memoDate !== undefined && !isValidDate(e.memoDate)) delete edit().memoDate;
    if (e.branch !== undefined && !(isStage(e.stage) && BRANCHES_OF[e.stage].includes(e.branch))) delete edit().branch;
    if (e.committee !== undefined && !(COMMITTEE_STAGES.includes(e.stage) && isCommittee(e.committee))) delete edit().committee;
    for (const key of ['memoNo', 'note', 'customText'] as const) {
      if (e[key] !== undefined && !isText(e[key])) delete edit()[key];
    }
    const result = (copy ?? e) as unknown as StatusEntry;
    seen.add(result.id);
    out.push(result);
  }
  return out;
}

export function currentStatus(p: TenderProject): StatusEntry | undefined {
  return p.statusLog?.at(-1);
}

export function formatSheetDate(iso?: string): string {
  if (!isValidDate(iso)) return '';
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
}

/**
 * لون صف الكشف بحسب الموقف الحالي (عرض فقط، طلب أسامة 2026-12-15): المحالة أخضر، وإعادة الإعلان بنفسجي،
 * والمعادة إلى اللجنة (من التدقيق أو من لجنة المصادقة على الإحالة) كهرماني لأنها عمل ينتظرها، وما لم يُنجز بعد (التحليل وما قبل الإحالة) أزرق فاتح؛ و«إجراء آخر» (ومنه الملغاة) أو بلا موقف بلا لون.
 */
export type StatusTone = 'referred' | 'readvertise' | 'inProgress' | 'returned' | 'none';

const REFERRED_STAGES: StatusStage[] = ['referred', 'sentToContracts'];
const RETURNED_STAGES: StatusStage[] = ['returnedFromAudit', 'returnedFromReview'];
const IN_PROGRESS_STAGES: StatusStage[] = ['analysis', 'awaitingBidders', 'audit', 'reviewCommittee', 'reviewApproved', 'referralPending'];

export function stageTone(stage: string | undefined): StatusTone {
  if (!stage || !isStage(stage)) return 'none';
  if (REFERRED_STAGES.includes(stage)) return 'referred';
  if (stage === 'readvertise') return 'readvertise';
  if (RETURNED_STAGES.includes(stage)) return 'returned';
  return IN_PROGRESS_STAGES.includes(stage) ? 'inProgress' : 'none';
}

/** ألوان الصفوف: صنف Tailwind للشاشة والطباعة، ولون خلفية Excel (ARGB) */
export const TONE_STYLES: Record<Exclude<StatusTone, 'none'>, { label: string; className: string; excel: string }> = {
  referred: { label: 'محالة', className: 'bg-emerald-100', excel: 'FFD1FAE5' },
  readvertise: { label: 'إعادة إعلان', className: 'bg-violet-100', excel: 'FFEDE9FE' },
  inProgress: { label: 'قيد التحليل والإجراءات قبل الإحالة', className: 'bg-sky-100', excel: 'FFE0F2FE' },
  returned: { label: 'معادة إلى اللجنة', className: 'bg-amber-100', excel: 'FFFEF3C7' }
};

export interface StatusSheetRow {
  no: number;
  /** لون الصف من الموقف الحالي (عرض فقط) */
  tone: StatusTone;
  kind: 'tender' | 'order';
  id: string;
  referenceNumber: string;
  title: string;
  announcement: string;
  receivedAt: string;
  /** العطاءات المستلمة: «0» تعني لم ترد عطاءات، وفارغ = غير مُدخل */
  receivedBids: string;
  action: string;
  /** حسم الإحالة: «حُسمت» أو «لم تُحسم» أو فارغ ومعها السبب حين لا يُفهم من خلية الإجراء بجانبه */
  settlement: string;
  /** خلية الحسم فيها السبب فيُسمح لها بالالتفاف */
  settlementHasReason: boolean;
  memoNo: string;
  date: string;
  note: string;
  /** سجلات أقدم بالرقم نفسه (الأحدث أولاً): أسطر رمادية على الشاشة وحدها تحت الإجراء (لا تُطبع ولا تُصدَّر)؛ ما رُفع تذكيره لا يدخلها. */
  previous: { kind: 'tender' | 'order'; id: string; text: string }[];
  /** عدد السجلات الأقدم التي رُفع تذكيرها (hiddenAsPrevious) فلا تظهر في previous، ومعرّفاتها لإعادة إظهارها */
  hiddenPrevious: number;
  hiddenPreviousIds: { kind: 'tender' | 'order'; id: string }[];
  /** تنبيه عرض فقط (لا يُطبع ولا يُصدَّر): الموقف متأخر عن عمل اللجنة في النظام؛ للمناقصات وحدها (utils/statusLag.ts). */
  lag?: string;
  /** تنبيه نفاذية العطاءات (عرض فقط، لا يُطبع ولا يُصدَّر) */
  validity?: { level: 'warn' | 'late' | 'expired'; text: string };
}

export type StatusSortKey = 'number' | 'stage' | 'referral';

export const REFERRAL_FIRST_ORDER: StatusStage[] = ['referred', 'referralPending', 'sentToContracts', 'reviewApproved', 'returnedFromReview', 'reviewCommittee', 'returnedFromAudit', 'audit', 'analysis', 'awaitingBidders', 'other', 'readvertise'];

type SheetSource = { kind: 'tender' | 'order'; item: TenderProject | StatusOrder };

// الطلبية بلا تحليل لا اسم جهة لها
const entityOf = (item: TenderProject | StatusOrder): string | undefined => 'bidders' in item ? item.entityName : undefined;

/**
 * كشف الموقف: المناقصات المحفوظة والطلبيات بلا تحليل معاً.
 * 'number' (الافتراضي): برقم الطلبية (السنة ثم التسلسل ثم الرمز).
 * 'stage': مجموعات بحسب الإجراء الحالي بترتيب STAGE_ORDER (المجهول بعد «إجراء آخر»، وبلا موقف أخيراً)، وداخل المجموعة برقم الطلبية.
 * 'referral': كـ 'stage' لكن بترتيب REFERRAL_FIRST_ORDER (الإحالة أولاً؛ المجهول بعد القائمة، وبلا موقف أخيراً).
 */
export function statusSheetRows(projects: TenderProject[], orders: StatusOrder[] = [], sortBy: StatusSortKey = 'number'): StatusSheetRow[] {
  const sources: SheetSource[] = [
    ...projects.map(item => ({ kind: 'tender' as const, item })),
    ...orders.map(item => ({ kind: 'order' as const, item }))
  ];
  const order = sortBy === 'referral' ? REFERRAL_FIRST_ORDER : STAGE_ORDER;
  const stageRank = (p: TenderProject | StatusOrder): number => {
    const s = p.statusLog?.at(-1);
    if (!s) return order.length + 1;
    const i = order.indexOf(s.stage);
    return i === -1 ? order.length : i;
  };
  // الأحدث أولاً: مرة الإعلان الأعلى، ثم وقت تسجيل آخر موقف، ثم updatedAt (والتعادل يبقى بترتيب الإدخال)
  const newestFirst = (a: SheetSource, b: SheetSource): number => {
    const an = a.item.announcementNo ?? 0, bn = b.item.announcementNo ?? 0;
    if (an !== bn) return bn - an;
    const ar = a.item.statusLog?.at(-1)?.recordedAt ?? '', br = b.item.statusLog?.at(-1)?.recordedAt ?? '';
    if (ar !== br) return ar < br ? 1 : -1;
    const au = a.item.updatedAt ?? '', bu = b.item.updatedAt ?? '';
    if (au !== bu) return au < bu ? 1 : -1;
    return 0;
  };
  // صف واحد لكل رقم طلبية؛ الرقم الفارغ لا يُدمج أبداً
  const groups = new Map<string, SheetSource[]>();
  const merged: { primary: SheetSource; older: SheetSource[] }[] = [];
  for (const src of sources) {
    const key = formatOrderNumber(src.item.referenceNumber ?? '');
    const g = key ? groups.get(key) : undefined;
    if (g) { g.push(src); continue; }
    const list = [src];
    if (key) groups.set(key, list);
    merged.push({ primary: src, older: list });
  }
  for (const m of merged) {
    const list = [...m.older].sort(newestFirst);
    m.primary = list[0];
    m.older = list.slice(1);
  }
  const previousLine = (src: SheetSource): string => {
    const label = announcementLabel(src.item.announcementNo);
    const s = src.item.statusLog?.at(-1);
    const status = s ? (statusLine(s, entityOf(src.item)) || 'غير محدد') : 'لم يُسجَّل موقف';
    return `${label ? `السابق (${label})` : 'السابق'}: ${status}`;
  };
  const sorted = merged.sort((a, b) => {
    if (sortBy !== 'number') {
      const d = stageRank(a.primary.item) - stageRank(b.primary.item);
      if (d) return d;
    }
    return compareOrderNumbers(a.primary.item.referenceNumber ?? '', b.primary.item.referenceNumber ?? '');
  });
  return sorted.map(({ primary: { kind, item: p }, older }, i) => {
    const s = p.statusLog?.at(-1);
    return {
      previous: older.filter(o => o.item.hiddenAsPrevious !== true).map(o => ({ kind: o.kind, id: o.item.id, text: previousLine(o) })),
      hiddenPrevious: older.filter(o => o.item.hiddenAsPrevious === true).length,
      hiddenPreviousIds: older.filter(o => o.item.hiddenAsPrevious === true).map(o => ({ kind: o.kind, id: o.item.id })),
      no: i + 1,
      tone: stageTone(s?.stage),
      kind,
      id: p.id,
      referenceNumber: p.referenceNumber ?? '',
      title: p.title ?? '',
      announcement: announcementLabel(p.announcementNo) ?? '',
      receivedAt: formatSheetDate(p.receivedAt),
      receivedBids: receivedBidsText(p.receivedBidsCount),
      action: s ? statusText(s, entityOf(p)) : '',
      ...settlementCell(referralSettlement(p)),
      memoNo: s?.memoNo ?? '',
      date: s ? formatSheetDate(s.memoDate) : '',
      note: s?.note ?? '',
      lag: kind === 'tender' ? statusLag(p as TenderProject)?.text : undefined,
      validity: kind === 'tender' ? sheetValidity(p as TenderProject) : undefined
    };
  });
}

export { isValidDate };

/** نص زر الموقف في رأس المناقصة: آخر مدخل في المصفوفة (لا الأحدث تاريخاً) */
export function statusBadgeText(log: StatusEntry[] | undefined, entityName?: string): string {
  const last = log?.[log.length - 1];
  return last ? `الموقف: ${statusLine(last, entityName) || 'غير محدد'}` : 'الموقف: لم يُسجَّل';
}
