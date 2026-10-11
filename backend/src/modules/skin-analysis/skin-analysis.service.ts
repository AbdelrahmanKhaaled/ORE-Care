import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AiMetricType, AiSessionStatus } from '../../generated/prisma/enums.js';
import type {
  AnalysisDetailsRecord,
  AnalysisSummaryRecord,
  SkinAnalysisRepository,
} from './skin-analysis.repository.js';
import type {
  AnalysisDetailsResponse,
  AnalysisLabel,
  AnalyzerQuestionnaire,
  AnalysisSummaryResponse,
  PaginatedAnalysesResponse,
  SkinAnalyzer,
  SkinAnalyzerOutput,
  StoredAnalysisOutput,
  StoredAnalysisResult,
} from './skin-analysis.types.js';
import type { AnalysisListQueryInput, CreateAnalysisBodyInput } from './skin-analysis.validation.js';

const METRIC_ORDER = Object.values(AiMetricType);
const MAX_ERROR_MESSAGE_LENGTH = 500;

export class SkinAnalysisService {
  constructor(
    private readonly skinAnalysisRepository: SkinAnalysisRepository,
    private readonly analyzer: SkinAnalyzer,
  ) {}

  /**
   * Starts an analysis for the current user and runs the analyzer synchronously.
   * The user's current skin questionnaire is the analysis input alongside the image.
   */
  async createAnalysis(userId: string, input: CreateAnalysisBodyInput): Promise<AnalysisDetailsResponse> {
    const profile = await this.skinAnalysisRepository.getSkinProfileByUserId(userId);
    if (!profile) {
      throw AppError.badRequest('Complete your skin profile before starting a skin analysis');
    }

    const sessionId = generateUuidV7();
    const imageUrl = input.imageUrl ?? null;
    const storedInput: StoredAnalysisOutput = { imageUrl };
    const answers = profile.currentResponse;
    const questionnaire: AnalyzerQuestionnaire = {
      skinTypeId: answers.skinTypeId,
      ageRange: answers.ageRange,
      productPreference: answers.productPreference,
      concernIds: answers.concerns.map((c) => c.skinConcernId),
      goalIds: answers.goals.map((g) => g.beautyGoalId),
    };

    try {
      await this.skinAnalysisRepository.runInTransaction(async (tx) => {
        // Each session requires its own questionnaire response (unique FK), so a
        // response already used by an earlier analysis is copied first.
        const current = profile.currentResponse;
        const questionnaireResponseId = current.aiAnalysisSession
          ? (await this.skinAnalysisRepository.copyQuestionnaireResponse(current, { id: generateUuidV7(), userId }, tx))
              .id
          : current.id;

        await this.skinAnalysisRepository.createAnalysisSession(
          {
            id: sessionId,
            userId,
            questionnaireResponseId,
            status: AiSessionStatus.PROCESSING,
            provider: this.analyzer.provider,
            modelVersion: this.analyzer.modelVersion,
            startedAt: new Date(),
            rawOutput: toJson(storedInput),
          },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('Another skin analysis is being started. Please try again.');
      }
      throw error;
    }

    let output: SkinAnalyzerOutput;
    try {
      const [skinTypes, concerns] = await Promise.all([
        this.skinAnalysisRepository.getActiveSkinTypes(),
        this.skinAnalysisRepository.getActiveSkinConcerns(),
      ]);
      output = await this.analyzer.analyze({ imageUrl, questionnaire, skinTypes, concerns });
    } catch (error) {
      await this.markFailed(sessionId, error);
      return this.getAnalysisDetails(userId, sessionId);
    }

    const result: StoredAnalysisResult = {
      skinType: toLabel(output.skinType),
      concerns: output.concerns.map(toLabel),
      confidenceScore: output.confidenceScore,
    };

    try {
      await this.skinAnalysisRepository.runInTransaction(async (tx) => {
        await this.skinAnalysisRepository.updateAnalysisSession(
          sessionId,
          {
            status: AiSessionStatus.COMPLETED,
            headlineGoal: output.headlineGoal,
            reportSummary: output.summary,
            rawOutput: toJson({ ...storedInput, result }),
            completedAt: new Date(),
          },
          tx,
        );
        await this.skinAnalysisRepository.createAnalysisResult(sessionId, output.metrics, tx);
        await this.skinAnalysisRepository.setLatestAnalysisSession(userId, sessionId, tx);
      });
    } catch (error) {
      await this.markFailed(sessionId, error).catch(() => undefined);
      throw error;
    }

    return this.getAnalysisDetails(userId, sessionId);
  }

  private async markFailed(sessionId: string, error: unknown): Promise<void> {
    await this.skinAnalysisRepository.updateAnalysisSession(sessionId, {
      status: AiSessionStatus.FAILED,
      errorMessage: errorText(error),
      completedAt: new Date(),
    });
  }

  async getAnalysisHistory(userId: string, query: AnalysisListQueryInput): Promise<PaginatedAnalysesResponse> {
    const { items, total } = await this.skinAnalysisRepository.getUserAnalysisSessions(userId, {
      skip: (query.page - 1) * query.limit,
      take: query.limit,
    });

    return {
      items: items.map((item) => this.toSummaryResponse(item)),
      pagination: {
        page: query.page,
        limit: query.limit,
        total,
        totalPages: Math.ceil(total / query.limit),
      },
    };
  }

  /**
   * Returns an analysis owned by the user. Other users' analyses are reported as
   * not found so their existence is not disclosed.
   */
  async getAnalysisDetails(userId: string, analysisId: string): Promise<AnalysisDetailsResponse> {
    const session = await this.skinAnalysisRepository.getAnalysisById(analysisId);
    if (!session || session.userId !== userId) {
      throw AppError.notFound('Skin analysis not found');
    }
    return this.toDetailsResponse(session);
  }

  /**
   * Deletes one of the user's analyses with its scores. A questionnaire snapshot
   * copied for the analysis goes with it; the profile's current answers stay.
   */
  async deleteAnalysis(userId: string, analysisId: string): Promise<{ message: string }> {
    const session = await this.skinAnalysisRepository.getAnalysisOwnership(analysisId);
    if (!session || session.userId !== userId) {
      throw AppError.notFound('Skin analysis not found');
    }

    await this.skinAnalysisRepository.runInTransaction(async (tx) => {
      const profile = await this.skinAnalysisRepository.getSkinProfileByUserId(userId, tx);
      if (profile?.currentResponse.id === session.questionnaireResponseId) {
        await this.skinAnalysisRepository.deleteAnalysisSession(analysisId, tx);
      } else {
        // Deleting the snapshot cascades to its analysis session.
        await this.skinAnalysisRepository.deleteQuestionnaireResponse(session.questionnaireResponseId, tx);
      }
    });

    return { message: 'Skin analysis deleted successfully' };
  }

  private toSummaryResponse(session: AnalysisSummaryRecord): AnalysisSummaryResponse {
    return {
      id: session.id,
      imageUrl: parseStoredOutput(session.rawOutput)?.imageUrl ?? null,
      status: session.status,
      createdAt: session.createdAt,
    };
  }

  private toDetailsResponse(session: AnalysisDetailsRecord): AnalysisDetailsResponse {
    const stored = parseStoredOutput(session.rawOutput);
    const result =
      session.status === AiSessionStatus.COMPLETED && stored?.result
        ? {
            skinType: stored.result.skinType,
            concerns: stored.result.concerns,
            confidenceScore: stored.result.confidenceScore,
            metrics: [...session.metrics].sort(
              (a, b) => METRIC_ORDER.indexOf(a.metric) - METRIC_ORDER.indexOf(b.metric),
            ),
            headlineGoal: session.headlineGoal,
            summary: session.reportSummary,
            recommendations: [] as [],
          }
        : null;

    return {
      ...this.toSummaryResponse(session),
      startedAt: session.startedAt,
      completedAt: session.completedAt,
      result,
    };
  }
}

function toLabel(label: AnalysisLabel): AnalysisLabel {
  return { id: label.id, code: label.code, name: label.name };
}

function toJson(value: StoredAnalysisOutput): Prisma.InputJsonValue {
  return value as unknown as Prisma.InputJsonValue;
}

function parseStoredOutput(raw: Prisma.JsonValue | null): StoredAnalysisOutput | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const value = raw as Record<string, unknown>;
  if (typeof value.imageUrl !== 'string' && value.imageUrl !== null) return null;
  return value as unknown as StoredAnalysisOutput;
}

function errorText(error: unknown): string {
  const message = error instanceof Error ? error.message : 'Unknown analyzer error';
  return message.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}
