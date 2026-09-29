import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { ReviewsService } from './reviews.service.js';
import type {
  CreateReviewBodyInput,
  OwnReviewsQueryInput,
  ProductIdParamInput,
  ProductReviewsQueryInput,
  ReviewIdParamInput,
  UpdateReviewBodyInput,
} from './reviews.validation.js';

export class ReviewsController {
  constructor(private readonly reviewsService: ReviewsService) {}

  /**
   * Creates a review for a delivered product.
   * POST /api/reviews/products/:productId
   */
  createReview = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { productId } = getValidated<ProductIdParamInput>(req, 'params');
    const body = getValidated<CreateReviewBodyInput>(req, 'body');
    const result = await this.reviewsService.createReview(userId, productId, body);
    sendSuccess(res, result, 'Review created successfully', 201);
  };

  /**
   * Updates the current user's review.
   * PATCH /api/reviews/:id
   */
  updateReview = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { id } = getValidated<ReviewIdParamInput>(req, 'params');
    const body = getValidated<UpdateReviewBodyInput>(req, 'body');
    const result = await this.reviewsService.updateReview(userId, id, body);
    sendSuccess(res, result, 'Review updated successfully', 200);
  };

  /**
   * Deletes the current user's review.
   * DELETE /api/reviews/:id
   */
  deleteReview = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const { id } = getValidated<ReviewIdParamInput>(req, 'params');
    await this.reviewsService.deleteReview(userId, id);
    sendSuccess(res, null, 'Review deleted successfully', 200);
  };

  /**
   * Lists the current user's reviews.
   * GET /api/reviews/me
   */
  getMyReviews = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const query = getValidated<OwnReviewsQueryInput>(req, 'query');
    const result = await this.reviewsService.getUserReviews(userId, query);
    sendSuccess(res, result, 'Reviews retrieved successfully', 200);
  };

  /**
   * Lists published reviews of a product.
   * GET /api/products/:productId/reviews
   */
  getProductReviews = async (req: Request, res: Response): Promise<void> => {
    const { productId } = getValidated<ProductIdParamInput>(req, 'params');
    const query = getValidated<ProductReviewsQueryInput>(req, 'query');
    const result = await this.reviewsService.getProductReviews(productId, query);
    sendSuccess(res, result, 'Product reviews retrieved successfully', 200);
  };

  /**
   * Rating summary of a product's published reviews.
   * GET /api/products/:productId/rating-summary
   */
  getRatingSummary = async (req: Request, res: Response): Promise<void> => {
    const { productId } = getValidated<ProductIdParamInput>(req, 'params');
    const result = await this.reviewsService.getRatingSummary(productId);
    sendSuccess(res, result, 'Rating summary retrieved successfully', 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
