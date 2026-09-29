import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requireActor, requestAudit } from '../admin.utils.js';
import type { AdminOrderListQueryInput, AdminOrderStatusBodyInput, IdParamInput } from '../admin.validation.js';
import type { AdminOrdersService } from './orders.service.js';

export class AdminOrdersController {
  constructor(private readonly ordersService: AdminOrdersService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<AdminOrderListQueryInput>(req, 'query');
    const result = await this.ordersService.listOrders(query);
    sendSuccess(res, result, 'Orders retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.ordersService.getOrder(requireActor(req), id);
    sendSuccess(res, result, 'Order retrieved successfully', 200);
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<AdminOrderStatusBodyInput>(req, 'body');
    const result = await this.ordersService.updateStatus(requireActor(req), id, body, requestAudit(req));
    sendSuccess(res, result, 'Order status updated successfully', 200);
  };
}
