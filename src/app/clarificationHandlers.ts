import { addAuditLog } from '../utils/storageService';
import { cleanClarification, cleanClarifications, clarificationLine } from '../utils/clarifications';
import type { Clarification, TenderProject } from '../types/tender';

/** طلبات التوضيح لعطاء (ضوابط رقم (4) ثامناً): تُحفظ القائمة كلها بقيد واحد يذكر ما تغيّر. تعيد رسالة خطأ عربية أو null */
export function createClarificationHandlers(project: TenderProject, saveProject: (p: TenderProject) => void) {
  const handleSaveClarifications = (bidderId: string, list: Clarification[]): string | null => {
    const bidder = project.bidders.find(b => b.id === bidderId);
    if (!bidder) return 'المجهز غير موجود';
    if (list.some(c => !c.subject.trim())) return 'اكتب ما طُلب توضيحه في كل طلب';
    const next = list.map(cleanClarification).filter((c): c is Clarification => !!c);
    const prev = cleanClarifications(bidder.clarifications);
    if (JSON.stringify(next) === JSON.stringify(prev)) return null;

    const before = new Map(prev.map(c => [c.id, c]));
    const after = new Set(next.map(c => c.id));
    const changes = [
      ...next.filter(c => !before.has(c.id)).map(c => `أُضيف: ${clarificationLine(c)}`),
      ...next.filter(c => before.has(c.id) && JSON.stringify(before.get(c.id)) !== JSON.stringify(c)).map(c => `عُدّل: ${clarificationLine(c)}`),
      ...prev.filter(c => !after.has(c.id)).map(c => `حُذف: ${clarificationLine(c)}`)
    ];

    const updated: TenderProject = {
      ...project,
      bidders: project.bidders.map(b => {
        if (b.id !== bidderId) return b;
        const { clarifications: _old, ...rest } = b;
        void _old;
        return next.length ? { ...rest, clarifications: next } : rest;
      }),
      updatedAt: new Date().toISOString()
    };
    saveProject(addAuditLog(updated, 'طلبات التوضيح', `عطاء (${bidder.name}): ${changes.join('؛ ')}`, { bidderId, oldValue: prev, newValue: next }));
    return null;
  };
  return { handleSaveClarifications };
}
