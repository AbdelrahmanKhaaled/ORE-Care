import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { WishlistService } from './wishlist.service.js';
import type { AddWishlistItemBodyInput, ProductIdParamInput } from './wishlist.validation.js';

export class WishlistController {
  constructor(private readonly wishlistService: WishlistService) {}

  /**
   * Retrieves the current user's wishlist.
   * GET /api/wishlist
   */
  getWishlist = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.wishlistService.getWishlist(userId);
    sendSuccess(res, result, 'Wishlist retrieved successfully', 200);
  };

  /**
   * Adds a product to the current user's wishlist.
   * POST /api/wishlist/items
   */
  addItem = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<AddWishlistItemBodyInput>(req, 'body');
    const result = await this.wishlistService.addItem(userId, body);
    sendSuccess(res, result, 'Product added to wishlist successfully', 201);
  };

  /**
   * Removes a product from the current user's wishlist.
   * DELETE /api/wishlist/items/:productId
   */
  removeItem = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const params = getValidated<ProductIdParamInput>(req, 'params');
    const result = await this.wishlistService.removeItem(userId, params.productId);
    sendSuccess(res, result, 'Product removed from wishlist successfully', 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
