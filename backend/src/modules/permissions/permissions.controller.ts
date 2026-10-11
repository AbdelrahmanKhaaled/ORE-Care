import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { requestAudit, requireActor } from '../admin/admin.utils.js';
import type { IdParamInput } from '../admin/admin.validation.js';
import type { PermissionsService } from './permissions.service.js';
import type { CreateAdminBodyInput, UpdateAdminPermissionsBodyInput } from './permissions.validation.js';

export class PermissionsController {
  constructor(private readonly permissionsService: PermissionsService) {}

  listCatalog = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.permissionsService.listCatalog();
    sendSuccess(res, result, 'Permissions retrieved successfully', 200);
  };

  getAdminPermissions = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.permissionsService.getAdminPermissions(id);
    sendSuccess(res, result, 'Admin permissions retrieved successfully', 200);
  };

  getMyPermissions = async (req: Request, res: Response): Promise<void> => {
    const result = await this.permissionsService.getMyPermissions(requireActor(req));
    sendSuccess(res, result, 'Your permissions retrieved successfully', 200);
  };

  createAdmin = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateAdminBodyInput>(req, 'body');
    const result = await this.permissionsService.createAdmin(requireActor(req), body, requestAudit(req));
    sendSuccess(res, result, 'Administrator created successfully', 201);
  };

  updateAdminPermissions = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<UpdateAdminPermissionsBodyInput>(req, 'body');
    const result = await this.permissionsService.updateAdminPermissions(
      requireActor(req),
      id,
      body,
      requestAudit(req),
    );
    sendSuccess(res, result, 'Administrator permissions updated successfully', 200);
  };
}
