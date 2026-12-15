import type { TenderProject } from '../types/tender';
import { formatCurrency } from './calculations';
import { buildRecommendation } from './recommendation';
import { isThirdOrLaterAnnouncement, reannounceTimes } from './tenderDetails';
import { compareOrderNumbers } from './orderNumber';

/**
 * الورقة الجامعة (قرار أسامة 2026-12-15، المقترح 3 بحجمه الصغير): صفحة واحدة بجدول (رقم الطلبية، الموضوع، التوصية)
 * للمناقصات التي تختارها اللجنة، تُطبع قبل محاضرها المنفصلة. عرض فقط: لا تدخل حساباً ولا ترتيباً ولا توصية،
 * ولا مقارنة بين المناقصات (كل مناقصة قرار مستقل). التوصية سطر موجز من buildRecommendation نفسها، ونصها الكامل في المحضر
 */

export interface CoverSheetRow {
  no: number;
  referenceNumber: string;
  title: string;
  recommendation: string;
}

/** سطر موجز للتوصية. عطاء واحد في الإعلان الأول لا يُكشف سعره: تُوصَف توصيته بلا مبلغ (retender لا يحمل مبلغاً) */
export function coverSheetRecommendation(project: TenderProject): string {
  const rec = buildRecommendation(project);
  const money = (n: number) => formatCurrency(n, project.currency);
  switch (rec.kind) {
    case 'award':
      return rec.primary
        ? `الإحالة على العطاء المقدم من (${rec.primary.name}) بمبلغ (${money(rec.primary.totals.totalBidderAmount)})`
        : 'بانتظار اختيار العطاء';
    case 'tie':
      return `المفاضلة بين العطاءات المتقاربة أو المتساوية: ${rec.closeBids.map(b => b.name).join('، ')}`;
    case 'referral':
      return rec.primary
        ? `رفع الموضوع إلى اللجنة المركزية للنظر في التفاوض (أقل العطاءات: ${rec.primary.name})`
        : 'رفع الموضوع للنظر في التفاوض';
    case 'retender': {
      const reason = rec.retenderReason === 'no-bids' ? 'لم ترد عطاءات: '
        : rec.retenderReason === 'single-bid' ? 'ورد عطاء واحد في الإعلان الأول: '
        : '';
      // لعدم ورود عطاءات أو لورود عطاء واحد: «إعادة الإعلان (للمرة الثانية)» كما في المحضر (recommendationText.ts)
      const direct = rec.retenderReason === 'no-bids' || rec.retenderReason === 'single-bid';
      return reason + (isThirdOrLaterAnnouncement(project)
        ? 'إلغاء المناقصة وإعادة الإعلان عنها في السنة التقويمية اللاحقة'
        : direct ? `إعادة الإعلان${reannounceTimes(project)}`
        : 'عرض الموضوع على جهة التعاقد للنظر في إعادة الإعلان أو الدعوة');
    }
    default:
      return 'لم تُصَغ بعد: بانتظار الكلفة التخمينية';
  }
}

/** صفوف الورقة للمناقصات المختارة، بترتيب رقم الطلبية (كالكشف الرسمي)، وما حُذف من المناقصات يسقط بلا أثر */
export function coverSheetRows(projects: TenderProject[], selectedIds: Iterable<string>): CoverSheetRow[] {
  const chosen = new Set(selectedIds);
  return projects
    .filter(p => chosen.has(p.id))
    .sort((a, b) => compareOrderNumbers(a.referenceNumber ?? '', b.referenceNumber ?? ''))
    .map((p, i) => ({
      no: i + 1,
      referenceNumber: (p.referenceNumber ?? '').trim(),
      title: p.title,
      recommendation: coverSheetRecommendation(p)
    }));
}
