import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { SkinAnalysisService } from './skin-analysis.service.js';
import type {
  AnalysisIdParamInput,
  AnalysisListQueryInput,
  CreateAnalysisBodyInput,
} from './skin-analysis.validation.js';

export class SkinAnalysisController {
  constructor(private readonly skinAnalysisService: SkinAnalysisService) {}

  /**
   * Starts a skin analysis for the submitted image URL.
   * POST /api/skin-analysis
   */
  createAnalysis = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<CreateAnalysisBodyInput>(req, 'body');
    const result = await this.skinAnalysisService.createAnalysis(userId, body);
    sendSuccess(res, result, 'Skin analysis created successfully', 201);
  };

  /**
   * Lists the current user's analyses (newest first).
   * GET /api/skin-analysis
   */
  getAnalysisHistory = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const query = getValidated<AnalysisListQueryInput>(req, 'query');
    const result = await this.skinAnalysisService.getAnalysisHistory(userId, query);
    sendSuccess(res, result, 'Skin analyses retrieved successfully', 200);
  };

  /**
   * Retrieves one of the current user's analyses.
   * GET /api/skin-analysis/:id
   */
  getAnalysisDetails = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { id } = getValidated<AnalysisIdParamInput>(req, 'params');
    const result = await this.skinAnalysisService.getAnalysisDetails(userId, id);
    sendSuccess(res, result, 'Skin analysis retrieved successfully', 200);
  };

  /**
   * Deletes one of the current user's analyses.
   * DELETE /api/skin-analysis/:id
   */
  deleteAnalysis = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { id } = getValidated<AnalysisIdParamInput>(req, 'params');
    const result = await this.skinAnalysisService.deleteAnalysis(userId, id);
    sendSuccess(res, result, result.message, 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
