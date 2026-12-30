import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AgeRange, OwnedProductUsage } from '../../generated/prisma/enums.js';
import { ADULT_ONLY_OPTION_CODES } from '../skin-questionnaire/questionnaire.catalogue.js';
import { effectiveAge } from './questionnaire-answers.service.js';
import { answerStatuses, carePathFor, declaredConcerns, declaredGoals, missingAnswers, toLabel, toSnapshot, type AnswerStatus, type BilingualLabel, type CarePath } from './skin-answers.js';
import type { SkinProfileRepository } from './skin-profile.repository.js';
import { personalizationStatus, type PersonalizationStatus } from './skin-privacy.service.js';

/**
 * What a suggestion engine may know about a customer: normalised, canonical, and explicit about what is unknown.
 * Engines read this and never the answer tables. Product safety stays with
 * `ProductIntelligenceService.evaluateRoutineEligibility`; this describes the customer only.
 */
export interface SkinProfileContext {
  profileVersion: number;
  /** Null when the answers come from the older form. */
  questionnaireVersion: number | null;
  /** Questions without an answer that a routine needs. */
  missing: string[];
  personalization: {
    status: PersonalizationStatus;
    /** An explicit yes. Everything new needs it. */
    allowed: boolean;
    /** From before the choice existed and never asked since. Only the suggestions that existed then may go on. */
    neverAsked: boolean;
  };
  ageRange: AgeRange | null;
  carePath: CarePath;
  skinType: { status: AnswerStatus; value: BilingualLabel | null };
  sensitivity: { status: AnswerStatus; value: string | null };
  concerns: { status: AnswerStatus; values: BilingualLabel[] };
  goals: { status: AnswerStatus; values: BilingualLabel[] };
  allergies: {
    status: AnswerStatus;
    ingredientIds: string[];
    hasUnlisted: boolean;
    /**
     * True when allergies are unknown, unanswered or not in the library: products cannot be checked against them, so
     * nothing may be chosen for the customer automatically.
     */
    blocksAutomaticSelection: boolean;
  };
  preferences: {
    currentRoutine: string | null;
    routineComplexity: string | null;
    textures: string[] | null;
    fragrance: string | null;
    productPreference: string | null;
    budget: { amount: number; currency: string | null } | null;
  };
  schedule: { morningTime: string | null; eveningTime: string | null; timezone: string | null };
  ownedProducts: Array<{ productId: string; usage: OwnedProductUsage }>;
}

export class SkinProfileContextService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly repository: SkinProfileRepository,
  ) {}

  /** Null when the customer has no skin profile. Pass the transaction to read it under the customer's lock. */
  async getContext(userId: string, db: PrismaClient | Prisma.TransactionClient = this.prisma): Promise<SkinProfileContext | null> {
    const record = await this.repository.getSkinProfileByUserId(userId, db);
    if (!record) return null;
    const [consent, ownedProducts] = await Promise.all([
      db.skinPersonalizationConsent.findFirst({
        where: { userId },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        select: { granted: true },
      }),
      db.customerOwnedProduct.findMany({ where: { userId }, orderBy: { createdAt: 'asc' }, select: { productId: true, usage: true } }),
    ]);

    const answers = record.currentResponse;
    const snapshot = toSnapshot(answers);
    const age = effectiveAge(answers.ageRange, record.user.profile?.dateOfBirth ?? null).range;
    const statuses = answerStatuses(answers, age);
    const status = personalizationStatus(consent);
    const offered = (options: BilingualLabel[]) => (age === 'UNDER_18' ? options.filter((o) => !ADULT_ONLY_OPTION_CODES.has(o.code)) : options);

    return {
      profileVersion: record.version,
      questionnaireVersion: answers.questionnaireVersion,
      missing: missingAnswers(statuses),
      personalization: { status, allowed: status === 'GRANTED', neverAsked: status === 'NOT_SET' && answers.questionnaireVersion === null },
      ageRange: age,
      carePath: carePathFor(age),
      skinType: { status: statuses.skinType, value: answers.skinType && toLabel(answers.skinType) },
      sensitivity: { status: statuses.sensitivity, value: statuses.sensitivity === 'SELECTED' ? answers.sensitivity : null },
      concerns: { status: statuses.concerns, values: offered(declaredConcerns(answers)) },
      goals: { status: statuses.goals, values: offered(declaredGoals(answers)) },
      allergies: {
        status: statuses.allergies,
        ingredientIds: snapshot.allergyIngredientIds,
        hasUnlisted: answers.hasUnlistedAllergy,
        blocksAutomaticSelection: answers.hasUnlistedAllergy || statuses.allergies === 'UNKNOWN' || statuses.allergies === 'NOT_ANSWERED',
      },
      preferences: {
        currentRoutine: answers.currentRoutine,
        routineComplexity: answers.routineComplexity,
        textures: snapshot.texturePreferences,
        fragrance: answers.fragrancePreference,
        productPreference: answers.productPreference,
        budget: answers.routineBudget === null ? null : { amount: Number(answers.routineBudget), currency: answers.budgetCurrency },
      },
      schedule: { morningTime: answers.morningTime, eveningTime: answers.eveningTime, timezone: answers.timezone },
      ownedProducts,
    };
  }
}
