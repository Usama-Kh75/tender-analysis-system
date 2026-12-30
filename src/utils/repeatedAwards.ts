// الإحالة المتكررة على الشركة نفسها (ضوابط رقم (5) أولاً/5): تنبيه عرض فقط من المناقصات المحفوظة.
// لا يدخل حساباً ولا ترتيباً ولا محضراً ولا Excel. معيار النص المناقصات الصغيرة التي لم يصدر بشأنها استلام أولي وفيه استثناء،
// والعدّ بالسنة التقويمية طلب صاحب المشروع لا حكم النص.
import type { TenderProject } from '../types/tender';
import { buildRecommendation } from './recommendation';
import { liveLogs } from './bidderAuditEngine';
import { currentStatus } from './orderStatus';
import { formatOrderNumber } from './orderNumber';
import { companyKey } from './nameKey';
import { localDate } from './localDate';

export interface PreviousAward { id: string; orderNumber: string; title: string; date: string }
export interface RepeatedAward { year: number; previous: PreviousAward[] }

/** تُنبَّه اللجنة حين يبلغ السابق هذا العدد (فتكون هذه الرابعة) */
const PREVIOUS_LIMIT = 3;

/** تاريخ الإحالة: مذكرة آخر موقف «تمت الإحالة»، وإلا آخر قيد حي لاختيار الترسية (كما في statusLag)، وإلا آخر تحديث */
function awardDate(p: TenderProject): string {
  const referred = [...(p.statusLog ?? [])].reverse().find(s => s.stage === 'referred' && s.memoDate);
  if (referred?.memoDate) return referred.memoDate;
  let at = NaN;
  for (const l of liveLogs(p.auditLogs ?? [])) {
    const d = l.details ?? '';
    if (l.action !== 'تحديث حالة العطاء' || !(d.includes('إلى (recommended)') || d.includes('إلى (awarded)'))) continue;
    const t = Date.parse(l.timestamp);
    if (!Number.isNaN(t) && !(at >= t)) at = t;
  }
  if (Number.isNaN(at)) at = Date.parse(p.updatedAt);
  return Number.isNaN(at) ? '' : localDate(new Date(at));
}

/** من اختارته اللجنة للترسية، أو undefined */
const chosenBidder = (p: TenderProject) => {
  const rec = buildRecommendation(p);
  return rec.kind === 'award' && rec.chosenByCommittee ? rec.primary : undefined;
};

export function repeatedAwards(project: TenderProject, bidderId: string, projects: TenderProject[], today: string): RepeatedAward | null {
  const company = companyKey(project.bidders.find(b => b.id === bidderId)?.name);
  if (!company) return null;
  // تاريخ هذه الإحالة إن كانت الشركة هي المختارة، وإلا اليوم (اختيار يُنظر فيه الآن ولو سبقه فائز آخر)
  const at = (chosenBidder(project)?.id === bidderId && awardDate(project)) || today;
  const year = at.slice(0, 4);
  const own = formatOrderNumber(project.referenceNumber);
  const found = projects
    .filter(p => p.id !== project.id && currentStatus(p)?.stage !== 'readvertise' && companyKey(chosenBidder(p)?.name) === company)
    .map(p => ({ id: p.id, orderNumber: formatOrderNumber(p.referenceNumber), title: p.title, date: awardDate(p) }))
    .filter(x => x.date.slice(0, 4) === year && x.date <= at && !(own && x.orderNumber === own))
    .sort((a, b) => a.date.localeCompare(b.date) || a.orderNumber.localeCompare(b.orderNumber, 'ar', { numeric: true }));
  // الطلبية الواحدة برقمها تُعدّ مرة، والرقم الفارغ لا يُجمع
  const seen = new Set<string>();
  const previous = found.filter(x => {
    if (!x.orderNumber) return true;
    if (seen.has(x.orderNumber)) return false;
    seen.add(x.orderNumber);
    return true;
  });
  return previous.length >= PREVIOUS_LIMIT ? { year: Number(year), previous } : null;
}

const ORDINALS = ['الرابعة', 'الخامسة', 'السادسة', 'السابعة', 'الثامنة', 'التاسعة', 'العاشرة'];
/** ترتيب الطلبية: «الرابعة» … «العاشرة»، ثم «رقم N» */
export const ordinalOrder = (n: number): string => ORDINALS[n - 4] ?? `رقم ${n}`;
