import type { Request, Response } from 'express';

import { getValidated } from '../../common/middlewares/validation.middleware.js';
import { sendSuccess } from '../../common/utils/response.js';
import type { CatalogService } from './catalog.service.js';
import type { FlashDealsQueryInput, ProductListQueryInput, SlugParamInput } from './catalog.validation.js';

export class CatalogController {
  constructor(private readonly catalogService: CatalogService) {}

  /**
   * Retrieves all active categories.
   * GET /api/catalog/categories
   */
  listCategories = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.catalogService.listCategories();
    sendSuccess(res, result, 'Categories retrieved successfully', 200);
  };

  /**
   * Retrieves category details by slug.
   * GET /api/catalog/categories/:slug
   */
  getCategoryBySlug = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<SlugParamInput>(req, 'params');
    const result = await this.catalogService.getCategoryBySlug(params.slug);
    sendSuccess(res, result, 'Category details retrieved successfully', 200);
  };

  /**
   * Retrieves all active brands.
   * GET /api/catalog/brands
   */
  listBrands = async (_req: Request, res: Response): Promise<void> => {
    const result = await this.catalogService.listBrands();
    sendSuccess(res, result, 'Brands retrieved successfully', 200);
  };

  /**
   * Retrieves brand details by slug.
   * GET /api/catalog/brands/:slug
   */
  getBrandBySlug = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<SlugParamInput>(req, 'params');
    const result = await this.catalogService.getBrandBySlug(params.slug);
    sendSuccess(res, result, 'Brand details retrieved successfully', 200);
  };

  /**
   * Retrieves paginated products with search and filtering.
   * GET /api/catalog/products
   */
  listProducts = async (req: Request, res: Response): Promise<void> => {
    const query = getValidated<ProductListQueryInput>(req, 'query');
    const result = await this.catalogService.listProducts(query);
    sendSuccess(res, result, 'Products retrieved successfully', 200);
  };

  /**
   * Retrieves the best-selling products by sold quantity.
   * GET /api/v1/products/best-sellers
   */
  listBestSellers = async (req: Request, res: Response): Promise<void> => {
    const { page, limit } = getValidated<FlashDealsQueryInput>(req, 'query');
    const result = await this.catalogService.listBestSellers(page, limit);
    sendSuccess(res, result, 'Best sellers retrieved successfully', 200);
  };

  /**
   * Retrieves the active on-sale products (mobile Home "Flash Deals").
   * GET /api/v1/products/flash-deals
   */
  listFlashDeals = async (req: Request, res: Response): Promise<void> => {
    const { page, limit } = getValidated<FlashDealsQueryInput>(req, 'query');
    const result = await this.catalogService.listFlashDeals(page, limit);
    sendSuccess(res, result, 'Flash deals retrieved successfully', 200);
  };

  /**
   * Retrieves product details by slug.
   * GET /api/catalog/products/:slug
   */
  getProductBySlug = async (req: Request, res: Response): Promise<void> => {
    const params = getValidated<SlugParamInput>(req, 'params');
    const result = await this.catalogService.getProductBySlug(params.slug);
    sendSuccess(res, result, 'Product details retrieved successfully', 200);
  };
}
