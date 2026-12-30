import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { QuestionnaireService } from '../skin-questionnaire/questionnaire.service.js';
import type { VersionParam } from '../skin-questionnaire/questionnaire.validation.js';
import type { OwnedProductsService } from './owned-products.service.js';
import type { QuestionnaireAnswersService } from './questionnaire-answers.service.js';
import type { OwnedProductInput, PersonalizationInput, SubmitAnswersInput } from './questionnaire-answers.validation.js';
import type { SkinPrivacyService } from './skin-privacy.service.js';
import type { SkinProfileService } from './skin-profile.service.js';
import type {
  CreateSkinProfileBodyInput,
  UpdateSkinProfileBodyInput,
} from './skin-profile.validation.js';

export class SkinProfileController {
  constructor(
    private readonly skinProfileService: SkinProfileService,
    private readonly questionnaire: QuestionnaireService,
    private readonly answers: QuestionnaireAnswersService,
    private readonly ownedProducts: OwnedProductsService,
    private readonly privacy: SkinPrivacyService,
  ) {}

  /**
   * Lists active skin types.
   * GET /api/skin-profile/skin-types
   */
  getSkinTypes = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.skinProfileService.getSkinTypes();
    sendSuccess(res, result, 'Skin types retrieved successfully', 200);
  };

  /**
   * Lists active skin concerns.
   * GET /api/skin-profile/concerns
   */
  getSkinConcerns = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.skinProfileService.getSkinConcerns();
    sendSuccess(res, result, 'Skin concerns retrieved successfully', 200);
  };

  /**
   * Lists active beauty goals.
   * GET /api/skin-profile/goals
   */
  getBeautyGoals = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.skinProfileService.getBeautyGoals();
    sendSuccess(res, result, 'Beauty goals retrieved successfully', 200);
  };

  /**
   * Retrieves the current user's skin profile (empty state if none).
   * GET /api/skin-profile
   */
  getProfile = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.skinProfileService.getProfile(userId);
    sendSuccess(res, result, 'Skin profile retrieved successfully', 200);
  };

  /**
   * Creates the current user's skin profile.
   * POST /api/skin-profile
   */
  createProfile = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<CreateSkinProfileBodyInput>(req, 'body');
    const result = await this.skinProfileService.createProfile(userId, body);
    sendSuccess(res, result, 'Skin profile created successfully', 201);
  };

  /**
   * Updates the current user's skin profile.
   * PATCH /api/skin-profile
   */
  updateProfile = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<UpdateSkinProfileBodyInput>(req, 'body');
    const result = await this.skinProfileService.updateProfile(userId, body);
    sendSuccess(res, result, 'Skin profile updated successfully', 200);
  };

  /**
   * Deletes the current user's skin profile.
   * DELETE /api/skin-profile
   */
  deleteProfile = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.skinProfileService.deleteProfile(userId);
    sendSuccess(res, result, result.message, 200);
  };

  // ---- Questionnaire (GET /skin-profile/questionnaire is public) ----

  getQuestionnaire = async (_req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.questionnaire.getDefinition(), 'Questionnaire retrieved successfully');
  };

  getQuestionnaireVersion = async (req: Request, res: Response): Promise<void> => {
    const { version } = getValidated<VersionParam>(req, 'params');
    sendSuccess(res, await this.questionnaire.getDefinitionVersion(version), 'Questionnaire retrieved successfully');
  };

  searchIngredients = async (req: Request, res: Response): Promise<void> => {
    const { search } = getValidated<{ search: string }>(req, 'query');
    sendSuccess(res, await this.answers.searchIngredients(search), 'Ingredients retrieved successfully');
  };

  getDetails = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.answers.getDetails(this.requireUserId(req)), 'Skin profile retrieved successfully');
  };

  submitAnswers = async (req: Request, res: Response): Promise<void> => {
    const result = await this.answers.submit(this.requireUserId(req), getValidated<SubmitAnswersInput>(req, 'body'));
    sendSuccess(res, result, 'Skin profile saved');
  };

  // ---- Products the customer owns ----

  listOwnedProducts = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.ownedProducts.list(this.requireUserId(req)), 'Products retrieved successfully');
  };

  suggestOwnedProducts = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.ownedProducts.suggestions(this.requireUserId(req)), 'Products retrieved successfully');
  };

  putOwnedProduct = async (req: Request, res: Response): Promise<void> => {
    const { productId } = getValidated<{ productId: string }>(req, 'params');
    const { usage } = getValidated<OwnedProductInput>(req, 'body');
    sendSuccess(res, await this.ownedProducts.put(this.requireUserId(req), productId, usage), 'Product saved');
  };

  removeOwnedProduct = async (req: Request, res: Response): Promise<void> => {
    const { productId } = getValidated<{ productId: string }>(req, 'params');
    sendSuccess(res, await this.ownedProducts.remove(this.requireUserId(req), productId), 'Product removed');
  };

  // ---- Privacy ----

  getPrivacy = async (req: Request, res: Response): Promise<void> => {
    sendSuccess(res, await this.privacy.getPrivacy(this.requireUserId(req)), 'Privacy choices retrieved successfully');
  };

  setPersonalization = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<PersonalizationInput>(req, 'body');
    sendSuccess(res, await this.privacy.setPersonalization(this.requireUserId(req), body), 'Privacy choice saved');
  };

  deleteAllSkinData = async (req: Request, res: Response): Promise<void> => {
    const result = await this.privacy.deleteAllSkinData(this.requireUserId(req));
    sendSuccess(res, result, result.message);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
