import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { RecommendationsService } from './recommendations.service.js';
import type { RecommendationsQueryInput } from './recommendations.validation.js';

export class RecommendationsController {
  constructor(private readonly recommendationsService: RecommendationsService) {}

  /**
   * Returns ranked product recommendations for the current user.
   * GET /api/recommendations
   */
  getRecommendations = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const query = getValidated<RecommendationsQueryInput>(req, 'query');
    const result = await this.recommendationsService.getRecommendations(userId, query);
    sendSuccess(res, result, 'Recommendations retrieved successfully', 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
