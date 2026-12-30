import React from 'react';
import type { ReferralSettlement } from '../utils/referralSettlement';

// سطر حسم الإحالة أعلى نافذة الموقف؛ لا شيء حين لا حكم
export const SettlementLine: React.FC<{ value: ReferralSettlement | null }> = ({ value }) => value && (
  <p className={`text-xs font-bold rounded-lg border px-3 py-2 wrap-break-word ${value.settled ? 'text-emerald-900 bg-emerald-50 border-emerald-300' : 'text-amber-900 bg-amber-50 border-amber-300'}`}>
    {value.settled ? 'الإحالة: حُسمت' : `الإحالة: لم تُحسم — السبب: ${value.reason}`}
  </p>
);
