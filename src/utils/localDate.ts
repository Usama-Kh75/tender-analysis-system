// تاريخ اليوم بتوقيت الجهاز (YYYY-MM-DD): toISOString يعطي تاريخ UTC، فآخر الليل في العراق
// (حتى الثالثة فجراً) يقع في اليوم السابق، كنسخة حُفظت 01:37 يوم 18 فسُمّيت باسم 17
export const localDate = (d: Date = new Date()): string =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

const two = (n: number): string => String(n).padStart(2, '0');

/** التاريخ كما يُعرض: 23/12/2026 بأرقام لاتينية وبتوقيت الجهاز، أياً كانت لغة المتصفح */
export const displayDate = (value: string | number | Date = new Date()): string => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()}`;
};

/** التاريخ والوقت كما يُعرضان: 23/12/2026 21:58 */
export const displayDateTime = (value: string | number | Date): string => {
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? '—' : `${displayDate(d)} ${two(d.getHours())}:${two(d.getMinutes())}`;
};
