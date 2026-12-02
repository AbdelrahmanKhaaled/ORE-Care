import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import type { CategoryListQueryInput, IdParamInput } from '../admin.validation.js';
import type { AdminCategoriesService } from './categories.service.js';

export class AdminCategoriesController {
  constructor(private readonly categoriesService: AdminCategoriesService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<CategoryListQueryInput>(req, 'query');
    const result = await this.categoriesService.listCategories(query);
    sendSuccess(res, result, 'Categories retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.categoriesService.getCategory(id);
    sendSuccess(res, result, 'Category retrieved successfully', 200);
  };
}
