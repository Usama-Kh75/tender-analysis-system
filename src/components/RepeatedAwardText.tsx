import React from 'react';
import { ordinalOrder, type RepeatedAward } from '../utils/repeatedAwards';
import { ordersCountText } from '../utils/arabicCount';
import { formatSheetDate } from '../utils/orderStatus';

// نص تنبيه الإحالة المتكررة، مشترك بين بطاقة التوصية ونافذة ما قبل الترسية (عرض فقط)
export const RepeatedAwardText: React.FC<{ name: string; result: RepeatedAward }> = ({ name, result }) => (
  <>
    سبق اختيار «<bdi>{name}</bdi>» للترسية في {ordersCountText(result.previous.length)} أخرى خلال {result.year}، فتكون هذه {ordinalOrder(result.previous.length + 1)}:
    <ul className="list-disc pr-5 my-1">
      {result.previous.map(p => (
        <li key={p.id}><bdi>{p.orderNumber || 'بلا رقم'}</bdi> (تاريخ الإحالة <bdi>{formatSheetDate(p.date)}</bdi>) — <bdi>{p.title}</bdi></li>
      ))}
    </ul>
    العدّ من المناقصات المحفوظة في هذا المتصفح. البند يخص المناقصات الصغيرة المستمرة التي لم يصدر بشأنها استلام أولي أو التي في مرحلة ما بعد الإحالة، وفيه استثناء، والقرار للجنة.
  </>
);
