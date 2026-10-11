import type { Prisma } from '../../generated/prisma/client.js';
import type { AiMetricType, AiSessionStatus } from '../../generated/prisma/enums.js';
import type { PrismaClient } from '../../database/prisma.js';

export type SkinAnalysisDbClient = PrismaClient | Prisma.TransactionClient;

const labelSelect = { id: true, code: true, name: true } satisfies Prisma.SkinTypeSelect;

const activeOrder = [{ sortOrder: 'asc' }, { name: 'asc' }] as const;

const analysisSummarySelect = {
  id: true,
  status: true,
  rawOutput: true,
  createdAt: true,
} satisfies Prisma.AiAnalysisSessionSelect;

const analysisDetailsSelect = {
  ...analysisSummarySelect,
  userId: true,
  headlineGoal: true,
  reportSummary: true,
  startedAt: true,
  completedAt: true,
  metrics: { select: { metric: true, score: true } },
} satisfies Prisma.AiAnalysisSessionSelect;

const analysisProfileSelect = {
  currentResponse: {
    select: {
      id: true,
      skinTypeId: true,
      ageRange: true,
      productPreference: true,
      concerns: { select: { skinConcernId: true } },
      goals: { select: { beautyGoalId: true } },
      aiAnalysisSession: { select: { id: true } },
    },
  },
} satisfies Prisma.SkinProfileSelect;

export type AnalysisSummaryRecord = Prisma.AiAnalysisSessionGetPayload<{ select: typeof analysisSummarySelect }>;
export type AnalysisDetailsRecord = Prisma.AiAnalysisSessionGetPayload<{ select: typeof analysisDetailsSelect }>;
export type AnalysisProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof analysisProfileSelect }>;
export type QuestionnaireResponseRecord = AnalysisProfileRecord['currentResponse'];

export interface CreateAnalysisSessionData {
  id: string;
  userId: string;
  questionnaireResponseId: string;
  status: AiSessionStatus;
  provider: string;
  modelVersion: string;
  startedAt: Date;
  rawOutput: Prisma.InputJsonValue;
}

export interface UpdateAnalysisSessionData {
  status?: AiSessionStatus;
  headlineGoal?: string;
  reportSummary?: string;
  rawOutput?: Prisma.InputJsonValue;
  errorMessage?: string;
  completedAt?: Date;
}

export class SkinAnalysisRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  // ---------------------------------------------------------------------------
  // Analysis sessions
  // ---------------------------------------------------------------------------

  async createAnalysisSession(
    data: CreateAnalysisSessionData,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<{ id: string }> {
    return db.aiAnalysisSession.create({ data, select: { id: true } });
  }

  async updateAnalysisSession(
    id: string,
    data: UpdateAnalysisSessionData,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<void> {
    await db.aiAnalysisSession.update({ where: { id }, data, select: { id: true } });
  }

  /**
   * Stores the per-metric scores of an analysis.
   */
  async createAnalysisResult(
    sessionId: string,
    metrics: Array<{ metric: AiMetricType; score: number }>,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<void> {
    if (metrics.length === 0) return;
    await db.aiAnalysisMetric.createMany({
      data: metrics.map(({ metric, score }) => ({ sessionId, metric, score })),
    });
  }

  async getUserAnalysisSessions(
    userId: string,
    pagination: { skip: number; take: number },
  ): Promise<{ items: AnalysisSummaryRecord[]; total: number }> {
    const where: Prisma.AiAnalysisSessionWhereInput = { userId };

    const [items, total] = await Promise.all([
      this.prisma.aiAnalysisSession.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip: pagination.skip,
        take: pagination.take,
        select: analysisSummarySelect,
      }),
      this.prisma.aiAnalysisSession.count({ where }),
    ]);

    return { items, total };
  }

  async getAnalysisById(id: string): Promise<AnalysisDetailsRecord | null> {
    return this.prisma.aiAnalysisSession.findUnique({
      where: { id },
      select: analysisDetailsSelect,
    });
  }

  async getAnalysisOwnership(id: string): Promise<{ userId: string; questionnaireResponseId: string } | null> {
    return this.prisma.aiAnalysisSession.findUnique({
      where: { id },
      select: { userId: true, questionnaireResponseId: true },
    });
  }

  /** Metrics and recommendations cascade; the profile's latest-session link is cleared by the database. */
  async deleteAnalysisSession(id: string, db: SkinAnalysisDbClient = this.prisma): Promise<void> {
    await db.aiAnalysisSession.delete({ where: { id }, select: { id: true } });
  }

  async deleteQuestionnaireResponse(id: string, db: SkinAnalysisDbClient = this.prisma): Promise<void> {
    await db.skinQuestionnaireResponse.delete({ where: { id }, select: { id: true } });
  }

  // ---------------------------------------------------------------------------
  // Skin profile / questionnaire (analysis input)
  // ---------------------------------------------------------------------------

  async getSkinProfileByUserId(
    userId: string,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<AnalysisProfileRecord | null> {
    return db.skinProfile.findUnique({
      where: { userId },
      select: analysisProfileSelect,
    });
  }

  /**
   * Copies a questionnaire response (answers + selections) into a new response row.
   */
  async copyQuestionnaireResponse(
    source: QuestionnaireResponseRecord,
    data: { id: string; userId: string },
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<{ id: string }> {
    return db.skinQuestionnaireResponse.create({
      data: {
        id: data.id,
        userId: data.userId,
        skinTypeId: source.skinTypeId,
        ageRange: source.ageRange,
        productPreference: source.productPreference,
        concerns: {
          createMany: { data: source.concerns.map(({ skinConcernId }) => ({ skinConcernId })) },
        },
        goals: {
          createMany: { data: source.goals.map(({ beautyGoalId }) => ({ beautyGoalId })) },
        },
      },
      select: { id: true },
    });
  }

  async setLatestAnalysisSession(
    userId: string,
    sessionId: string,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<void> {
    await db.skinProfile.update({
      where: { userId },
      data: { latestSessionId: sessionId },
      select: { id: true },
    });
  }

  // ---------------------------------------------------------------------------
  // Master data (analyzer candidates)
  // ---------------------------------------------------------------------------

  async getActiveSkinTypes() {
    return this.prisma.skinType.findMany({
      where: { isActive: true },
      orderBy: [...activeOrder],
      select: labelSelect,
    });
  }

  async getActiveSkinConcerns() {
    return this.prisma.skinConcern.findMany({
      where: { isActive: true },
      orderBy: [...activeOrder],
      select: labelSelect,
    });
  }
}
