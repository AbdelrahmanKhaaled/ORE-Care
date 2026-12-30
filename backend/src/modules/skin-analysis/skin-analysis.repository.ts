import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { PrismaClient } from '../../database/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AiSessionStatus } from '../../generated/prisma/enums.js';
import { answersSelect, snapshotCreateData, type AnswersSnapshot } from '../skin-profile/skin-answers.js';

export type SkinAnalysisDbClient = PrismaClient | Prisma.TransactionClient;

const analysisSummarySelect = {
  id: true,
  status: true,
  rawOutput: true,
  createdAt: true,
} satisfies Prisma.AiAnalysisSessionSelect;

/**
 * Stored scores, summaries and results are deliberately not selected: versions before Phase 02 filled them with made-up
 * values. The rows are kept unchanged, but nothing reads them.
 */
const analysisDetailsSelect = {
  ...analysisSummarySelect,
  questionnaireResponse: { select: answersSelect },
  userId: true,
  startedAt: true,
  completedAt: true,
} satisfies Prisma.AiAnalysisSessionSelect;

const analysisProfileSelect = {
  user: { select: { profile: { select: { dateOfBirth: true } } } },
  currentResponse: { select: { ...answersSelect, id: true, aiAnalysisSession: { select: { id: true } } } },
} satisfies Prisma.SkinProfileSelect;

export type AnalysisSummaryRecord = Prisma.AiAnalysisSessionGetPayload<{ select: typeof analysisSummarySelect }>;
export type AnalysisDetailsRecord = Prisma.AiAnalysisSessionGetPayload<{ select: typeof analysisDetailsSelect }>;
export type AnalysisProfileRecord = Prisma.SkinProfileGetPayload<{ select: typeof analysisProfileSelect }>;

export interface CompletedAnalysisData {
  id: string;
  userId: string;
  questionnaireResponseId: string;
  provider: string;
  modelVersion: string;
  imageUrl: string | null;
}

export class SkinAnalysisRepository {
  constructor(private readonly prisma: PrismaClient) {}

  async runInTransaction<T>(callback: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
    return this.prisma.$transaction(callback);
  }

  /** Stores a finished assessment and makes it the profile's latest one. */
  async createCompletedAnalysis({ imageUrl, ...data }: CompletedAnalysisData, tx: Prisma.TransactionClient): Promise<void> {
    const now = new Date();
    await tx.aiAnalysisSession.create({
      data: { ...data, status: AiSessionStatus.COMPLETED, startedAt: now, completedAt: now, rawOutput: { imageUrl } },
      select: { id: true },
    });
    await tx.skinProfile.update({ where: { userId: data.userId }, data: { latestSessionId: data.id }, select: { id: true } });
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

  async getAnalysisOwnership(
    id: string,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<{ userId: string; questionnaireResponseId: string } | null> {
    return db.aiAnalysisSession.findUnique({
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

  async getSkinProfileByUserId(
    userId: string,
    db: SkinAnalysisDbClient = this.prisma,
  ): Promise<AnalysisProfileRecord | null> {
    return db.skinProfile.findUnique({
      where: { userId },
      select: analysisProfileSelect,
    });
  }

  /** An assessment keeps its own copy of the answers. */
  async createAnswersCopy(userId: string, snapshot: AnswersSnapshot, tx: Prisma.TransactionClient): Promise<string> {
    const id = generateUuidV7();
    await tx.skinQuestionnaireResponse.create({ data: snapshotCreateData(id, userId, snapshot), select: { id: true } });
    return id;
  }
}
