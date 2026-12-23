import type { Dispatch, SetStateAction } from 'react';
import { addAuditLog } from '../utils/storageService';
import { offerLockReason } from '../utils/weightedOffer';
import { Bidder, TenderProject } from '../types/tender';
import { clearAnalyseSingleBid, singleBidEligible } from '../utils/tenderDetails';

// السياق المشترك لمصانع المعالجات: المناقصة والمجهز النشط (غير فارغين) ودوال الحفظ والقفل
export interface EditContext {
  currentProject: TenderProject;
  activeBidder: Bidder;
  setProjects: Dispatch<SetStateAction<TenderProject[]>>;
  saveProject: (updatedProj: TenderProject) => void;
  commitBidder: (bidderId: string, update: (b: Bidder) => Bidder, action: string, details: string, meta?: Parameters<typeof addAuditLog>[3]) => void;
  blockedByOffer: (scope: { bidderId?: string; shared?: boolean }) => boolean;
  fmtNum: (v?: number) => string;
}

export function createEditContext(
  currentProject: TenderProject,
  activeBidder: Bidder,
  setProjects: Dispatch<SetStateAction<TenderProject[]>>,
  // يُبلَّغ بكل حفظ لمكدس «تراجع»؛ النسخة السابقة يعرفها App (كشف الموقف يحفظ مناقصات غير الحالية)
  onSaved?: (next: TenderProject) => void
): EditContext {
  const saveProject = (updatedProj: TenderProject) => {
    // طلب تحليل العطاء الواحد لا يبقى بعد زوال شروطه (إضافة مجهز، تغيير العدد...) فلا يعود بلا طلب جديد إن عادت
    const next = updatedProj.analyseSingleBid && !singleBidEligible(updatedProj) ? clearAnalyseSingleBid(updatedProj) : updatedProj;
    setProjects(prev => prev.map(p => p.id === next.id ? next : p));
    onSaved?.(next);
  };

  const fmtNum = (v?: number) => v === undefined ? '—' : v.toLocaleString('en-US', { maximumFractionDigits: 2 });
  // تعديل عطاء واحد بلا إعادة حساب (حقول العرض والصفحة والتأشير لا تدخل في calculateBOQMetrics)، مع قيد في السجل
  const commitBidder = (bidderId: string, update: (b: Bidder) => Bidder, action: string, details: string, meta?: Parameters<typeof addAuditLog>[3]) => {
    let updatedProj: TenderProject = {
      ...currentProject,
      bidders: currentProject.bidders.map(b => b.id === bidderId ? update(b) : b),
      updatedAt: new Date().toISOString()
    };
    updatedProj = addAuditLog(updatedProj, action, details, { bidderId, ...meta });
    saveProject(updatedProj);
  };
  // يرفض تعديلاً يغيّر أرقام عطاء له عرض موزون فعّال أو معتمد، برسالة السبب
  const blockedByOffer = (scope: { bidderId?: string; shared?: boolean }) => {
    const reason = offerLockReason(currentProject, scope);
    if (reason) window.alert(reason);
    return !!reason;
  };

  return { currentProject, activeBidder, setProjects, saveProject, commitBidder, blockedByOffer, fmtNum };
}
