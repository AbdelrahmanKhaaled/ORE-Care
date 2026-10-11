import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requestAudit } from '../admin.utils.js';
import type {
  BrandListQueryInput,
  CreateBrandBodyInput,
  IdParamInput,
  UpdateBrandBodyInput,
} from '../admin.validation.js';
import type { AdminBrandsService } from './brands.service.js';

export class AdminBrandsController {
  constructor(private readonly brandsService: AdminBrandsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<BrandListQueryInput>(req, 'query');
    const result = await this.brandsService.listBrands(query);
    sendSuccess(res, result, 'Brands retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.brandsService.getBrand(id);
    sendSuccess(res, result, 'Brand retrieved successfully', 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateBrandBodyInput>(req, 'body');
    const result = await this.brandsService.createBrand(body, requestAudit(req));
    sendSuccess(res, result, 'Brand created successfully', 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<UpdateBrandBodyInput>(req, 'body');
    const result = await this.brandsService.updateBrand(id, body, requestAudit(req));
    sendSuccess(res, result, 'Brand updated successfully', 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    await this.brandsService.deleteBrand(id, requestAudit(req));
    sendSuccess(res, null, 'Brand deleted successfully', 200);
  };
}
