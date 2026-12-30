import { AppError } from '../../common/errors/AppError.js';
import { canonicalLabels } from '../../common/utils/skin-taxonomy.js';
import { EMPTY_ANSWERS, legacyAgeRange, legacyProductPreference, toSnapshot, type AnswersSnapshot } from './skin-answers.js';
import { eraseBehaviourUnlessAdult } from './activity-permission.js';
import { eraseRoutines, lockCustomer } from './skin-data-erasure.js';
import type { LegacySkinProfileRecord, SkinProfileRepository } from './skin-profile.repository.js';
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
    const profile = await this.skinProfileRepository.getLegacySkinProfile(userId);
    return profile ? this.toProfileResponse(profile) : { ...EMPTY_PROFILE };
  }

  /**
   * Creates the user's skin profile; a user can have only one.
   */
  async createProfile(userId: string, input: CreateSkinProfileInput): Promise<SkinProfileResponse> {
    const alreadyExists = () => AppError.conflict('Skin profile already exists. Use PATCH /skin-profile to update it.');
    if (await this.skinProfileRepository.getLegacySkinProfile(userId)) throw alreadyExists();

    await this.assertReferencesExist(input);

    await this.skinProfileRepository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      if (await this.skinProfileRepository.getSkinProfileByUserId(userId, tx)) throw alreadyExists();
      await this.skinProfileRepository.saveAnswers(userId, { ...EMPTY_ANSWERS, ...input }, false, tx);
    });

    return this.getProfile(userId);
  }

  /**
   * Updates the user's skin profile. Provided selections replace the previous ones; omitted fields and every answer this
   * endpoint does not know (allergies, preferences, ...) keep their current values. The answers are merged while the
   * customer is locked, so two updates at the same time cannot undo each other.
   */
  async updateProfile(userId: string, input: UpdateSkinProfileInput): Promise<SkinProfileResponse> {
    const notFound = () => AppError.notFound('Skin profile not found. Use POST /skin-profile to create it.');
    if (!(await this.skinProfileRepository.getLegacySkinProfile(userId))) throw notFound();

    await this.assertReferencesExist(input);

    await this.skinProfileRepository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      const existing = await this.skinProfileRepository.getSkinProfileByUserId(userId, tx);
      if (!existing) throw notFound();
      const current = toSnapshot(existing.currentResponse);
      const merged: AnswersSnapshot = {
        ...current,
        skinTypeId: input.skinTypeId ?? current.skinTypeId,
        skinTypeUnknown: input.skinTypeId ? false : current.skinTypeUnknown,
        ageRange: input.ageRange ?? current.ageRange,
        productPreference: input.productPreference ?? current.productPreference,
        concernIds: input.concernIds ?? current.concernIds,
        noSpecificConcerns: input.concernIds?.length ? false : current.noSpecificConcerns,
        beautyGoalIds: input.beautyGoalIds ?? current.beautyGoalIds,
      };
      await this.skinProfileRepository.saveAnswers(userId, merged, true, tx);
      await eraseBehaviourUnlessAdult(tx, userId);
    });

    return this.getProfile(userId);
  }

  /**
   * Deletes the user's skin profile so they can start over; afterwards GET returns the empty state. Past analyses stay;
   * `DELETE /skin-profile/data` removes those too.
   */
  async deleteProfile(userId: string): Promise<{ message: string }> {
    await this.skinProfileRepository.runInTransaction(async (tx) => {
      await lockCustomer(tx, userId);
      if (!(await this.skinProfileRepository.getSkinProfileByUserId(userId, tx))) throw AppError.notFound('Skin profile not found');
      // A routine is chosen from the profile, so it cannot outlive it.
      await eraseRoutines(tx, userId);
      await this.skinProfileRepository.deleteSkinProfile(userId, tx);
      await eraseBehaviourUnlessAdult(tx, userId);
    });
    return { message: 'Skin profile deleted successfully' };
  }

  /**
   * Also used by the questionnaire. Verifies that every referenced skin type, concern and goal exists and is active.
   * Only the fields present in the input are checked.
   */
  async assertReferencesExist(input: UpdateSkinProfileInput): Promise<void> {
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

  private toProfileResponse(profile: LegacySkinProfileRecord): SkinProfileResponse {
    const response = profile.currentResponse;
    const bySortOrder = <T extends { sortOrder: number; name: string }>(a: T, b: T) =>
      a.sortOrder - b.sortOrder || a.name.localeCompare(b.name);

    return {
      exists: true,
      skinType: response.skinType,
      // Answers are stored as submitted; merged concerns are shown as the canonical option they belong to.
      concerns: canonicalLabels(response.concerns.map((c) => c.skinConcern))
        .sort(bySortOrder)
        .map(({ sortOrder: _sortOrder, ...concern }) => concern),
      goals: response.goals
        .map((g) => g.beautyGoal)
        .sort(bySortOrder)
        .map(({ sortOrder: _sortOrder, ...goal }) => goal),
      questionnaire: {
        ageRange: legacyAgeRange(response.ageRange),
        productPreference: legacyProductPreference(response.productPreference),
        submittedAt: response.submittedAt,
      },
      createdAt: profile.createdAt,
      updatedAt: profile.updatedAt,
    };
  }
}
