import type { Dispatch, SetStateAction } from 'react';
import { BackupMarks, readBackupMarks } from '../utils/backupStatus';
import {
  saveAllProjects,
  setActiveProjectId,
  addAuditLog,
  createNewTenderProject, operatorName,
  downloadProjectBackup,
  parseProjectBackupFile,
  downloadAllProjectsBackup,
  parseAllProjectsBackupFile,
  resetAllData
} from '../utils/storageService';
import { formatOrderNumber } from '../utils/orderNumber';
import { CONTRACT_TYPES } from '../utils/contractTypes';
import { BUDGET_TYPES } from '../utils/budgetTypes';
import { saveCommitteeName } from '../utils/committeeName';
import { normalizeStatusOrders, saveStatusOrders } from '../utils/statusOrders';
import { inheritedCommittee } from '../utils/committeeRecords';
import { withDefaultReadvertise } from './statusHandlers';
import { TenderProject, ContractType, BudgetType, StatusOrder } from '../types/tender';

interface ProjectHandlersArgs {
  projects: TenderProject[];
  setProjects: Dispatch<SetStateAction<TenderProject[]>>;
  statusOrders: StatusOrder[];
  setStatusOrders: Dispatch<SetStateAction<StatusOrder[]>>;
  committeeName: string | null;
  setCommitteeName: (name: string | null) => void;
  setActiveId: (id: string) => void;
  recordBackup: (marks: BackupMarks) => void;
  // قد يكون undefined قبل الرجوع المبكر (شاشة البداية)
  currentProject: TenderProject | undefined;
  closeSettings: () => void;
  closeProjects: () => void;
  /** استعادة نسخة شاملة أو إعادة ضبط: لا يُتراجع إلى ما قبلها */
  clearUndo?: () => void;
}

// معالجات مستوى المناقصات: لا تعتمد على مجهز نشط، فتُستدعى قبل الرجوعين المبكرين في App
export function createProjectHandlers({
  projects, setProjects, statusOrders, setStatusOrders, committeeName, setCommitteeName, setActiveId, recordBackup, currentProject, closeSettings, closeProjects, clearUndo
}: ProjectHandlersArgs) {
  // النسخة الشاملة تستبدل كل العلامات، فتسقط علامات المناقصات المحذوفة
  const handleBackupAll = async () => {
    const at = await downloadAllProjectsBackup(projects, statusOrders, committeeName);
    if (at) recordBackup(Object.fromEntries([...projects, ...statusOrders].map(p => [p.id, at])));
  };
  // قراءة العلامات من جديد بعد await مقصودة، لتفادي القيمة القديمة في الإغلاق (closure)
  const handleBackupProject = async () => {
    const at = await downloadProjectBackup(currentProject!);
    if (at) recordBackup({ ...readBackupMarks(), [currentProject!.id]: at });
  };

  // Create New Project
  // مناقصة جديدة فارغة تماماً (createNewTenderProject) بشركة لكل اسم مُدخل وجدول مصفّر
  const handleCreateProject = ({ title, referenceNumber, announcementNo, receivedAt, closingDate, contractType, budgetType, bidderNames, receivedBidsCount, beneficiaryEntity }: { title: string; referenceNumber: string; announcementNo?: number; receivedAt?: string; closingDate?: string; contractType: ContractType; budgetType: BudgetType; bidderNames: string[]; receivedBidsCount?: number; beneficiaryEntity?: string }) => {
    const refNo = formatOrderNumber(referenceNumber) || `TND-${Date.now().toString().slice(-4)}`;
    const blank = createNewTenderProject({ title, referenceNumber: refNo, announcementNo, receivedAt, closingDate, contractType, budgetType, bidderNames, receivedBidsCount, beneficiaryEntity });

    // مناقصة تُنشأ بلا تحليل (عدد مستلم صفر، أو عطاء واحد في الإعلان الأول): موقفها الافتراضي «إعادة إعلان»
    const newProj: TenderProject = withDefaultReadvertise({
      ...blank,
      ...inheritedCommittee(projects),
      auditLogs: [{
        id: `log-${Date.now()}`,
        timestamp: new Date().toISOString(),
        userName: operatorName(),
        action: 'إنشاء مناقصة جديدة',
        details: `تم إنشاء المناقصة (${title}) بنجاح — نوع العقد: ${CONTRACT_TYPES[contractType].label} — نوع الموازنة: ${BUDGET_TYPES[budgetType].label}`
          + ` — الشركات: ${blank.bidders.map(b => b.name).join('، ')}`
      }]
    }, false);

    setProjects(prev => [newProj, ...prev]);
    setActiveId(newProj.id);
    setActiveProjectId(newProj.id);
  };

  // Import Project Backup (JSON)
  const handleImportBackup = async (file: File) => {
    try {
      const imported = await parseProjectBackupFile(file);

      // تفادي تعارض المعرّف مع مشروع موجود مسبقاً بإعطائه معرفاً جديداً
      const idConflict = projects.some(p => p.id === imported.id);
      const restoredProject: TenderProject = {
        ...imported,
        id: idConflict ? `project-${Date.now()}` : imported.id,
        updatedAt: new Date().toISOString()
      };

      const withLog = addAuditLog(
        restoredProject,
        'استعادة من نسخة احتياطية',
        `تم استيراد هذا المشروع من ملف نسخة احتياطية (${file.name})`
      );

      setProjects(prev => {
        const withoutOld = prev.filter(p => p.id !== withLog.id);
        return [withLog, ...withoutOld];
      });
      setActiveId(withLog.id);
      setActiveProjectId(withLog.id);
      alert(`تم استيراد المشروع (${withLog.title}) بنجاح من النسخة الاحتياطية.`);
    } catch (err: any) {
      alert(`فشل استيراد النسخة الاحتياطية: ${err.message}`);
    }
  };

  // حذف مناقصة (أي مناقصة، بما فيها الأخيرة: يبقى النظام بلا مناقصات وتظهر شاشة البداية)
  const handleDeleteProject = (projectId: string) => {
    const target = projects.find(p => p.id === projectId);
    if (!target) return;

    if (!window.confirm(`⚠️ سيتم حذف مناقصة/طلبية (${target.title}) نهائياً بكل بياناتها (المجهزين والأسعار وسجل التدقيق).

يُنصح بتنزيل نسخة احتياطية منها أولاً إن كانت مهمة. هل أنت متأكد؟`)) {
      return;
    }

    const remaining = projects.filter(p => p.id !== projectId);
    setProjects(remaining);
    if (projectId === currentProject?.id) {
      const nextId = remaining[0]?.id ?? '';
      setActiveId(nextId);
      setActiveProjectId(nextId);
    }
    closeSettings();
    if (remaining.length === 0) closeProjects();
  };

  // Full Factory Reset — Wipe All Local Data, Start With No Tenders
  const handleFactoryReset = () => {
    if (!window.confirm('⚠️ تحذير أخير: سيتم مسح جميع المناقصات والطلبيات وبياناتها المحفوظة محلياً في هذا المتصفح نهائياً بلا رجعة، والبدء بنظام فارغ تماماً. هل تريد المتابعة؟\n\nيُنصح بتنزيل نسخة احتياطية أولاً إن كانت البيانات الحالية مهمة.')) {
      return;
    }

    resetAllData();
    clearUndo?.();
    setProjects([]);
    setStatusOrders([]);
    setCommitteeName(null);
    setActiveId('');
    closeSettings();
  };

  // فتح مناقصة أو أحد عروضها من نافذة «المناقصات». اختيار المجهز لا يغيّر updatedAt، كقائمة المجهزين
  const handleOpenFromBrowser = (projectId: string, bidderId?: string) => {
    if (bidderId) {
      setProjects(prev => prev.map(p => p.id === projectId ? { ...p, activeBidderId: bidderId } : p));
    }
    setActiveId(projectId);
    setActiveProjectId(projectId);
    closeProjects();
  };

  // Import All Projects Backup (JSON) — يستبدل كل المناقصات الحالية بالنسخة الشاملة المستوردة
  const handleImportAllBackup = async (file: File) => {
    try {
      const { projects: imported, statusOrders: rawOrders, committeeName: importedName } = await parseAllProjectsBackupFile(file);
      // نسخة بلا اسم تترك اسم اللجنة الحالي؛ وهو لا يُذكر في التأكيد إلا إن اختلف
      const nameChanges = importedName !== undefined && importedName !== committeeName;
      // نسخة قديمة بلا حقل الطلبيات تترك ما في المتصفح منها كما هو
      const orders = rawOrders ? normalizeStatusOrders(rawOrders) : undefined;

      // الجزء الذي لا عدد فيه على الجانبين لا يُذكر (نسخة طلبيات فقط على شاشة البداية)
      const replaced = [
        projects.length || imported.length ? `المناقصات الحالية (${projects.length}) بمناقصات النسخة (${imported.length})` : '',
        orders ? `طلبيات الكشف بلا تحليل الحالية (${statusOrders.length}) بطلبيات النسخة (${orders.length})` : '',
        nameChanges ? `واسم اللجنة (${committeeName ?? 'غير مُدخل'}) باسم النسخة (${importedName})` : ''
      ].filter(Boolean).join(' و');
      const restored = [imported.length ? `(${imported.length}) مناقصة` : '', orders?.length ? `(${orders.length}) طلبية بلا تحليل` : '']
        .filter(Boolean).join(' و') || 'النسخة';
      if (!window.confirm(`⚠️ سيتم استبدال ${replaced} من النسخة الاحتياطية الشاملة المستوردة. هل أنت متأكد؟`)) {
        return;
      }

      clearUndo?.();
      saveAllProjects(imported);
      setProjects(imported);
      if (orders) {
        saveStatusOrders(orders);
        setStatusOrders(orders);
      }
      if (importedName !== undefined) {
        saveCommitteeName(importedName);
        setCommitteeName(importedName);
      }
      // المستعاد محفوظ في الملف الذي استُعيد منه
      const at = new Date().toISOString();
      recordBackup(Object.fromEntries([...imported, ...(orders ?? [])].map(p => [p.id, at])));
      // نسخة طلبيات فقط: لا مناقصة تُفتح
      const firstId = imported[0]?.id ?? '';
      setActiveId(firstId);
      setActiveProjectId(firstId);
      alert(`تم استيراد ${restored} بنجاح من النسخة الاحتياطية الشاملة.`);
      closeSettings();
    } catch (err: any) {
      alert(`فشل استيراد النسخة الاحتياطية الشاملة: ${err.message}`);
    }
  };

  // اختيار مناقصة من شريط التنقل
  const selectProject = (id: string) => {
    setActiveId(id);
    setActiveProjectId(id);
  };

  return {
    handleBackupAll, handleBackupProject, handleCreateProject, handleImportBackup, handleDeleteProject,
    handleFactoryReset, handleOpenFromBrowser, handleImportAllBackup, selectProject
  };
}
