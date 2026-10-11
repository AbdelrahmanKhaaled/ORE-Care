import { AppError } from '../../common/errors/AppError.js';
import { generateUuidV7 } from '../../common/utils/uuid.js';
import type { SkinProfileRecord, SkinProfileRepository } from './skin-profile.repository.js';
import type {
  BeautyGoalOption,
  CreateSkinProfileInput,
  SkinConcernOption,
  SkinProfileResponse,
  SkinTypeOption,
  UpdateSkinProfileInput,
} from './skin-profile.types.js';

const EMPTY_PROFILE: SkinProfileResponse = {
  exists: false,
  skinType: null,
  concerns: [],
  goals: [],
  questionnaire: null,
  createdAt: null,
  updatedAt: null,
};

export class SkinProfileService {
  constructor(private readonly skinProfileRepository: SkinProfileRepository) {}

  // ---------------------------------------------------------------------------
  // Master data (public)
  // ---------------------------------------------------------------------------

  async getSkinTypes(): Promise<SkinTypeOption[]> {
    return this.skinProfileRepository.getSkinTypes();
  }

  async getSkinConcerns(): Promise<SkinConcernOption[]> {
    return this.skinProfileRepository.getSkinConcerns();
  }

  async getBeautyGoals(): Promise<BeautyGoalOption[]> {
    return this.skinProfileRepository.getBeautyGoals();
  }

  // ---------------------------------------------------------------------------
  // Current user's profile
  // ---------------------------------------------------------------------------

  async getProfile(userId: string): Promise<SkinProfileResponse> {
    const profile = await this.skinProfileRepository.getSkinProfileByUserId(userId);
    return profile ? this.toProfileResponse(profile) : { ...EMPTY_PROFILE };
  }

  /**
   * Creates the user's skin profile; a user can have only one.
   */
  async createProfile(userId: string, input: CreateSkinProfileInput): Promise<SkinProfileResponse> {
    const existing = await this.skinProfileRepository.getSkinProfileByUserId(userId);
    if (existing) {
      throw AppError.conflict('Skin profile already exists. Use PATCH /skin-profile to update it.');
    }

    await this.assertReferencesExist(input);

    try {
      await this.skinProfileRepository.runInTransaction(async (tx) => {
        const response = await this.skinProfileRepository.createQuestionnaireResponse(
          { id: generateUuidV7(), userId, ...input },
          tx,
        );
        await this.skinProfileRepository.createSkinProfile(
          { id: generateUuidV7(), userId, currentResponseId: response.id },
          tx,
        );
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw AppError.conflict('Skin profile already exists. Use PATCH /skin-profile to update it.');
      }
      throw error;
    }

    return this.getProfile(userId);
  }

  /**
   * Updates the user's skin profile. Provided selections replace the previous ones;
   * omitted fields keep their current values. Each update is stored as a new
   * questionnaire response so earlier answers (and analyses linked to them) stay intact.
   */
  async updateProfile(userId: string, input: UpdateSkinProfileInput): Promise<SkinProfileResponse> {
    const existing = await this.skinProfileRepository.getSkinProfileByUserId(userId);
    if (!existing) {
      throw AppError.notFound('Skin profile not found. Use POST /skin-profile to create it.');
    }

    await this.assertReferencesExist(input);

    const current = existing.currentResponse;
    const merged: CreateSkinProfileInput = {
      skinTypeId: input.skinTypeId ?? current.skinTypeId,
      ageRange: input.ageRange ?? current.ageRange,
      productPreference: input.productPreference ?? current.productPreference,
      concernIds: input.concernIds ?? current.concerns.map((c) => c.skinConcern.id),
      beautyGoalIds: input.beautyGoalIds ?? current.goals.map((g) => g.beautyGoal.id),
    };

    await this.skinProfileRepository.runInTransaction(async (tx) => {
      const response = await this.skinProfileRepository.createQuestionnaireResponse(
        { id: generateUuidV7(), userId, ...merged },
        tx,
      );
      await this.skinProfileRepository.updateSkinProfile(userId, { currentResponseId: response.id }, tx);
    });

    return this.getProfile(userId);
  }

  /**
   * Deletes the user's skin profile so they can start over; afterwards GET returns the empty state.
   */
  async deleteProfile(userId: string): Promise<{ message: string }> {
    const existing = await this.skinProfileRepository.getSkinProfileByUserId(userId);
    if (!existing) {
      throw AppError.notFound('Skin profile not found');
    }

    await this.skinProfileRepository.runInTransaction((tx) => this.skinProfileRepository.deleteSkinProfile(userId, tx));
    return { message: 'Skin profile deleted successfully' };
  }

  /**
   * Verifies that every referenced skin type, concern and goal exists and is active.
   * Only the fields present in the input are checked.
   */
  private async assertReferencesExist(input: UpdateSkinProfileInput): Promise<void> {
    if (input.skinTypeId !== undefined) {
      const skinType = await this.skinProfileRepository.findActiveSkinType(input.skinTypeId);
      if (!skinType) {
        throw AppError.badRequest('Selected skin type does not exist or is inactive', {
          invalidIds: [input.skinTypeId],
        });
      }
    }

    if (input.concernIds !== undefined) {
      const found = await this.skinProfileRepository.findActiveSkinConcernIds(input.concernIds);
      const invalidIds = input.concernIds.filter((id) => !found.includes(id));
      if (invalidIds.length > 0) {
        throw AppError.badRequest('Some selected skin concerns do not exist or are inactive', { invalidIds });
      }
    }

    if (input.beautyGoalIds !== undefined) {
      const found = await this.skinProfileRepository.findActiveBeautyGoalIds(input.beautyGoalIds);
      const invalidIds = input.beautyGoalIds.filter((id) => !found.includes(id));
      if (invalidIds.length > 0) {
        throw AppError.badRequest('Some selected beauty goals do not exist or are inactive', { invalidIds });
      }
    }
  }

  private toProfileResponse(profile: SkinProfileRecord): SkinProfileResponse {
    const response = profile.currentResponse;
    const bySortOrder = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
      a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

    return {
      exists: true,
      skinType: response.skinType,
      concerns: response.concerns
        .map((c) => c.skinConcern)
        .sort(bySortOrder)
        .map(({ sortOrder: _sortOrder, ...concern }) => concern),
      goals: response.goals
        .map((g) => g.beautyGoal)
        .sort(bySortOrder)
        .map(({ sortOrder: _sortOrder, ...goal }) => goal),
      questionnaire: {
        ageRange: response.ageRange,
        productPreference: response.productPreference,
        submittedAt: response.submittedAt,
      },
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: unknown }).code === 'P2002'
  );
}
