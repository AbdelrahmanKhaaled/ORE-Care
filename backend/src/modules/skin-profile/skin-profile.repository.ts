import { generateUuidV7 } from '../../common/utils/uuid.js';
import { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

import { answersSelect, SCRUB_QUESTIONNAIRE_ANSWERS, snapshotCreateData, type AnswersSnapshot } from './skin-answers.js';

export type SkinProfileDbClient = PrismaClient | Prisma.TransactionClient;

const optionSelect = {
  id: true,
  code: true,
  name: true,
  description: true,
  iconUrl: true,
} satisfies Prisma.SkinTypeSelect;

const goalSelect = {
  id: true,
  code: true,
  name: true,
} satisfies Prisma.BeautyGoalSelect;

const activeOrder = [{ sortOrder: 'asc' }, { name: 'asc' }] as const;

const skinProfileSelect = {
  id: true,
  userId: true,
  version: true,
  createdAt: true,
  updatedAt: true,
  // The account's date of birth decides the age band when it is known.
  user: { select: { profile: { select: { dateOfBirth: true } } } },
  currentResponse: {
    select: { ...answersSelect, id: true, submittedAt: true, aiAnalysisSession: { select: { id: true } } },
  },
} satisfies Prisma.SkinProfileSelect;

/** Option details only the older profile response shows. */
const legacyProfileSelect = {
  id: true,
  createdAt: true,
  updatedAt: true,
  currentResponse: {
    select: {
      ageRange: true,
      productPreference: true,
      submittedAt: true,
      skinType: { select: optionSelect },
      concerns: {
        select: {
          skinConcern: {
            select: { ...optionSelect, sortOrder: true, canonical: { select: { ...optionSelect, sortOrder: true } } },
          },
        },
      },
      goals: { select: { beautyGoal: { select: { ...goalSelect, sortOrder: true } } } },
    },
  },
} satisfies Prisma.SkinProfileSelect;

export type SkinProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof skinProfileSelect }>;
export type LegacySkinProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof legacyProfileSelect }>;

/**
 * A skin profile points to its current `SkinQuestionnaireResponse`, which holds the
 * skin type, questionnaire answers, and concern/goal selections.
 */
export class SkinProfileRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  // ---------------------------------------------------------------------------
  // Skin profile
  // ---------------------------------------------------------------------------

  async getSkinProfileByUserId(
    userId: string,
    db: SkinProfileDbClient = this.prisma,
  ): Promise<SkinProfileRecord | null> {
    return db.skinProfile.findUnique({
      where: { userId },
      select: skinProfileSelect,
    });
  }

  async getLegacySkinProfile(userId: string): Promise<LegacySkinProfileRecord | null> {
    return this.prisma.skinProfile.findUnique({ where: { userId }, select: legacyProfileSelect });
  }

  async getBirthDate(userId: string, db: SkinProfileDbClient = this.prisma): Promise<Date | null> {
    const profile = await db.userProfile.findUnique({ where: { userId }, select: { dateOfBirth: true } });
    return profile?.dateOfBirth ?? null;
  }

  /**
   * Stores the answers as a new snapshot and makes it the profile's current one, creating the profile when needed.
   * Must run inside a transaction that holds the customer lock.
   */
  async saveAnswers(userId: string, snapshot: AnswersSnapshot, exists: boolean, tx: Prisma.TransactionClient): Promise<void> {
    const response = await tx.skinQuestionnaireResponse.create({
      data: snapshotCreateData(generateUuidV7(), userId, snapshot),
      select: { id: true },
    });
    if (exists) {
      await tx.skinProfile.update({
        where: { userId },
        data: { currentResponseId: response.id, version: { increment: 1 } },
        select: { id: true },
      });
    } else {
      await tx.skinProfile.create({ data: { id: generateUuidV7(), userId, currentResponseId: response.id }, select: { id: true } });
    }
  }

  /**
   * Removes the profile and the user's questionnaire history. Responses an analysis was run on stay, so deleting
   * answers never deletes an analysis with them; what the older form never asked (allergies, budget, ...) and the
   * products the customer owns are removed everywhere, because an older client cannot show or delete them.
   */
  async deleteSkinProfile(userId: string, tx: Prisma.TransactionClient): Promise<void> {
    await tx.skinProfile.delete({ where: { userId }, select: { id: true } });
    await tx.skinQuestionnaireResponse.deleteMany({ where: { userId, aiAnalysisSession: { is: null } } });
    await tx.questionnaireResponseAllergy.deleteMany({ where: { response: { userId } } });
    await tx.skinQuestionnaireResponse.updateMany({
      where: { userId },
      data: { ...SCRUB_QUESTIONNAIRE_ANSWERS, texturePreferences: Prisma.DbNull },
    });
    await tx.customerOwnedProduct.deleteMany({ where: { userId } });
  }

  // ---------------------------------------------------------------------------
  // Ingredients a customer can name as an allergy
  // ---------------------------------------------------------------------------

  async searchIngredients(search: string, take: number) {
    return this.prisma.ingredient.findMany({
      where: {
        isActive: true,
        OR: [{ nameEn: { contains: search } }, { nameAr: { contains: search } }, { aliases: { some: { name: { contains: search } } } }],
      },
      orderBy: [{ isAllergen: 'desc' }, { nameEn: 'asc' }],
      take,
      select: { id: true, nameEn: true, nameAr: true },
    });
  }

  async findActiveIngredientIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.ingredient.findMany({ where: { id: { in: ids }, isActive: true }, select: { id: true } });
    return rows.map((row) => row.id);
  }

  /** Codes of the given concerns or goals, to recognise options that are for adults only. */
  async findOptionCodes(ids: string[], db: SkinProfileDbClient): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const args = { where: { id: { in: ids } }, select: { id: true, code: true } };
    const [concerns, goals] = await Promise.all([db.skinConcern.findMany(args), db.beautyGoal.findMany(args)]);
    return new Map([...concerns, ...goals].map((row) => [row.id, row.code]));
  }

  // ---------------------------------------------------------------------------
  // Master data
  // ---------------------------------------------------------------------------

  async getSkinTypes() {
    return this.prisma.skinType.findMany({
      where: { isActive: true },
      orderBy: [...activeOrder],
      select: optionSelect,
    });
  }

  /** Selectable concerns only: options merged into another one are still accepted, but no longer offered. */
  async getSkinConcerns() {
    return this.prisma.skinConcern.findMany({
      where: { isActive: true, canonicalId: null },
      orderBy: [...activeOrder],
      select: optionSelect,
    });
  }

  async getBeautyGoals() {
    return this.prisma.beautyGoal.findMany({
      where: { isActive: true },
      orderBy: [...activeOrder],
      select: goalSelect,
    });
  }

  async findActiveSkinType(id: string): Promise<{ id: string } | null> {
    return this.prisma.skinType.findFirst({
      where: { id, isActive: true },
      select: { id: true },
    });
  }

  async findActiveSkinConcernIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.skinConcern.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }

  async findActiveBeautyGoalIds(ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];
    const rows = await this.prisma.beautyGoal.findMany({
      where: { id: { in: ids }, isActive: true },
      select: { id: true },
    });
    return rows.map((row) => row.id);
  }
}
