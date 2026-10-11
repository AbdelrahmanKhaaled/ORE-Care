import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { auditContextFromRequest } from '../audit/audit.context.js';
import type { CouponsService } from './coupons.service.js';
import type {
  AdminCouponListQueryInput,
  AdminCouponRedemptionListQueryInput,
  CouponIdParamInput,
  CouponStatusBodyInput,
  CreateCouponBodyInput,
  UpdateCouponBodyInput,
} from './coupons.validation.js';

/** Coupon management for staff. Customers apply coupons through the cart endpoints. */
export class AdminCouponsController {
  constructor(private readonly couponsService: CouponsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminCouponListQueryInput>(req, 'query');
    const result = await this.couponsService.listCoupons(query);
    sendSuccess(res, result, 'Coupons retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<CouponIdParamInput>(req, 'params');
    const result = await this.couponsService.getCoupon(id);
    sendSuccess(res, result, 'Coupon retrieved successfully', 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateCouponBodyInput>(req, 'body');
    const result = await this.couponsService.createCoupon(body, auditContextFromRequest(req));
    sendSuccess(res, result, 'Coupon created successfully', 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<CouponIdParamInput>(req, 'params');
    const body = getValidated<UpdateCouponBodyInput>(req, 'body');
    const result = await this.couponsService.updateCoupon(id, body, auditContextFromRequest(req));
    sendSuccess(res, result, 'Coupon updated successfully', 200);
  };

  setStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<CouponIdParamInput>(req, 'params');
    const { isActive } = getValidated<CouponStatusBodyInput>(req, 'body');
    const result = await this.couponsService.setCouponActive(id, isActive, auditContextFromRequest(req));
    sendSuccess(res, result, isActive ? 'Coupon enabled successfully' : 'Coupon disabled successfully', 200);
  };

  listRedemptions = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminCouponRedemptionListQueryInput>(req, 'query');
    const result = await this.couponsService.listRedemptions(query);
    sendSuccess(res, result, 'Coupon redemptions retrieved successfully', 200);
  };
}
