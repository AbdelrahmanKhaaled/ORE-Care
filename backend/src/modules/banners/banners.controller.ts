import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import { requestAudit } from '../admin/admin.utils.js';
import type { BannersService } from './banners.service.js';
import type {
  BannerIdParamInput,
  BannerListQueryInput,
  CreateBannerBodyInput,
  ReorderBannersBodyInput,
  UpdateBannerBodyInput,
} from './banners.validation.js';

export class BannersController {
  constructor(private readonly bannersService: BannersService) {}

  listLive = async (req: Request, res: Response): Promise<void> => {
    const { placement } = getValidated<BannerListQueryInput>(req, 'query');
    const result = await this.bannersService.listLive(placement);
    sendSuccess(res, result, 'Banners retrieved successfully', 200);
  };
}

export class AdminBannersController {
  constructor(private readonly bannersService: BannersService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const { placement } = getValidated<BannerListQueryInput>(req, 'query');
    const result = await this.bannersService.list(placement);
    sendSuccess(res, result, 'Banners retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<BannerIdParamInput>(req, 'params');
    const result = await this.bannersService.get(id);
    sendSuccess(res, result, 'Banner retrieved successfully', 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateBannerBodyInput>(req, 'body');
    const result = await this.bannersService.create(body, requestAudit(req));
    sendSuccess(res, result, 'Banner created successfully', 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<BannerIdParamInput>(req, 'params');
    const body = getValidated<UpdateBannerBodyInput>(req, 'body');
    const result = await this.bannersService.update(id, body, requestAudit(req));
    sendSuccess(res, result, 'Banner updated successfully', 200);
  };

  reorder = async (req: Request, res: Response): Promise<void> => {
    const { ids } = getValidated<ReorderBannersBodyInput>(req, 'body');
    const result = await this.bannersService.reorder(ids, requestAudit(req));
    sendSuccess(res, result, 'Banner order saved', 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<BannerIdParamInput>(req, 'params');
    await this.bannersService.remove(id, requestAudit(req));
    sendSuccess(res, null, 'Banner deleted successfully', 200);
  };
}
