import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { SkinProfileService } from './skin-profile.service.js';
import type {
  CreateSkinProfileBodyInput,
  UpdateSkinProfileBodyInput,
} from './skin-profile.validation.js';

export class SkinProfileController {
  constructor(private readonly skinProfileService: SkinProfileService) {}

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

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
