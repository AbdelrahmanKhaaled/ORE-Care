import type { AgeRange } from '../../generated/prisma/enums.js';
import { STORE_CURRENCY } from '../../config/currency.js';
import { ADULT_ONLY_OPTION_CODES, QUESTION_KEYS, type QuestionKey } from '../skin-questionnaire/questionnaire.catalogue.js';
import { questionsOf, visibleQuestions, type Problem } from '../skin-questionnaire/questionnaire.rules.js';
import type { QuestionnaireConfig } from '../skin-questionnaire/questionnaire.types.js';
import type { SubmittedAnswers } from './questionnaire-answers.validation.js';
import type { AnswersSnapshot } from './skin-answers.js';

type AnswerKey = keyof SubmittedAnswers;

/** What it means for a question to have no answer. Only optional questions can be cleared. */
const CLEARED: Partial<Record<AnswerKey, Partial<AnswersSnapshot>>> = {
  goals: { beautyGoalIds: [] },
  currentRoutine: { currentRoutine: null },
  routineComplexity: { routineComplexity: null },
  textures: { texturePreferences: null },
  fragrance: { fragrancePreference: null },
  productPreference: { productPreference: null },
  budget: { routineBudget: null, budgetCurrency: null },
  morningTime: { morningTime: null },
  eveningTime: { eveningTime: null },
  timezone: { timezone: null },
};

const isAnswered: Partial<Record<QuestionKey, (s: AnswersSnapshot) => boolean>> = {
  ageRange: (s) => s.ageRange !== null,
  skinType: (s) => s.skinTypeId !== null || s.skinTypeUnknown,
  sensitivity: (s) => s.sensitivity !== null,
  concerns: (s) => s.concernIds.length > 0 || s.noSpecificConcerns,
  allergies: (s) => s.allergyStatus !== null,
};

export interface MergeContext {
  config: QuestionnaireConfig;
  /** Age band from the account's date of birth; it wins over an answer. */
  ageFromAccount: AgeRange | null;
  /** Codes of every concern and goal in the current and submitted answers. */
  optionCodes: ReadonlyMap<string, string>;
}

/**
 * Applies the submitted answers to the stored ones. Answers that were not submitted stay, with two exceptions that follow
 * from the customer's own new answers: a question that no longer applies is cleared, and options for adults are removed
 * for a customer under 18.
 */
export function mergeAnswers(
  current: AnswersSnapshot,
  submitted: SubmittedAnswers,
  { config, ageFromAccount, optionCodes }: MergeContext,
): { snapshot: AnswersSnapshot; problems: Problem[] } {
  const problems: Problem[] = [];
  const add = (key: string, message: string) => problems.push({ path: `answers.${key}`, message });

  let next: AnswersSnapshot = { ...current, ...toColumns(submitted) };
  if (ageFromAccount) next.ageRange = ageFromAccount;

  // Conditions depend only on questions that come earlier, so one pass over the merged answers is enough.
  const codes: Partial<Record<QuestionKey, string | null>> = { currentRoutine: next.currentRoutine, routineComplexity: next.routineComplexity };
  const visible = new Set(visibleQuestions(config, (key) => (codes[key] ? [codes[key]] : [])).map((q) => q.key));
  const questions = new Map(questionsOf(config).map((q) => [q.key, q]));

  for (const key of Object.keys(submitted) as AnswerKey[]) {
    const value = submitted[key];
    if (value === undefined || value === null) continue;
    if (!visible.has(key)) {
      add(key, 'This question is not part of the questionnaire for these answers');
      continue;
    }
    const inactive = new Set(questions.get(key)!.options.filter((o) => !o.isActive).map((o) => o.code));
    const chosen = Array.isArray(value) ? value : [value];
    if (chosen.some((code) => typeof code === 'string' && inactive.has(code))) add(key, 'This answer is no longer offered');
  }

  for (const key of QUESTION_KEYS) {
    const cleared = CLEARED[key as AnswerKey];
    // A question an admin switched off keeps its stored answer; one that no longer applies to this customer does not.
    if (cleared && questions.get(key)!.isActive && !visible.has(key)) next = { ...next, ...cleared };
  }

  if (next.ageRange === 'UNDER_18') {
    const adultsOnly = (id: string) => ADULT_ONLY_OPTION_CODES.has(optionCodes.get(id) ?? '');
    if (submitted.concerns?.some(adultsOnly)) add('concerns', 'One of these options is not offered for this age');
    if (submitted.goals?.some(adultsOnly)) add('goals', 'One of these options is not offered for this age');
    next.concernIds = next.concernIds.filter((id) => !adultsOnly(id));
    next.beautyGoalIds = next.beautyGoalIds.filter((id) => !adultsOnly(id));
  }

  if (problems.length === 0) {
    for (const [key, answered] of Object.entries(isAnswered)) if (!answered(next)) add(key, 'Please answer this question');
  }
  return { snapshot: next, problems };
}

function toColumns(submitted: SubmittedAnswers): Partial<AnswersSnapshot> {
  const { ageRange, skinType, sensitivity, concerns, goals, allergies, textures, fragrance, budget, currentRoutine, routineComplexity, productPreference, morningTime, eveningTime, timezone } = submitted;
  return {
    ...(ageRange !== undefined && { ageRange }),
    ...(skinType !== undefined && { skinTypeId: skinType === 'NOT_SURE' ? null : skinType, skinTypeUnknown: skinType === 'NOT_SURE' }),
    ...(sensitivity !== undefined && { sensitivity }),
    ...(concerns !== undefined && { concernIds: concerns.filter((id) => id !== 'NONE'), noSpecificConcerns: concerns.includes('NONE') }),
    ...(goals !== undefined && { beautyGoalIds: goals ?? [] }),
    ...(allergies !== undefined && {
      allergyStatus: allergies.selection.includes('NONE') ? 'NONE' : allergies.selection.includes('NOT_SURE') ? 'NOT_SURE' : 'DECLARED',
      hasUnlistedAllergy: allergies.selection.includes('OTHER'),
      allergyIngredientIds: allergies.ingredientIds,
    }),
    ...(currentRoutine !== undefined && { currentRoutine }),
    ...(routineComplexity !== undefined && { routineComplexity }),
    ...(textures !== undefined && { texturePreferences: textures?.length ? textures : null }),
    ...(fragrance !== undefined && { fragrancePreference: fragrance }),
    ...(productPreference !== undefined && { productPreference }),
    ...(budget !== undefined && { routineBudget: budget?.toFixed(2) ?? null, budgetCurrency: budget === null ? null : STORE_CURRENCY }),
    ...(morningTime !== undefined && { morningTime }),
    ...(eveningTime !== undefined && { eveningTime }),
    ...(timezone !== undefined && { timezone }),
  };
}
