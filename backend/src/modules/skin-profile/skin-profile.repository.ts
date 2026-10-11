import type { Prisma } from '../../generated/prisma/client.js';
import type { PrismaClient } from '../../database/prisma.js';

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
  createdAt: true,
  updatedAt: true,
  currentResponse: {
    select: {
      id: true,
      skinTypeId: true,
      ageRange: true,
      productPreference: true,
      submittedAt: true,
      skinType: { select: optionSelect },
      concerns: { select: { skinConcern: { select: { ...optionSelect, sortOrder: true } } } },
      goals: { select: { beautyGoal: { select: { ...goalSelect, sortOrder: true } } } },
    },
  },
} satisfies Prisma.SkinProfileSelect;

export type SkinProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof skinProfileSelect }>;

export interface QuestionnaireResponseData {
  id: string;
  userId: string;
  skinTypeId: string;
  ageRange: Prisma.SkinQuestionnaireResponseUncheckedCreateInput['ageRange'];
  productPreference: Prisma.SkinQuestionnaireResponseUncheckedCreateInput['productPreference'];
  concernIds: string[];
  beautyGoalIds: string[];
}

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

  /**
   * Stores a questionnaire response together with its concern and goal selections.
   */
  async createQuestionnaireResponse(
    data: QuestionnaireResponseData,
    db: SkinProfileDbClient = this.prisma,
  ): Promise<{ id: string }> {
    return db.skinQuestionnaireResponse.create({
      data: {
        id: data.id,
        userId: data.userId,
        skinTypeId: data.skinTypeId,
        ageRange: data.ageRange,
        productPreference: data.productPreference,
        concerns: {
          createMany: { data: data.concernIds.map((skinConcernId) => ({ skinConcernId })) },
        },
        goals: {
          createMany: { data: data.beautyGoalIds.map((beautyGoalId) => ({ beautyGoalId })) },
        },
      },
      select: { id: true },
    });
  }

  async createSkinProfile(
    data: { id: string; userId: string; currentResponseId: string },
    db: SkinProfileDbClient = this.prisma,
  ): Promise<void> {
    await db.skinProfile.create({ data, select: { id: true } });
  }

  async updateSkinProfile(
    userId: string,
    data: { currentResponseId: string },
    db: SkinProfileDbClient = this.prisma,
  ): Promise<void> {
    await db.skinProfile.update({ where: { userId }, data, select: { id: true } });
  }

  /**
   * Removes the profile and the user's questionnaire history. Responses an AI analysis
   * was run on stay, so deleting answers never deletes an analysis with them.
   */
  async deleteSkinProfile(userId: string, db: SkinProfileDbClient = this.prisma): Promise<void> {
    await db.skinProfile.delete({ where: { userId }, select: { id: true } });
    await db.skinQuestionnaireResponse.deleteMany({ where: { userId, aiAnalysisSession: { is: null } } });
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

  async getSkinConcerns() {
    return this.prisma.skinConcern.findMany({
      where: { isActive: true },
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
