import type { Bidder, TenderProject } from '../types/tender';
import { buildRecommendation, equalPriceBids, hasBidAmounts } from './recommendation';
import { preferenceReference } from './contractTypes';
import { isCommitteeCorrected } from './bidderAuditEngine';
import { unresolvedEmptyBidders } from './exclusionReasons';
import { hasCompletePreferenceRecord, initiativeState, isInitiativeSettled, preferenceRecordOf } from './preferenceBasis';
import { openClarificationsOf } from './clarifications';
import type { LegalKey } from './legalTexts';
import { duplicateManagers, type DuplicateManagerGroup } from './duplicateManagers';
import { repeatedAwards, type RepeatedAward } from './repeatedAwards';
import { localDate } from './localDate';

// موانع الترسية عند «اختيار للترسية»: دالة نقية، عرض فقط، لا تغيّر حساباً ولا ترتيباً (docs/superpowers/specs/2026-11-19-award-blockers-design.md)

export interface PendingErrorsBlock {
  kind: 'pendingErrors';
  legalKey: LegalKey;
  /** العطاءات غير المستبعدة بقرار اللجنة التي فيها فقرات أخطاؤها لم تبتّ فيها اللجنة، بعدد كل منها */
  bidders: { id: string; name: string; count: number }[];
  firstBidderId: string;
}
export interface EmptyBiddersBlock { kind: 'emptyBidders'; bidders: Bidder[] }
export type Blocker = PendingErrorsBlock | EmptyBiddersBlock;

export interface PreferenceJustification {
  kind: 'preference';
  legalKey?: LegalKey;
  clause: string;
  /** met: لكل عطاء متقارب سجل مكتمل، فلا يُعرض في النافذة */
  met: boolean;
  bids: { id: string; name: string; complete: boolean }[];
}
export interface NotLowestJustification { kind: 'notLowest'; legalKey: LegalKey; lowest: Bidder }
export type Justification = PreferenceJustification | NotLowestJustification;

export interface ReadCheckWarning { kind: 'readCheck'; count: number }
/** طلب التوضيح جوازي (ثامناً) فالمفتوح منه تنبيه لا مانع */
export interface OpenClarificationsWarning { kind: 'openClarifications'; names: string[] }
/** ضوابط (5): «بأمكان» جهة التعاقد استكمال المبادرات عند التساوي، فعدم طلبها تنبيه لا مانع */
export interface InitiativesWarning { kind: 'initiativesNotRequested'; names: string[] }
/** المادة (10)/أولاً/ي: مدير مفوض في أكثر من عطاء؛ النظام لا يستبعد، فهو تنبيه لا مانع */
export interface DuplicateManagerWarning { kind: 'duplicateManager'; groups: DuplicateManagerGroup[] }
/** ضوابط رقم (5) أولاً/5: اختيرت الشركة في طلبيات أخرى محفوظة؛ تنبيه لا مانع */
export interface RepeatedAwardWarning { kind: 'repeatedAward'; name: string; result: RepeatedAward }
export type Warning = ReadCheckWarning | OpenClarificationsWarning | InitiativesWarning | DuplicateManagerWarning | RepeatedAwardWarning;

export interface AwardBlockers { blocks: Blocker[]; justify: Justification[]; warnings: Warning[] }

const pendingErrorRows = (b: Bidder): number =>
  b.items.filter(i => (i.hasMathError || i.hasTextDiscrepancy) && !i.unpriced && !isCommitteeCorrected(i)).length;

const readCheckRows = (b: Bidder): number =>
  b.items.filter(i => i.readCheck && !i.unpriced && !isCommitteeCorrected(i)).length;

export function awardBlockers(project: TenderProject, bidderId: string, projects: TenderProject[] = []): AwardBlockers {
  const rec = buildRecommendation(project);
  const blocks: Blocker[] = [];
  const justify: Justification[] = [];
  const warnings: Warning[] = [];

  // خامساً/ب/6: التصحيح لجميع العطاءات لتحديد التسلسل، فالمانع في أي عطاء لا في المختار وحده. ويشمل المتجاوز حد
  // الانحراف: قد يكون الخطأ نفسه ما أخرجه، فيصير بعد تصحيحه هو الأوطأ. المستبعد بقرار اللجنة وحده لا يُرتَّب (كما في tenderPath)
  const ranked = [...rec.eligible, ...project.bidders.filter(b => hasBidAmounts(b) && b.status !== 'disqualified' && !rec.eligible.includes(b))];
  const withErrors = ranked.map(b => ({ id: b.id, name: b.name, count: pendingErrorRows(b) })).filter(e => e.count > 0);
  if (withErrors.length > 0) {
    blocks.push({ kind: 'pendingErrors', legalKey: 'ann4_5_b6', bidders: withErrors, firstBidderId: withErrors[0].id });
  }

  const empty = unresolvedEmptyBidders(project);
  if (empty.length > 0) blocks.push({ kind: 'emptyBidders', bidders: empty });

  const chosenInClose = rec.closeBids.length > 1 && rec.closeBids.some(b => b.id === bidderId);
  if (chosenInClose) {
    const pref = preferenceReference(project.contractType);
    const bids = rec.closeBids.map(b => ({ id: b.id, name: b.name, complete: hasCompletePreferenceRecord(project, b.id) }));
    justify.push({ kind: 'preference', legalKey: pref.legalKey, clause: pref.clause, met: bids.every(b => b.complete), bids });
  }

  const lowest = rec.eligible[0];
  if (lowest && rec.eligible.some(b => b.id === bidderId) && lowest.id !== bidderId && !chosenInClose) {
    justify.push({ kind: 'notLowest', legalKey: 'art10_1_h', lowest });
  }

  const readCheck = ranked.reduce((n, b) => n + readCheckRows(b), 0);
  if (readCheck > 0) warnings.push({ kind: 'readCheck', count: readCheck });

  const unclear = ranked.filter(b => openClarificationsOf(b).length > 0).map(b => b.name);
  if (unclear.length > 0) warnings.push({ kind: 'openClarifications', names: unclear });

  const notRequested = equalPriceBids(rec.closeBids)
    .filter(b => !isInitiativeSettled(initiativeState(preferenceRecordOf(project, b.id))))
    .map(b => b.name);
  if (notRequested.length > 0) warnings.push({ kind: 'initiativesNotRequested', names: notRequested });

  const managers = duplicateManagers(project);
  if (managers.length > 0) warnings.push({ kind: 'duplicateManager', groups: managers });

  const repeated = repeatedAwards(project, bidderId, projects, localDate());
  if (repeated) warnings.push({ kind: 'repeatedAward', name: project.bidders.find(b => b.id === bidderId)!.name, result: repeated });

  return { blocks, justify, warnings };
}

/** هل يعرض الاختيار نافذة (مانع أو مبرر غير مستوفى أو تنبيه)؟ */
export const needsAwardDialog = (a: AwardBlockers): boolean =>
  a.blocks.length > 0 || a.justify.some(j => j.kind !== 'preference' || !j.met) || a.warnings.length > 0;
