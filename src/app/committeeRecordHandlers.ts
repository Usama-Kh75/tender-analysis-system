import { addAuditLog } from '../utils/storageService';
import { cleanDissentNote, candidatesCheckDateOf, awardJustificationOf } from '../utils/committeeRecords';
import { buildRecommendation } from '../utils/recommendation';
import { formatSheetDate } from '../utils/orderStatus';
import type { TenderProject } from '../types/tender';

/**
 * سجلات صغيرة للجنة (تسجيل فقط، لا تمس حساباً ولا ترتيباً ولا اختياراً):
 * تاريخ إيعاز التحقق من المرشحين الثلاثة الأوائل، وأوجه الخلاف في الرأي، ومبرر اختيار غير الأوطأ. كلها تعيد رسالة خطأ عربية أو null.
 */
export function createCommitteeRecordHandlers(project: TenderProject, saveProject: (p: TenderProject) => void) {
  /** date فارغ = مسح التاريخ؛ بلا تغيير لا يُكتب شيء */
  const handleSaveCandidatesCheck = (date: string): string | null => {
    const value = date.trim();
    if (value && formatSheetDate(value) === '') return 'اكتب تاريخاً صحيحاً';
    const old = candidatesCheckDateOf(project);
    if ((value || undefined) === old) return null;
    const { candidatesCheckDate: _drop, ...rest } = project;
    void _drop;
    const next: TenderProject = { ...rest, ...(value ? { candidatesCheckDate: value } : {}), updatedAt: new Date().toISOString() };
    saveProject(addAuditLog(
      next,
      'تسجيل إيعاز التحقق من المرشحين',
      value ? `تاريخ الإيعاز: ${formatSheetDate(value)}` : 'مُسح تاريخ الإيعاز',
      { oldValue: old ?? null, newValue: value || null }
    ));
    return null;
  };

  /** نص فارغ بعد القص = مسح الحقل */
  const handleSaveDissent = (text: string): string | null => {
    const value = cleanDissentNote(text);
    const old = cleanDissentNote(project.dissentNote);
    if (value === old) return null;
    const { dissentNote: _drop, ...rest } = project;
    void _drop;
    const next: TenderProject = { ...rest, ...(value ? { dissentNote: value } : {}), updatedAt: new Date().toISOString() };
    saveProject(addAuditLog(
      next,
      'تسجيل أوجه الخلاف',
      value ? 'سُجّلت أوجه الخلاف في الرأي بين أعضاء اللجنة' : 'مُسحت أوجه الخلاف',
      { oldValue: old ?? null, newValue: value ?? null }
    ));
    return null;
  };

  /** مسوغات اختيار غير الأوطأ (المادة (10)/أولاً/هـ)؛ نص فارغ بعد القص = مسح */
  const handleSaveAwardJustification = (text: string): string | null => {
    const rec = buildRecommendation(project);
    if (!rec.chosenNotLowest || !rec.primary) return 'لا يُسجَّل المبرر إلا حين تختار اللجنة عطاءً غير الأوطأ';
    const value = cleanDissentNote(text);
    const old = awardJustificationOf(project, rec);
    if (value === old) return null;
    const { awardJustification: _drop, ...rest } = project;
    void _drop;
    const next: TenderProject = {
      ...rest, ...(value ? { awardJustification: { bidderId: rec.primary.id, text: value } } : {}), updatedAt: new Date().toISOString()
    };
    saveProject(addAuditLog(
      next,
      'تسجيل مبرر اختيار غير الأوطأ',
      value ? `مبرر اختيار (${rec.primary.name}): ${value}` : `مُسح مبرر اختيار (${rec.primary.name})`,
      { bidderId: rec.primary.id, oldValue: old ?? null, newValue: value ?? null }
    ));
    return null;
  };

  return { handleSaveCandidatesCheck, handleSaveDissent, handleSaveAwardJustification };
}
