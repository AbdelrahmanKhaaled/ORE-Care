import type { Request, Response } from 'express';

import { AppError } from '../../common/errors/AppError.js';
import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { LoyaltyService } from './loyalty.service.js';
import type {
  AdminLoyaltyCustomerListQuery,
  AdminLoyaltyTransactionListQuery,
  LoyaltyHistoryQuery,
  LoyaltyUserIdParam,
} from './loyalty.validation.js';

/** The signed-in customer's own points. */
export class LoyaltyController {
  constructor(private readonly loyaltyService: LoyaltyService) {}

  getSummary = async (req: Request, res: Response): Promise<void> => {
    const result = await this.loyaltyService.getSummary(requireUserId(req));
    sendSuccess(res, result, 'Loyalty balance retrieved successfully', 200);
  };

  getHistory = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<LoyaltyHistoryQuery>(req, 'query');
    const result = await this.loyaltyService.getHistory(requireUserId(req), query);
    sendSuccess(res, result, 'Loyalty history retrieved successfully', 200);
  };
}

/** Read-only views for staff; points cannot be adjusted manually. */
export class AdminLoyaltyController {
  constructor(private readonly loyaltyService: LoyaltyService) {}

  listCustomers = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminLoyaltyCustomerListQuery>(req, 'query');
    const result = await this.loyaltyService.listCustomers(query);
    sendSuccess(res, result, 'Loyalty customers retrieved successfully', 200);
  };

  getCustomer = async (req: Request, res: Response): Promise<void> => {
    const { userId } = getValidated<LoyaltyUserIdParam>(req, 'params');
    const result = await this.loyaltyService.getCustomer(userId);
    sendSuccess(res, result, 'Loyalty customer retrieved successfully', 200);
  };

  listTransactions = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminLoyaltyTransactionListQuery>(req, 'query');
    const result = await this.loyaltyService.listTransactions(query);
    sendSuccess(res, result, 'Loyalty transactions retrieved successfully', 200);
  };
}

function requireUserId(req: Request): string {
  if (!req.user) {
    throw AppError.unauthorized('Authentication required');
  }
  return req.user.id;
}
