import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { ApplyCouponBodyInput } from '../coupons/coupons.validation.js';
import type { CartService } from './cart.service.js';
import type {
  AddCartItemBodyInput,
  CartItemIdParamInput,
  UpdateCartItemBodyInput,
} from './cart.validation.js';

export class CartController {
  constructor(private readonly cartService: CartService) {}

  /**
   * Retrieves the current user's cart.
   * GET /api/cart
   */
  getCart = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.cartService.getCart(userId);
    sendSuccess(res, result, 'Cart retrieved successfully', 200);
  };

  /**
   * Adds a product variant to the current user's cart.
   * POST /api/cart/items
   */
  addItem = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<AddCartItemBodyInput>(req, 'body');
    const result = await this.cartService.addItem(userId, body);
    sendSuccess(res, result, 'Item added to cart successfully', 200);
  };

  /**
   * Updates the quantity of a cart item (0 removes it).
   * PATCH /api/cart/items/:id
   */
  updateItem = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const params = getValidated<CartItemIdParamInput>(req, 'params');
    const body = getValidated<UpdateCartItemBodyInput>(req, 'body');
    const result = await this.cartService.updateItemQuantity(userId, params.id, body);
    sendSuccess(res, result, 'Cart item updated successfully', 200);
  };

  /**
   * Removes an item from the current user's cart.
   * DELETE /api/cart/items/:id
   */
  removeItem = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const params = getValidated<CartItemIdParamInput>(req, 'params');
    const result = await this.cartService.removeItem(userId, params.id);
    sendSuccess(res, result, 'Cart item removed successfully', 200);
  };

  /**
   * Removes all items from the current user's cart.
   * DELETE /api/cart/clear
   */
  clearCart = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.cartService.clearCart(userId);
    sendSuccess(res, result, 'Cart cleared successfully', 200);
  };

  /**
   * Applies a coupon code to the current user's cart.
   * POST /api/cart/coupon
   */
  applyCoupon = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const body = getValidated<ApplyCouponBodyInput>(req, 'body');
    const result = await this.cartService.applyCoupon(userId, body);
    sendSuccess(res, result, 'Coupon applied successfully', 200);
  };

  /**
   * Removes the coupon from the current user's cart.
   * DELETE /api/cart/coupon
   */
  removeCoupon = async (req: Request, res: Response): Promise<void> => {
    const userId = this.requireUserId(req);
    const result = await this.cartService.removeCoupon(userId);
    sendSuccess(res, result, 'Coupon removed successfully', 200);
  };

  private requireUserId(req: Request): string {
    if (!req.user) {
      throw AppError.unauthorized('Authentication required');
    }
    return req.user.id;
  }
}
