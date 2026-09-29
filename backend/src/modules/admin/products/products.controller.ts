import type { Request, Response } from 'express';

import { getValidated } from '../../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../../common/utils/response.js';
import { requestAudit } from '../admin.utils.js';
import type {
  CreateProductBodyInput,
  IdParamInput,
  ProductListQueryInput,
  UpdateProductBodyInput,
} from '../admin.validation.js';
import type { AdminProductsService } from './products.service.js';

export class AdminProductsController {
  constructor(private readonly productsService: AdminProductsService) {}

  list = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<ProductListQueryInput>(req, 'query');
    const result = await this.productsService.listProducts(query);
    sendSuccess(res, result, 'Products retrieved successfully', 200);
  };

  getById = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const result = await this.productsService.getProduct(id);
    sendSuccess(res, result, 'Product retrieved successfully', 200);
  };

  create = async (req: Request, res: Response): Promise<void> => {
    const body = getValidated<CreateProductBodyInput>(req, 'body');
    const result = await this.productsService.createProduct(body, requestAudit(req));
    sendSuccess(res, result, 'Product created successfully', 201);
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    const body = getValidated<UpdateProductBodyInput>(req, 'body');
    const result = await this.productsService.updateProduct(id, body, requestAudit(req));
    sendSuccess(res, result, 'Product updated successfully', 200);
  };

  remove = async (req: Request, res: Response): Promise<void> => {
    const { id } = getValidated<IdParamInput>(req, 'params');
    await this.productsService.deleteProduct(id, requestAudit(req));
    sendSuccess(res, null, 'Product deleted successfully', 200);
  };
}
