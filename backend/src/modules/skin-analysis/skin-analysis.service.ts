import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { AiSessionStatus } from '../../generated/prisma/enums.js';
import { ageRangeFromBirthDate, toSnapshot } from '../skin-profile/skin-answers.js';
import { lockCustomer } from '../skin-profile/skin-data-erasure.js';
import type { AnalysisDetailsRecord, AnalysisSummaryRecord, SkinAnalysisRepository } from './skin-analysis.repository.js';
import type { AnalysisDetailsResponse, AnalysisSummaryResponse, PaginatedAnalysesResponse } from './skin-analysis.types.js';
import type { AnalysisListQueryInput, CreateAnalysisBodyInput } from './skin-analysis.validation.js';
import { assessAnswers, ASSESSMENT_PROVIDER, ASSESSMENT_RULES_VERSION } from './skin-assessment.js';

export class SkinAnalysisService {
  constructor(private readonly skinAnalysisRepository: SkinAnalysisRepository) {}

  /**
   * Records an assessment of the customer's current answers. The result is worked out from the stored answers whenever
   * it is read, so there is nothing to compute, wait for or fail here. An image URL is accepted and echoed for older
   * clients but never used.
   */
  async createAnalysis(userId: string, input: CreateAnalysisBodyInput): Promise<AnalysisDetailsResponse> {
    const id = generateUuidV7();
    await this.skinAnalysisRepository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      const profile = await this.skinAnalysisRepository.getSkinProfileByUserId(userId, tx);
      if (!profile) {
        throw AppError.badRequest('Complete your skin profile before starting a skin analysis');
      }

      const current = profile.currentResponse;
      const ageRange = ageRangeFromBirthDate(profile.user.profile?.dateOfBirth) ?? current.ageRange;
      // Each assessment has its own answers. A copy is needed when the current ones already belong to an earlier
      // assessment, or when the account's date of birth now says something else than the answer did.
      const questionnaireResponseId =
        current.aiAnalysisSession || ageRange !== current.ageRange
          ? await this.skinAnalysisRepository.createAnswersCopy(userId, { ...toSnapshot(current), ageRange }, tx)
          : current.id;

      await this.skinAnalysisRepository.createCompletedAnalysis(
        {
          id,
          userId,
          questionnaireResponseId,
          provider: ASSESSMENT_PROVIDER,
          modelVersion: ASSESSMENT_RULES_VERSION,
          imageUrl: input.imageUrl ?? null,
        },
        tx,
      );
    });

    return this.getAnalysisDetails(userId, id);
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
    await this.skinAnalysisRepository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      const session = await this.skinAnalysisRepository.getAnalysisOwnership(analysisId, tx);
      if (!session || session.userId !== userId) {
        throw AppError.notFound('Skin analysis not found');
      }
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
      imageUrl: storedImageUrl(session.rawOutput),
      status: session.status,
      createdAt: session.createdAt,
    };
  }

  /** Older sessions are answered the same way: from the answers they were made with, never from what was stored. */
  private toDetailsResponse(session: AnalysisDetailsRecord): AnalysisDetailsResponse {
    return {
      ...this.toSummaryResponse(session),
      startedAt: session.startedAt,
      completedAt: session.completedAt,
      result: session.status === AiSessionStatus.COMPLETED ? assessAnswers(session.questionnaireResponse) : null,
    };
  }
}

function storedImageUrl(raw: Prisma.JsonValue | null): string | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  return typeof raw.imageUrl === 'string' ? raw.imageUrl : null;
}
