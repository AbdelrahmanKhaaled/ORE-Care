import { AppError } from '../../common/errors/AppError.js';
import { NOTICE_VERSION } from '../skin-questionnaire/questionnaire.catalogue.js';
import type { QuestionnaireService } from '../skin-questionnaire/questionnaire.service.js';
import { mergeAnswers } from './questionnaire-answers.merge.js';
import type { SubmitAnswersInput } from './questionnaire-answers.validation.js';
import {
  ageRangeFromBirthDate,
  answerStatuses,
  careNotices,
  carePathFor,
  EMPTY_ANSWERS,
  missingAnswers,
  toSnapshot,
  type AnswersRecord,
} from './skin-answers.js';
import { eraseBehaviourUnlessAdult } from './activity-permission.js';
import { lockCustomer } from './skin-data-erasure.js';
import type { SkinProfileRecord, SkinProfileRepository } from './skin-profile.repository.js';
import type { SkinProfileService } from './skin-profile.service.js';

const INGREDIENT_RESULTS = 20;

/** The full, versioned profile behind the questionnaire. The older `/skin-profile` endpoints show a subset of it. */
export class QuestionnaireAnswersService {
  constructor(
    private readonly repository: SkinProfileRepository,
    private readonly questionnaire: QuestionnaireService,
    private readonly profiles: SkinProfileService,
  ) {}

  async getDetails(userId: string) {
    const [record, current] = await Promise.all([this.repository.getSkinProfileByUserId(userId), this.questionnaire.currentConfig()]);
    const birthDate = record ? (record.user.profile?.dateOfBirth ?? null) : await this.repository.getBirthDate(userId);
    return { ...toDetails(record, birthDate), currentQuestionnaireVersion: current.version };
  }

  async searchIngredients(search: string) {
    return { items: await this.repository.searchIngredients(search, INGREDIENT_RESULTS) };
  }

  async submit(userId: string, input: SubmitAnswersInput) {
    if (input.noticeVersion !== NOTICE_VERSION) {
      throw AppError.conflict('The information about how your answers are used has changed. Please review it again.', { reason: 'NOTICE_CHANGED' });
    }
    const { config } = await this.questionnaire.publishedConfig(input.questionnaireVersion);
    const { answers } = input;
    const ingredientIds = answers.allergies?.ingredientIds ?? [];
    await this.profiles.assertReferencesExist({
      ...(answers.skinType !== undefined && answers.skinType !== 'NOT_SURE' && { skinTypeId: answers.skinType }),
      ...(answers.concerns !== undefined && { concernIds: answers.concerns.filter((id) => id !== 'NONE') }),
      ...(answers.goals && { beautyGoalIds: answers.goals }),
    });
    const known = new Set(await this.repository.findActiveIngredientIds(ingredientIds));
    const unknownIds = ingredientIds.filter((id) => !known.has(id));

    await this.repository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      const existing = await this.repository.getSkinProfileByUserId(userId, tx);
      if ((existing?.version ?? 0) !== input.expectedProfileVersion) {
        throw AppError.conflict('Your skin profile was changed somewhere else. Reload it and try again.', { reason: 'STALE_VERSION' });
      }
      const current = existing ? toSnapshot(existing.currentResponse) : EMPTY_ANSWERS;
      // An ingredient that was switched off later stays a declared allergy; only new ones have to be active.
      const invalidIds = unknownIds.filter((id) => !current.allergyIngredientIds.includes(id));
      if (invalidIds.length > 0) throw AppError.badRequest('Some selected ingredients do not exist or are inactive', { invalidIds });
      const birthDate = existing ? (existing.user.profile?.dateOfBirth ?? null) : await this.repository.getBirthDate(userId, tx);
      const optionIds = [...current.concernIds, ...current.beautyGoalIds, ...(answers.concerns ?? []), ...(answers.goals ?? [])];
      const { snapshot, problems } = mergeAnswers(current, answers, {
        config,
        ageFromAccount: ageRangeFromBirthDate(birthDate),
        optionCodes: await this.repository.findOptionCodes([...new Set(optionIds.filter((id) => id !== 'NONE'))], tx),
      });
      if (problems.length > 0) throw AppError.validation(problems, 'Some answers need your attention');
      await this.repository.saveAnswers(
        userId,
        { ...snapshot, questionnaireVersion: input.questionnaireVersion, noticeVersion: input.noticeVersion },
        existing !== null,
        tx,
      );
      await eraseBehaviourUnlessAdult(tx, userId);
    });
    return this.getDetails(userId);
  }
}

/** The age that applies now: the account's date of birth when there is one, otherwise the customer's answer. */
export function effectiveAge(answered: AnswersRecord['ageRange'] | undefined, birthDate: Date | null) {
  const fromAccount = ageRangeFromBirthDate(birthDate);
  if (fromAccount) return { range: fromAccount, source: 'DATE_OF_BIRTH' as const };
  return answered ? { range: answered, source: 'ANSWER' as const } : { range: null, source: null };
}

export function toDetails(record: SkinProfileRecord | null, birthDate: Date | null) {
  const response = record?.currentResponse ?? null;
  const age = effectiveAge(response?.ageRange, birthDate);
  const statuses = response && answerStatuses(response, age.range);
  const missing = statuses ? missingAnswers(statuses) : [];
  return {
    exists: record !== null,
    /** Send back as `expectedProfileVersion`. 0 when there is no profile. */
    version: record?.version ?? 0,
    questionnaireVersion: response?.questionnaireVersion ?? null,
    provenance: response ? provenanceOf(response) : null,
    completion: { status: !record ? ('NOT_STARTED' as const) : missing.length > 0 ? ('INCOMPLETE' as const) : ('COMPLETE' as const), missing },
    age,
    carePath: carePathFor(age.range),
    answers: response && toAnswers(response),
    statuses,
    notices: response && statuses ? careNotices(statuses, response, age.range) : [],
    submittedAt: response?.submittedAt ?? null,
    createdAt: record?.createdAt ?? null,
    updatedAt: record?.updatedAt ?? null,
  };
}

export type SkinProfileDetails = ReturnType<typeof toDetails>;

/** Where the answers came from. Always the customer: nothing is inferred, measured or taken from orders. */
export const provenanceOf = (record: Pick<AnswersRecord, 'questionnaireVersion'>) =>
  record.questionnaireVersion === null ? ('EARLIER_FORM' as const) : ('QUESTIONNAIRE' as const);

/** Stored answers in the shape they are submitted in; null means not answered. */
export function toAnswers(record: AnswersRecord) {
  const snapshot = toSnapshot(record);
  const selection = [
    ...(record.allergyStatus === 'NONE' ? ['NONE' as const] : []),
    ...(record.allergyStatus === 'NOT_SURE' ? ['NOT_SURE' as const] : []),
    ...(record.allergies.length > 0 ? ['KNOWN' as const] : []),
    ...(record.hasUnlistedAllergy ? ['OTHER' as const] : []),
  ];
  return {
    ageRange: record.ageRange,
    skinType: record.skinTypeId ?? (record.skinTypeUnknown ? ('NOT_SURE' as const) : null),
    sensitivity: record.sensitivity,
    concerns: record.concerns.length > 0 ? [...new Set(record.concerns.map(({ skinConcern }) => skinConcern.canonical?.id ?? skinConcern.id))] : record.noSpecificConcerns ? ['NONE'] : null,
    goals: snapshot.beautyGoalIds.length > 0 ? snapshot.beautyGoalIds : null,
    allergies: record.allergyStatus && { selection, ingredients: record.allergies.map((a) => a.ingredient) },
    currentRoutine: record.currentRoutine,
    routineComplexity: record.routineComplexity,
    textures: snapshot.texturePreferences,
    fragrance: record.fragrancePreference,
    productPreference: record.productPreference,
    budget: record.routineBudget === null ? null : { amount: Number(record.routineBudget), currency: record.budgetCurrency },
    morningTime: record.morningTime,
    eveningTime: record.eveningTime,
    timezone: record.timezone,
  };
}
