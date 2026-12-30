import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requireActor, requestAudit } from '../admin.utils.js';
import type { IdParamInput, UserListQueryInput, UserStatusBodyInput } from '../admin.validation.js';
import type { AdminUsersService } from './users.service.js';

export class AdminUsersController {
  constructor(private readonly usersService: AdminUsersService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<UserListQueryInput>(req, 'query');
    const result = await this.usersService.listUsers(query);
    sendSuccess(res, result, 'Users retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.usersService.getUser(id);
    sendSuccess(res, result, 'User retrieved successfully', 200);
  };

  getSkinProfile = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    sendSuccess(res, await this.usersService.getSkinProfile(id, requestAudit(req)), 'Skin profile retrieved successfully', 200);
  };

  updateStatus = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<UserStatusBodyInput>(req, 'body');
    const result = await this.usersService.updateStatus(requireActor(req), id, body, requestAudit(req));
    sendSuccess(res, result, 'User status updated successfully', 200);
  };
}
