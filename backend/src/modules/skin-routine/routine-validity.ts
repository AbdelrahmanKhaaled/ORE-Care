import type { SkinProfileContext } from '../skin-profile/skin-profile-context.service.js';
import { blockReasons, exclusionReasons, isConfirmed, type BlockReason, type Candidate, type ExclusionReason, type PairRules } from './routine-engine.js';
import type { Period } from './routine-template.js';

/** Whether a saved routine still holds. Compared with the data of this moment; nothing in the routine is changed. */
export type RoutineState =
  /** Every check passes and nothing it was based on has changed. */
  | 'CURRENT'
  /** Every product still passes, but a new routine could look different. */
  | 'OUTDATED'
  /** At least one check no longer passes: it must not be followed, bought or reminded of. */
  | 'NEEDS_REVIEW';

export type StepReviewReason = 'NO_LONGER_OFFERED' | 'PRODUCT_INFORMATION_CHANGED' | 'NO_LONGER_MATCHES_PROFILE' | 'COMBINATION_NOT_CONFIRMED';
export type ReviewReason = StepReviewReason | 'PROFILE_CHANGED' | 'TEMPLATE_CHANGED';

/** Stock is a commercial fact, not a safety one, so it never puts a routine under review. */
const REVIEW: Record<Exclude<ExclusionReason, 'OUT_OF_STOCK'>, StepReviewReason> = {
  PRODUCT_UNAVAILABLE: 'NO_LONGER_OFFERED',
  PRODUCT_NOT_FOR_ROUTINES: 'PRODUCT_INFORMATION_CHANGED',
  PRODUCT_DATA_INCOMPLETE: 'PRODUCT_INFORMATION_CHANGED',
  PRODUCT_NOT_APPROVED: 'PRODUCT_INFORMATION_CHANGED',
  PRODUCT_APPROVAL_OUTDATED: 'PRODUCT_INFORMATION_CHANGED',
  CONTAINS_DECLARED_ALLERGEN: 'NO_LONGER_MATCHES_PROFILE',
  SKIN_TYPE_NOT_SUITABLE: 'NO_LONGER_MATCHES_PROFILE',
  NOT_FOR_SENSITIVE_SKIN: 'NO_LONGER_MATCHES_PROFILE',
  GENERAL_CARE_NOT_CONFIRMED: 'NO_LONGER_MATCHES_PROFILE',
};

export interface SavedStep {
  id: string;
  period: Period;
  productId: string | null;
  safetyVersion: number | null;
}

export interface SavedRoutine {
  profileVersion: number | null;
  templateVersion: number | null;
  carePath: string | null;
  steps: readonly SavedStep[];
}

export interface Assessment {
  state: RoutineState;
  reasons: Array<BlockReason | ReviewReason>;
  steps: Map<string, StepReviewReason[]>;
}

export function assessRoutine(
  routine: SavedRoutine,
  now: {
    context: SkinProfileContext | null;
    candidates: ReadonlyMap<string, Candidate>;
    pairs: PairRules;
    activeSkinTypeIds: readonly string[];
    templateVersion: number;
  },
): Assessment {
  const { context, candidates, pairs } = now;
  const blocked = blockReasons(context);
  if (!context || blocked.length > 0) return { state: 'NEEDS_REVIEW', reasons: blocked, steps: new Map() };

  const steps = new Map<string, StepReviewReason[]>();
  const flag = (step: SavedStep, reason: StepReviewReason) => {
    const reasons = steps.get(step.id) ?? [];
    if (!reasons.includes(reason)) steps.set(step.id, [...reasons, reason]);
  };
  const used = routine.steps.filter((step) => step.productId !== null);
  for (const step of used) {
    const candidate = candidates.get(step.productId!);
    if (!candidate) {
      flag(step, 'NO_LONGER_OFFERED');
      continue;
    }
    for (const reason of exclusionReasons(candidate, context, now.activeSkinTypeIds)) if (reason !== 'OUT_OF_STOCK') flag(step, REVIEW[reason]);
    // Approved again, but not what the customer was shown: the instructions or the ingredients may be different.
    if (candidate.intelligence.safetyVersion !== step.safetyVersion) flag(step, 'PRODUCT_INFORMATION_CHANGED');
  }
  for (const [i, a] of used.entries()) {
    for (const b of used.slice(i + 1)) {
      const first = candidates.get(a.productId!);
      const second = candidates.get(b.productId!);
      if (first && second && !isConfirmed(pairs.between(first, second, a.period === b.period).effect)) {
        flag(a, 'COMBINATION_NOT_CONFIRMED');
        flag(b, 'COMBINATION_NOT_CONFIRMED');
      }
    }
  }

  const changes: ReviewReason[] = [
    // Turning 18 changes the care path without a new set of answers.
    ...(routine.profileVersion !== context.profileVersion || routine.carePath !== context.carePath ? (['PROFILE_CHANGED'] as const) : []),
    ...(routine.templateVersion !== now.templateVersion ? (['TEMPLATE_CHANGED'] as const) : []),
  ];
  const flagged = [...new Set([...steps.values()].flat())];
  return { state: flagged.length > 0 ? 'NEEDS_REVIEW' : changes.length > 0 ? 'OUTDATED' : 'CURRENT', reasons: [...flagged, ...changes], steps };
}
