import type { AiMetricType } from '../../generated/prisma/enums.js';
import { provenanceOf } from '../skin-profile/questionnaire-answers.service.js';
import {
  answerStatuses,
  careNotices,
  carePathFor,
  declaredConcerns,
  declaredGoals,
  missingAnswers,
  toSnapshot,
  type AnswersRecord,
  type BilingualLabel,
} from '../skin-profile/skin-answers.js';
import type { AnalysisLabel } from './skin-analysis.types.js';

export const ASSESSMENT_PROVIDER = 'questionnaire';

/** Identifies the rules below in stored assessments. Change it when the same answers would be described differently. */
export const ASSESSMENT_RULES_VERSION = 'answers-v1';

/**
 * Restates what the customer told us. It is a pure function of the stored answers: no user, image, request or time goes
 * in, and nothing is measured, scored, inferred or detected. An answer of "not sure" stays unknown.
 */
export function assessAnswers(answers: AnswersRecord) {
  const statuses = answerStatuses(answers);
  const missing = missingAnswers(statuses);
  const skinType = answers.skinType;
  const concerns = declaredConcerns(answers);
  const goals = declaredGoals(answers);
  const snapshot = toSnapshot(answers);

  return {
    skinType: skinType && legacyLabel(skinType),
    concerns: concerns.map(legacyLabel),
    /** Kept for older clients; this assessment has no confidence and no scores. */
    confidenceScore: null,
    metrics: [] as Array<{ metric: AiMetricType; score: number }>,
    headlineGoal: goals[0]?.name ?? null,
    summary: summarise(skinType, concerns),
    recommendations: [] as [],
    assessment: {
      method: 'QUESTIONNAIRE' as const,
      provenance: provenanceOf(answers),
      questionnaireVersion: answers.questionnaireVersion,
      completion: { status: missing.length === 0 ? ('COMPLETE' as const) : ('INCOMPLETE' as const), missing },
      carePath: carePathFor(answers.ageRange),
      skinType: { status: statuses.skinType, value: skinType && bilingual(skinType) },
      sensitivity: { status: statuses.sensitivity, value: statuses.sensitivity === 'SELECTED' ? answers.sensitivity : null },
      concerns: { status: statuses.concerns, values: concerns.map(bilingual) },
      goals: { status: statuses.goals, values: goals.map(bilingual) },
      allergies: { status: statuses.allergies, ingredients: answers.allergies.map((a) => a.ingredient), hasUnlisted: answers.hasUnlistedAllergy },
      preferences: {
        currentRoutine: answers.currentRoutine,
        routineComplexity: answers.routineComplexity,
        textures: snapshot.texturePreferences,
        fragrance: answers.fragrancePreference,
        productPreference: answers.productPreference,
      },
      notices: careNotices(statuses, answers, answers.ageRange),
    },
  };
}

export type AssessmentResult = ReturnType<typeof assessAnswers>;

function summarise(skinType: BilingualLabel | null, concerns: BilingualLabel[]): string {
  const type = skinType ? skinType.name.toLowerCase() : 'skin type not known';
  const about = concerns.length > 0 ? ` with concerns about ${concerns.map((c) => c.name.toLowerCase()).join(', ')}` : '';
  return `Based on your answers: ${type}${about}.`;
}

const legacyLabel = ({ id, code, name }: BilingualLabel): AnalysisLabel => ({ id, code, name });
const bilingual = ({ id, code, name, nameEn, nameAr }: BilingualLabel) => ({ id, code, nameEn: nameEn ?? name, nameAr: nameAr ?? nameEn ?? name });
