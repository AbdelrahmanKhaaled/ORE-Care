import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requestAudit } from '../admin.utils.js';
import type { IdParamInput, ReviewListQueryInput, ReviewStatusBodyInput } from '../admin.validation.js';
import type { AdminReviewsService } from './reviews.service.js';

export class AdminReviewsController {
  constructor(private readonly reviewsService: AdminReviewsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<ReviewListQueryInput>(req, 'query');
    const result = await this.reviewsService.listReviews(query);
    sendSuccess(res, result, 'Reviews retrieved successfully', 200);
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<ReviewStatusBodyInput>(req, 'body');
    const result = await this.reviewsService.updateStatus(id, body, requestAudit(req));
    sendSuccess(res, result, 'Review status updated successfully', 200);
  };
}
