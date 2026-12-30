// «مسار التحليل» في نافذة الموقف (StatusWindow): ما أُنجز وما بقي ومن ينفّذه، مشتق من حالة المناقصة وسجل تدقيقها.
// لا يُخزَّن ولا يُضاف له حقل، ولا يغيّر statusLog (الموقف الإجرائي يبقى يدوياً تحته). عرض فقط.
import { reviewCommitteeName } from './orderStatus';
import type { AuditLogEntry, TenderProject } from '../types/tender';
import { localDate } from './localDate';
import { liveLogs } from './bidderAuditEngine';
import { allExcludedBeforeAnalysis, excludedAllText, unregisteredNote, tenderPath, noBidsReportDone, reportLeftCommittee, stageStates } from './tenderPath';
import { singleBidFirstAnnouncement, withoutAnalysis } from './tenderDetails';

export type PathState = 'done' | 'current' | 'pending';
export type PathActor = 'النظام' | 'اللجنة' | 'لجنة المصادقة';
export interface PathStep {
  text: string;
  state: PathState;
  actor: PathActor;
  /** YYYY-MM-DD إن عُرف من receivedAt أو سجل التدقيق */
  date?: string;
}
export interface PathStage { title: string; steps: PathStep[] }

const logDate = (logs: AuditLogEntry[], match: RegExp): string | undefined => {
  for (let i = logs.length - 1; i >= 0; i--) {
    if (!match.test(logs[i].action)) continue;
    const d = new Date(logs[i].timestamp);
    return Number.isNaN(d.getTime()) ? undefined : localDate(d);
  }
  return undefined;
};

/** أُرسل المحضر: الطلبية خارج اللجنة، أو عادت من لجنة المصادقة على الإحالة (فقد وصلها) */
const sentToReview = (p: TenderProject): boolean => reportLeftCommittee(p) || p.statusLog?.at(-1)?.stage === 'returnedFromReview';

/** مناقصة لم ترد عطاءات: لا كلفة ولا إدخال ولا تدقيق، فخطواتها الاستلام والتوصية والمحضر وحدها */
function noBidsPath(p: TenderProject): PathStage[] {
  const single = singleBidFirstAnnouncement(p);
  const drafts: { text: string; ok: boolean; actor: PathActor; date?: string }[] = [
    { text: single ? 'استلام الطلبية: ورد عطاء واحد (1) في الإعلان الأول، لم يُكشف سعره' : 'استلام الطلبية: لم ترد عطاءات (0)', ok: true, actor: 'اللجنة', date: p.receivedAt },
    { text: `التوصية بإعادة الإعلان ${single ? 'لورود عطاء واحد في الإعلان الأول' : 'لعدم ورود عطاءات'} (المادة 20/ثانياً)`, ok: true, actor: 'النظام' },
    { text: 'معاينة المحضر وطباعته', ok: noBidsReportDone(p) || sentToReview(p), actor: 'اللجنة' },
    { text: `قرار ${reviewCommitteeName()}`, ok: stageStates(p).report === 'done', actor: 'لجنة المصادقة' }
  ];
  let currentTaken = false;
  return [{
    title: 'الاستلام والتوصية',
    steps: drafts.map(d => {
      const state: PathState = d.ok ? 'done' : currentTaken ? 'pending' : 'current';
      if (!d.ok) currentTaken = true;
      return { text: d.text, state, actor: d.actor, ...(d.date ? { date: d.date } : {}) };
    })
  }];
}

export function analysisPath(p: TenderProject): PathStage[] {
  if (withoutAnalysis(p)) return noBidsPath(p);
  const path = tenderPath(p);
  const logs = liveLogs(p.auditLogs ?? []);
  const { entered, registered, expected } = path.bids;
  const hasBids = entered > 0;
  const excludedAll = allExcludedBeforeAnalysis(path.bids);
  // بعد اختيار الترسية لا يمنع مجهز بلا مبالغ اكتمال الإدخال، لأن اللجنة قررت دونه
  const allEntered = excludedAll || (registered > 0 && (entered === registered || path.award !== null));

  type Draft = { text: string; ok: boolean; actor: PathActor; date?: string };
  const stages: { title: string; drafts: Draft[] }[] = [
    {
      title: 'الاستلام والإدخال',
      drafts: [
        { text: 'استلام العطاءات', ok: !!p.receivedAt || hasBids || excludedAll, actor: 'اللجنة', date: p.receivedAt },
        { text: 'إدخال الكلفة التخمينية', ok: path.hasEstimate, actor: 'اللجنة' },
        { text: excludedAll ? excludedAllText(path.bids) + unregisteredNote(path.bids) : `إدخال العطاءات (${entered} من ${expected})`, ok: allEntered, actor: 'اللجنة' }
      ]
    },
    {
      title: 'التدقيق الحسابي',
      drafts: [
        { text: 'الفحص الحسابي الآلي للفقرات', ok: hasBids, actor: 'النظام' },
        {
          text: path.audit.pending > 0
            ? `قرارات اللجنة على الفقرات التي فيها أخطاء (${path.audit.pending} متبقية)`
            : 'قرارات اللجنة على الفقرات التي فيها أخطاء',
          ok: hasBids && path.audit.pending === 0,
          actor: 'اللجنة',
          date: hasBids && path.audit.pending === 0 ? logDate(logs, /اعتماد|تصحيح خطأ الضرب|تصحيح قراءة/) : undefined
        }
      ]
    },
    {
      title: 'الدراسة والتوصية',
      drafts: [
        { text: 'ترتيب العطاءات', ok: hasBids && path.hasEstimate && path.audit.pending === 0, actor: 'النظام' },
        {
          text: path.award ? `اختيار الإحالة (${path.award.name})` : path.noWinner ?? 'اختيار الإحالة',
          ok: !!path.award || !!path.noWinner,
          actor: path.noWinner ? 'النظام' : 'اللجنة',
          date: path.award ? logDate(logs, /تحديث حالة العطاء/) : undefined
        },
        { text: 'معاينة المحضر وطباعته', ok: (!!path.award || !!path.noWinner) && (sentToReview(p) || stageStates(p).report === 'done'), actor: 'اللجنة' },
        { text: `قرار ${reviewCommitteeName()}`, ok: stageStates(p).report === 'done', actor: 'لجنة المصادقة' }
      ]
    }
  ];

  // كل العطاءات مستبعدة قبل التحليل: لا فحص ولا قرارات ولا ترتيب، فتُحذف خطواتها لا تُعلَّم منجزة
  if (excludedAll) {
    stages[1].drafts = [];
    stages[2].drafts = stages[2].drafts.slice(1);
  }

  // أول خطوة غير منجزة في المسار كله هي الحالية، وما بعدها ينتظر
  let currentTaken = false;
  return stages.filter(stage => stage.drafts.length > 0).map(stage => ({
    title: stage.title,
    steps: stage.drafts.map(d => {
      const state: PathState = d.ok ? 'done' : currentTaken ? 'pending' : 'current';
      if (!d.ok) currentTaken = true;
      return { text: d.text, state, actor: d.actor, ...(d.date ? { date: d.date } : {}) };
    })
  }));
}
