// كشف موقف الطلبيات إلى Excel بأسلوب ملفات اللجنة (Arial، رأس أبيض غامق على 1F4E78، حدود رفيعة، RTL).
// وثيقة رسمية: بتوقيع رئيس اللجنة وحده. الصفوف من statusSheetRows نفسها التي تُبنى منها الطباعة
import * as XLSX from 'xlsx-js-style';
import { downloadXlsx } from './xlsxPrint';
import { formatSheetDate, TONE_STYLES } from './orderStatus';
import type { StatusSheetRow } from './orderStatus';

const FONT = 'Arial';
const THIN = { style: 'thin', color: { rgb: 'FF000000' } };
const BOX = { top: THIN, bottom: THIN, left: THIN, right: THIN };

export type StatusColumnKey = 'no' | 'referenceNumber' | 'title' | 'announcement' | 'receivedAt' | 'receivedBids' | 'action' | 'settlement' | 'memoNo' | 'date' | 'note';
export type OptionalStatusColumnKey = 'announcement' | 'receivedAt' | 'receivedBids' | 'settlement' | 'memoNo' | 'date' | 'note';

export interface StatusColumnDef {
  key: StatusColumnKey;
  header: string;
  wch: number;
  align: 'right' | 'center';
  optional: boolean;
}

// تعريف أعمدة الكشف: مصدر واحد للمعاينة والطباعة وExcel. الأعمدة الاختيارية تُعرض أو تُخفى
export const STATUS_COLUMNS: StatusColumnDef[] = [
  { key: 'no', header: 'ت', wch: 5, align: 'center', optional: false },
  { key: 'referenceNumber', header: 'رقم الطلبية', wch: 18, align: 'center', optional: false },
  { key: 'title', header: 'الموضوع', wch: 40, align: 'right', optional: false },
  { key: 'announcement', header: 'الإعلان', wch: 14, align: 'center', optional: true },
  { key: 'receivedAt', header: 'تاريخ الاستلام', wch: 14, align: 'center', optional: true },
  { key: 'receivedBids', header: 'العطاءات المستلمة', wch: 12, align: 'center', optional: true },
  { key: 'action', header: 'الإجراء', wch: 40, align: 'right', optional: false },
  { key: 'settlement', header: 'حسم الإحالة', wch: 18, align: 'center', optional: true },
  { key: 'memoNo', header: 'رقم المذكرة', wch: 14, align: 'center', optional: true },
  { key: 'date', header: 'التاريخ', wch: 14, align: 'center', optional: true },
  { key: 'note', header: 'الملاحظات', wch: 30, align: 'right', optional: true }
];

export const STATUS_SHEET_HEADERS = STATUS_COLUMNS.map(c => c.header);

/** الأعمدة الاختيارية التي فيها قيمة غير فارغة في صف واحد على الأقل (الافتراضي عند فتح الكشف). */
export function defaultStatusColumns(rows: StatusSheetRow[]): OptionalStatusColumnKey[] {
  return STATUS_COLUMNS
    .filter(c => c.optional && rows.some(r => String(r[c.key as keyof StatusSheetRow] ?? '').trim() !== ''))
    .map(c => c.key as OptionalStatusColumnKey);
}

/** الأعمدة المعروضة: الثابتة دائماً، والاختيارية المختارة فقط (بلا تحديد = كلها). */
export function shownStatusColumns(optional?: Iterable<OptionalStatusColumnKey>): StatusColumnDef[] {
  const chosen = optional ? new Set<string>(optional) : null;
  return STATUS_COLUMNS.filter(c => !c.optional || !chosen || chosen.has(c.key));
}

export const statusSheetTitle = (asOf: string): string => `موقف الطلبيات لغاية ${formatSheetDate(asOf)}`;

export function buildStatusSheetWorkbook(rows: StatusSheetRow[], asOf: string, columns?: Iterable<OptionalStatusColumnKey>, committeeName?: string | null): XLSX.WorkBook {
  const cols = shownStatusColumns(columns);
  const lastCol = cols.length - 1;
  // اسم اللجنة سطر مدموج فوق العنوان إن وُجد؛ وبلا اسم تبقى الورقة كما كانت (o = إزاحة الصفوف)
  const name = committeeName?.trim() ?? '';
  const o = name ? 1 : 0;
  const aoa: (string | number)[][] = [
    ...(name ? [[name]] : []),
    [statusSheetTitle(asOf)],
    cols.map(c => c.header),
    // أسطر «السابق» للشاشة وحدها، فلا تدخل خلية الإجراء
    ...rows.map(r => cols.map(c => r[c.key]))
  ];
  const signRow = aoa.length + 1;
  const pad = Array<string>(cols.length - 2).fill('');
  aoa.push([], [...pad, 'رئيس اللجنة'], [...pad, 'التوقيع: .....................']);
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  ws['!cols'] = cols.map(c => ({ wch: c.wch }));
  // إعداد الطباعة: A4 أفقي (حتى 11 عموداً)، ملاءمة العرض، تكرار صف الرؤوس، «صفحة P من N» (تكتبها downloadXlsx)
  ws['!margins'] = { left: 0.4, right: 0.4, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 };
  ws['!print'] = { orientation: 'landscape', repeatRow: o + 1 };
  // توقيع رئيس اللجنة في آخر عمودين (يسار الصفحة في ورقة RTL): كل سطر دمج الأخيرين
  const signCol = lastCol - 1;
  ws['!merges'] = [
    ...Array.from({ length: o + 1 }, (_, r) => ({ s: { r, c: 0 }, e: { r, c: lastCol } })),
    ...[signRow, signRow + 1].map(r => ({ s: { r, c: signCol }, e: { r, c: lastCol } }))
  ];

  const style = (r: number, c: number, s: object) => {
    const ref = XLSX.utils.encode_cell({ r, c });
    if (!ws[ref]) ws[ref] = { t: 's', v: '' };
    ws[ref].s = s;
  };
  for (let c = 0; c <= lastCol; c++) {
    if (name) style(0, c, { font: { name: FONT, sz: 12, bold: true }, alignment: { horizontal: 'center', vertical: 'center' } });
    style(o, c, { font: { name: FONT, sz: 14, bold: true }, alignment: { horizontal: 'center', vertical: 'center' } });
    style(o + 1, c, {
      font: { name: FONT, sz: 10, bold: true, color: { rgb: 'FFFFFFFF' } },
      fill: { patternType: 'solid', fgColor: { rgb: 'FF1F4E78' } },
      border: BOX,
      alignment: { horizontal: 'center', vertical: 'center', wrapText: true }
    });
    for (let r = o + 2; r < aoa.length; r++) {
      const tone = rows[r - o - 2]?.tone;
      style(r, c, {
        font: { name: FONT, sz: 10 },
        // ما تحت الجدول (سطر فارغ والتوقيع) بلا إطار
        ...(rows[r - o - 2] ? { border: BOX } : {}),
        ...(tone && tone !== 'none' ? { fill: { patternType: 'solid', fgColor: { rgb: TONE_STYLES[tone].excel } } } : {}),
        // رقم الطلبية سطر واحد لا يلتفّ عند المسافات حول «/» (طلب أسامة 2026-11-10)
        alignment: { horizontal: cols[c].align, vertical: 'center', wrapText: cols[c].key !== 'referenceNumber' },
        // أرقام الطلبية والمذكرة والتواريخ نصوص تُحفظ كما كُتبت؛ عمود «ت» رقم فلا يُنسَّق نصاً
        ...(cols[c].key === 'no' ? {} : { numFmt: '@' })
      });
    }
  }

  // توقيع رئيس اللجنة تحت الجدول في آخر عمودين، بلا حدود
  for (const r of [signRow, signRow + 1]) {
    for (const c of [signCol, lastCol]) {
      style(r, c, { font: { name: FONT, sz: 10, bold: r === signRow }, alignment: { horizontal: 'center', vertical: 'center' } });
    }
  }

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'موقف الطلبيات');
  wb.Workbook = { Views: [{ RTL: true }] };
  return wb;
}

export function exportStatusSheetToExcel(rows: StatusSheetRow[], asOf: string, columns?: Iterable<OptionalStatusColumnKey>, committeeName?: string | null): void {
  downloadXlsx(buildStatusSheetWorkbook(rows, asOf, columns, committeeName), `موقف الطلبيات ${asOf}.xlsx`);
}
