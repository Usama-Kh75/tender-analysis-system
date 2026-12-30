// المدير المفوض في أكثر من عطاء على المناقصة الواحدة (المادة 10/أولاً/ي): تنبيه عرض فقط، لا يستبعد النظام شيئاً.
import type { TenderProject } from '../types/tender';
import { personKey } from './nameKey';

export interface DuplicateManagerGroup { manager: string; bidders: { id: string; name: string; excluded: boolean }[] }

/** مجموعات من مجهزَين فأكثر؛ تسقط المجموعة حين يصير كل من فيها مستبعداً (وإلا بقيت، لأن النص يستبعدها جميعاً) */
export function duplicateManagers(project: TenderProject): DuplicateManagerGroup[] {
  const groups = new Map<string, TenderProject['bidders']>();
  for (const b of project.bidders) {
    const key = personKey(b.authorizedManager);
    if (key) groups.set(key, [...(groups.get(key) ?? []), b]);
  }
  return [...groups.values()]
    .filter(g => g.length > 1 && g.some(b => b.status !== 'disqualified'))
    .map(g => ({ manager: g[0].authorizedManager!.trim(), bidders: g.map(b => ({ id: b.id, name: b.name, excluded: b.status === 'disqualified' })) }));
}

/** أسماء المجهزين الآخرين المسجَّل فيهم المدير المفوض المكتوب */
export function managerElsewhere(project: TenderProject, bidderId: string, manager: string): string[] {
  const key = personKey(manager);
  return key ? project.bidders.filter(b => b.id !== bidderId && personKey(b.authorizedManager) === key).map(b => b.name) : [];
}
