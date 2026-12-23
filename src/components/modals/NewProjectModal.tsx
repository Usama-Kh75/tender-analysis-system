import React, { useRef, useState } from 'react';
import { X, FolderPlus } from 'lucide-react';
import type { ContractType, BudgetType } from '../../types/tender';
import { CONTRACT_TYPES, CONTRACT_TYPE_ORDER } from '../../utils/contractTypes';
import { BUDGET_TYPES, BUDGET_TYPE_ORDER } from '../../utils/budgetTypes';
import { ANNOUNCEMENT_ORDER, ANNOUNCEMENT_LIMIT_HINT, announcementLabel } from '../../utils/tenderDetails';
import { localDate } from '../../utils/localDate';
import { toLatinDigits } from '../../utils/calculations';
import { useDialogFocus } from '../../app/useDialogFocus';

interface NewProjectModalProps {
  isOpen: boolean;
  onClose: () => void;
  onCreate: (data: { title: string; referenceNumber: string; announcementNo: number; receivedAt: string; closingDate?: string; contractType: ContractType; budgetType: BudgetType; bidderNames: string[]; receivedBidsCount?: number; beneficiaryEntity?: string }) => void;
}

// نوع العقد يُختار قبل إدخال أي بيانات، لأن التوصية (معايير المفاضلة) تتبعه
export const NewProjectModal: React.FC<NewProjectModalProps> = ({ isOpen, onClose, onCreate }) => {
  const [title, setTitle] = useState('');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [announcementNo, setAnnouncementNo] = useState(1);
  const [receivedAt, setReceivedAt] = useState(localDate());
  const [closingDate, setClosingDate] = useState('');
  const [beneficiaryEntity, setBeneficiaryEntity] = useState('');
  const [contractType, setContractType] = useState<ContractType | null>(null);
  const [budgetType, setBudgetType] = useState<BudgetType | null>(null);
  const [bidderNamesText, setBidderNamesText] = useState('');
  // عدد العطاءات المستلمة: يتبع عدد الأسماء المكتوبة ما لم يكتب المستخدم فيه بنفسه (null = لم يلمسه)
  const [receivedTyped, setReceivedTyped] = useState<string | null>(null);

  const dialogRef = useRef<HTMLDivElement>(null);
  useDialogFocus(dialogRef, { active: isOpen });
  if (!isOpen) return null;

  const namesCount = bidderNamesText.split(/\r?\n/).filter(n => n.trim()).length;
  const receivedShown = receivedTyped ?? (namesCount > 0 ? String(namesCount) : '');
  const receivedText = toLatinDigits(receivedShown.trim());
  const received = receivedText === '' ? undefined : Number(receivedText);
  // القاعدة نفسها في إعدادات المناقصة: لا يقل عن المحلَّلة، وهنا المحلَّلة هي الشركات المسجَّلة
  const receivedError = received === undefined ? null
    : !Number.isInteger(received) || received < 0 ? 'أدخل عدداً صحيحاً (0 = لم ترد عطاءات)، أو اتركه فارغاً.'
    : received < namesCount ? `لا يقل عن عدد الشركات المكتوبة أسماؤها (${namesCount}).`
    : null;

  // يُذكر بجانب الزر المعطَّل: الحقول المطلوبة قد تكون خارج ما يظهر من النافذة
  const missing = [
    !contractType && 'نوع العقد',
    !budgetType && 'نوع الموازنة',
    !title.trim() && 'عنوان المناقصة',
    !!receivedError && 'تصحيح عدد العطاءات المستلمة'
  ].filter(Boolean).join('، ');

  const close = () => {
    setTitle('');
    setReferenceNumber('');
    setAnnouncementNo(1);
    setReceivedAt(localDate());
    setClosingDate('');
    setBeneficiaryEntity('');
    setContractType(null);
    setBudgetType(null);
    setBidderNamesText('');
    setReceivedTyped(null);
    onClose();
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !contractType || !budgetType || receivedError) return;
    onCreate({ title: title.trim(), referenceNumber: referenceNumber.trim(), announcementNo, receivedAt, closingDate: closingDate || undefined, contractType, budgetType, bidderNames: bidderNamesText.split(/\r?\n/), receivedBidsCount: received, beneficiaryEntity: beneficiaryEntity.trim() || undefined });
    close();
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="new-project-title-heading" className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">

        <div className="p-4 bg-slate-900 text-white flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 bg-amber-500/20 text-amber-400 rounded-lg">
              <FolderPlus className="w-5 h-5" />
            </div>
            <div>
              <h2 id="new-project-title-heading" className="text-base sm:text-lg font-bold">مناقصة / طلبية جديدة</h2>
              <p className="text-xs text-slate-400">يُحدد نوع العقد ونوع الموازنة أولاً لتُصاغ التوصية وفق ضوابطهما</p>
            </div>
          </div>
          <button onClick={close} aria-label="إغلاق" className="p-1.5 text-slate-400 hover:text-white rounded-lg cursor-pointer">
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="bg-slate-50 flex-1 min-h-0 flex flex-col">
          <div className="p-6 space-y-4 flex-1 min-h-0 overflow-y-auto">
          <fieldset>
            <legend className="block text-xs font-bold text-slate-700 mb-2">نوع العقد <span className="text-rose-600">*</span></legend>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {CONTRACT_TYPE_ORDER.map(type => (
                <label
                  key={type}
                  className={`cursor-pointer rounded-xl border-2 px-3 py-3 text-center text-sm font-black transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500 has-[:focus-visible]:ring-offset-2 ${
                    contractType === type
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="contractType"
                    value={type}
                    checked={contractType === type}
                    onChange={() => setContractType(type)}
                    className="sr-only"
                  />
                  {CONTRACT_TYPES[type].label}
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              عقود الخدمات الاستشارية غير مشمولة: تُقيَّم فنياً قبل فتح عروضها التجارية (ضوابط رقم 4 ثانياً/3).
            </p>
          </fieldset>

          <fieldset>
            <legend className="block text-xs font-bold text-slate-700 mb-2">نوع الموازنة <span className="text-rose-600">*</span></legend>
            <div className="grid grid-cols-2 gap-2">
              {BUDGET_TYPE_ORDER.map(type => (
                <label
                  key={type}
                  className={`cursor-pointer rounded-xl border-2 px-3 py-3 text-center text-sm font-black transition has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-indigo-500 has-[:focus-visible]:ring-offset-2 ${
                    budgetType === type
                      ? 'border-indigo-600 bg-indigo-50 text-indigo-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:border-indigo-400'
                  }`}
                >
                  <input
                    type="radio"
                    name="budgetType"
                    value={type}
                    checked={budgetType === type}
                    onChange={() => setBudgetType(type)}
                    className="sr-only"
                  />
                  {BUDGET_TYPES[type].label}
                </label>
              ))}
            </div>
            <p className="text-[11px] text-slate-500 mt-1.5">
              يحدد صلاحية قبول العطاء الذي يزيد على الكلفة التخمينية والموافقة المطلوبة له في التوصية (ضوابط رقم 2 رابعاً).
            </p>
          </fieldset>

          <div>
            <label htmlFor="new-project-title" className="block text-xs font-bold text-slate-700 mb-1">اسم / عنوان المناقصة <span className="text-rose-600">*</span></label>
            <input
              id="new-project-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              required
              autoFocus
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="new-project-ref" className="block text-xs font-bold text-slate-700 mb-1">رقم الطلبية أو المناقصة</label>
              <input
                id="new-project-ref"
                type="text"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="new-project-announcement" className="block text-xs font-bold text-slate-700 mb-1">الإعلان</label>
              <select
                id="new-project-announcement"
                aria-describedby="new-project-announcement-hint"
                value={announcementNo}
                onChange={(e) => setAnnouncementNo(Number(e.target.value))}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              >
                {ANNOUNCEMENT_ORDER.map(no => <option key={no} value={no}>{announcementLabel(no)}</option>)}
              </select>
              <p id="new-project-announcement-hint" className="text-[11px] mt-1 text-slate-500">{ANNOUNCEMENT_LIMIT_HINT}</p>
            </div>
            <div>
              <label htmlFor="new-project-received" className="block text-xs font-bold text-slate-700 mb-1">تاريخ الاستلام</label>
              <input
                id="new-project-received"
                type="date"
                value={receivedAt}
                onChange={(e) => setReceivedAt(e.target.value)}
                required
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="new-project-closing" className="block text-xs font-bold text-slate-700 mb-1">تاريخ غلق المناقصة (اختياري)</label>
              <input
                id="new-project-closing"
                type="date"
                value={closingDate}
                onChange={(e) => setClosingDate(e.target.value)}
                className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="new-project-beneficiary" className="block text-xs font-bold text-slate-700 mb-1">الجهة المستفيدة (اختياري)</label>
            <input
              id="new-project-beneficiary"
              type="text"
              value={beneficiaryEntity}
              onChange={(e) => setBeneficiaryEntity(e.target.value)}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="new-project-bidders" className="block text-xs font-bold text-slate-700 mb-1">أسماء الشركات المقدِّمة للعطاءات</label>
            <textarea
              id="new-project-bidders"
              aria-describedby="new-project-bidders-help"
              value={bidderNamesText}
              onChange={(e) => setBidderNamesText(e.target.value)}
              rows={4}
              placeholder={'اسم كل شركة في سطر، مثال:\nشركة الرافدين للمقاولات\nشركة دجلة للتجهيزات'}
              className="w-full bg-white border border-slate-300 rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none resize-y"
            />
            <p id="new-project-bidders-help" className="text-[11px] text-slate-500 mt-1">
              اختياري: تُنشأ لكل شركة صفحة جدول مصفّرة. ويمكن إضافة الشركات لاحقاً بزر «+ مجهز».
            </p>
          </div>

          <div>
            <label htmlFor="new-project-received-count" className="block text-xs font-bold text-slate-700 mb-1">عدد العطاءات المستلمة</label>
            <input
              id="new-project-received-count"
              type="text"
              inputMode="numeric"
              value={receivedShown}
              onChange={(e) => setReceivedTyped(e.target.value)}
              aria-invalid={receivedError ? true : undefined}
              aria-describedby="new-project-received-note"
              className={`w-32 bg-white border rounded-lg px-3 py-2 text-xs sm:text-sm focus:ring-2 focus:ring-blue-500 focus:outline-none ${receivedError ? 'border-rose-400' : 'border-slate-300'}`}
            />
            {receivedError ? (
              <p id="new-project-received-note" role="alert" className="text-[11px] mt-1 text-rose-700 font-bold">{receivedError}</p>
            ) : (
              <p id="new-project-received-note" className="text-[11px] mt-1 text-slate-500">
                اختياري: به يعرف النظام متى اكتمل إدخال العطاءات وينتقل بك إلى التحليل. يتبع عدد الأسماء ما لم تكتب فيه. العطاء الذي فيه نقص جوهري (كالتأمينات الأولية) يُحسب مستلماً ولا يُدخل للتحليل التجاري. 0 = لم ترد عطاءات: يوصي النظام بإعادة الإعلان (المادة 20/ثانياً).
              </p>
            )}
          </div>

          </div>

          <div className="px-6 py-3 border-t border-slate-200 flex flex-wrap items-center justify-end gap-2">
            <p role="status" className={`text-[11px] font-bold text-amber-800 ${missing ? 'grow basis-full sm:basis-0' : ''}`}>{missing && `ينقص: ${missing}`}</p>
            <button
              type="button"
              onClick={close}
              className="px-4 py-2 text-xs text-slate-600 hover:bg-slate-200 rounded-lg font-medium cursor-pointer"
            >
              إلغاء
            </button>
            <button
              type="submit"
              disabled={!!missing}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-black rounded-lg shadow-sm cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              إنشاء المناقصة
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
