import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import type { BrandListQueryInput, IdParamInput } from '../admin.validation.js';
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
}
