import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requestAudit } from '../admin.utils.js';
import type {
  CategoryListQueryInput,
  CreateCategoryBodyInput,
  IdParamInput,
  UpdateCategoryBodyInput,
} from '../admin.validation.js';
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

  create = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateCategoryBodyInput>(req, 'body');
    const result = await this.categoriesService.createCategory(body, requestAudit(req));
    sendSuccess(res, result, 'Category created successfully', 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<UpdateCategoryBodyInput>(req, 'body');
    const result = await this.categoriesService.updateCategory(id, body, requestAudit(req));
    sendSuccess(res, result, 'Category updated successfully', 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    await this.categoriesService.deleteCategory(id, requestAudit(req));
    sendSuccess(res, null, 'Category deleted successfully', 200);
  };
}
